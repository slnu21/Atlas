using ProjectManager.AppHost.ClaudeSetup;

namespace ProjectManager.Tests.Services;

/// <summary>설정 › Claude Code 연동의 순수 로직 — 사용자 PATH 편집, MCP 등록 판정, 스킬 설치·상태·제거.</summary>
public sealed class ClaudeSetupTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "atlas-claude-setup-" + Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        try { Directory.Delete(_root, recursive: true); } catch { /* 임시 폴더 */ }
    }

    // ── 사용자 PATH ───────────────────────────────────────────

    [Theory]
    [InlineData(@"C:\a;C:\Atlas", @"C:\Atlas", true)]
    [InlineData(@"C:\a;c:\atlas\", @"C:\Atlas", true)]
    [InlineData(@"C:\a;""C:\Atlas""", @"C:\Atlas\", true)]
    [InlineData(@"C:\a;C:\Atlas2", @"C:\Atlas", false)]
    [InlineData("", @"C:\Atlas", false)]
    [InlineData(null, @"C:\Atlas", false)]
    public void Path_contains_ignores_case_quotes_and_trailing_slash(string? path, string dir, bool expected)
        => Assert.Equal(expected, UserPathList.Contains(path, dir));

    [Fact]
    public void Path_contains_expands_environment_variables()
    {
        var profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        Assert.True(UserPathList.Contains(@"%USERPROFILE%\bin", Path.Combine(profile, "bin")));
    }

    [Fact]
    public void Path_add_appends_once_and_keeps_existing_notation()
    {
        var once = UserPathList.Add(@"%USERPROFILE%\bin;C:\x", @"C:\Atlas\");
        Assert.Equal(@"%USERPROFILE%\bin;C:\x;C:\Atlas", once);
        Assert.Equal(once, UserPathList.Add(once, @"c:\atlas"));
        Assert.Equal(@"C:\Atlas", UserPathList.Add(null, @"C:\Atlas"));
    }

    [Fact]
    public void Path_remove_drops_only_matches_and_keeps_the_rest_verbatim()
    {
        Assert.Equal(@"C:\a;;%USERPROFILE%\bin",
            UserPathList.Remove(@"C:\a;;C:\Atlas;%USERPROFILE%\bin;c:\atlas\", @"C:\Atlas"));
        Assert.Equal(@"C:\a; C:\b ;", UserPathList.Remove(@"C:\a; C:\b ;", @"C:\Atlas"));
    }

    // 실제 PATH 에서 발견: 끝이 ';' 인 값을 등록→해제하면 ';' 가 사라졌다. 등록·해제는 원래 값으로 정확히 돌아와야 한다.
    [Theory]
    [InlineData(@"C:\a;C:\b")]
    [InlineData(@"C:\a;C:\b;")]
    [InlineData(@"%USERPROFILE%\bin;;C:\b;")]
    [InlineData("")]
    public void Path_add_then_remove_round_trips_exactly(string original)
    {
        var added = UserPathList.Add(original, @"C:\Atlas");
        Assert.True(UserPathList.Contains(added, @"C:\Atlas"));
        Assert.Equal(original, UserPathList.Remove(added, @"C:\Atlas"));
    }

    // ── MCP 등록 ──────────────────────────────────────────────

    [Fact]
    public void Mcp_args_use_user_scope_and_separator()
    {
        Assert.Equal(new[] { "mcp", "add", "--scope", "user", "atlas", "--", @"C:\A b\Atlas-Mcp.exe" },
            McpRegistration.AddArgs(@"C:\A b\Atlas-Mcp.exe"));
        Assert.Equal(new[] { "mcp", "remove", "--scope", "user", "atlas" }, McpRegistration.RemoveArgs());
    }

    [Theory]
    [InlineData(null, true, null)]
    [InlineData("", true, null)]
    [InlineData("{}", true, null)]
    [InlineData("""{"mcpServers":{"other":{"command":"x"}}}""", true, null)]
    [InlineData("""{"mcpServers":{"atlas":{"type":"stdio","command":"atlas-mcp","args":[]}}}""", true, "atlas-mcp")]
    [InlineData("""{"mcpServers":{"atlas":{"type":"http","url":"http://x"}}}""", true, "?")]
    [InlineData("""{"projects":{"C:/p":{"mcpServers":{"atlas":{"command":"x"}}}}}""", true, null)]
    [InlineData("{not json", false, null)]
    [InlineData("[1,2]", false, null)]
    public void Mcp_registration_is_read_from_user_scope_only(string? json, bool known, string? command)
    {
        var r = McpRegistration.ParseUserRegistration(json);
        Assert.Equal(known, r.Known);
        Assert.Equal(command, r.Command);
    }

    [Fact]
    public void Desktop_snippet_escapes_windows_path()
    {
        var snippet = McpRegistration.DesktopConfigSnippet(@"C:\Atlas\Atlas-Mcp.exe");
        Assert.Contains(@"""command"": ""C:\\Atlas\\Atlas-Mcp.exe""", snippet);
        Assert.Contains(@"""atlas""", snippet);
    }

    // ── 스킬 ──────────────────────────────────────────────────

    private (string Source, string ClaudeDir) MakeBundle()
    {
        var pkg = Path.Combine(_root, "pkg");
        var source = Path.Combine(pkg, "skills", "atlas");
        Directory.CreateDirectory(Path.Combine(source, "ref"));
        File.WriteAllText(Path.Combine(source, "SKILL.md"), "skill v1");
        File.WriteAllText(Path.Combine(source, "ref", "a.md"), "ref");
        Directory.CreateDirectory(Path.Combine(pkg, "commands"));
        File.WriteAllText(Path.Combine(pkg, "commands", "atlas-log.md"), "log");
        File.WriteAllText(Path.Combine(pkg, "commands", "other.md"), "not ours");
        return (source, Path.Combine(_root, "home", ".claude"));
    }

    [Fact]
    public void Skill_source_is_found_by_walking_up()
    {
        var (source, _) = MakeBundle();
        var deep = Path.Combine(_root, "pkg", "bin", "Debug");
        Directory.CreateDirectory(deep);
        Assert.Equal(Path.GetFullPath(source), Path.GetFullPath(SkillInstaller.ResolveSource(null, deep)!));
        Assert.Null(SkillInstaller.ResolveSource(null, Path.Combine(_root, "nowhere")));
    }

    [Fact]
    public void Skill_state_moves_through_install_change_and_uninstall()
    {
        var (source, claudeDir) = MakeBundle();
        Assert.Equal(SkillState.NotBundled, SkillInstaller.GetState(null, claudeDir));
        Assert.Equal(SkillState.NotInstalled, SkillInstaller.GetState(source, claudeDir));

        var r = SkillInstaller.Install(source, claudeDir, force: false);
        Assert.Equal(2, r.Files);
        Assert.Equal(new[] { "atlas-log.md" }, r.CommandFiles);
        Assert.Equal(SkillState.Installed, SkillInstaller.GetState(source, claudeDir));

        // 사용자가 덧붙인 파일은 '낡음'이 아니다
        File.WriteAllText(Path.Combine(SkillInstaller.SkillTarget(claudeDir), "mine.md"), "x");
        Assert.Equal(SkillState.Installed, SkillInstaller.GetState(source, claudeDir));

        // 앱이 새 버전 스킬을 동봉하면 낡음
        File.WriteAllText(Path.Combine(source, "SKILL.md"), "skill v2");
        Assert.Equal(SkillState.Outdated, SkillInstaller.GetState(source, claudeDir));
        SkillInstaller.Install(source, claudeDir, force: true);
        Assert.Equal(SkillState.Installed, SkillInstaller.GetState(source, claudeDir));
        Assert.False(File.Exists(Path.Combine(SkillInstaller.SkillTarget(claudeDir), "mine.md")));

        // 커맨드 변경도 낡음으로 본다
        File.WriteAllText(Path.Combine(_root, "pkg", "commands", "atlas-log.md"), "log v2");
        Assert.Equal(SkillState.Outdated, SkillInstaller.GetState(source, claudeDir));
    }

    [Fact]
    public void Uninstall_keeps_user_commands()
    {
        var (source, claudeDir) = MakeBundle();
        SkillInstaller.Install(source, claudeDir, force: false);
        var commands = SkillInstaller.CommandsTarget(claudeDir);
        File.WriteAllText(Path.Combine(commands, "atlas-mine.md"), "user's own");
        File.WriteAllText(Path.Combine(commands, "deploy.md"), "user's own");

        var removed = SkillInstaller.Uninstall(source, claudeDir);

        Assert.Equal(new[] { "atlas-log.md" }, removed);
        Assert.False(Directory.Exists(SkillInstaller.SkillTarget(claudeDir)));
        Assert.True(File.Exists(Path.Combine(commands, "atlas-mine.md")));
        Assert.True(File.Exists(Path.Combine(commands, "deploy.md")));
        Assert.Equal(SkillState.NotInstalled, SkillInstaller.GetState(source, claudeDir));
    }
}
