namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>
/// Claude Code 스킬·커맨드 설치 — 배포본에 동봉된 skills/atlas 와 형제 commands/atlas-*.md 를
/// 사용자 프로필의 ~/.claude 로 복사한다. CLI(`atlas-cli skill install`)와 설정 화면이 같은 로직을 쓴다.
/// MSIX 인스톨러는 ~/.claude 에 못 쓰지만(샌드박스), 사용자 권한으로 도는 앱·CLI 는 쓸 수 있다.
/// 커맨드는 사용자와 공유되는 ~/.claude/commands 에 들어가므로 디렉토리 삭제 없이 atlas-*.md 만 다룬다(비파괴).
/// </summary>
public static class SkillInstaller
{
    public const string CommandPattern = "atlas-*.md";

    /// <summary>Claude Code 가 설정 폴더를 옮기는 환경 변수 — 있으면 ~/.claude 대신 이 폴더를 쓴다.</summary>
    public const string ConfigDirEnvVar = "CLAUDE_CONFIG_DIR";

    /// <summary>~/.claude (CLAUDE_CONFIG_DIR 이 있으면 그 폴더).</summary>
    public static string DefaultClaudeDir()
    {
        var overridden = Environment.GetEnvironmentVariable(ConfigDirEnvVar);
        return string.IsNullOrWhiteSpace(overridden)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".claude")
            : overridden;
    }

    /// <summary>Claude Code 전역 설정 파일 — ~/.claude.json (CLAUDE_CONFIG_DIR 이 있으면 그 안의 .claude.json).</summary>
    public static string DefaultClaudeJson()
    {
        var overridden = Environment.GetEnvironmentVariable(ConfigDirEnvVar);
        return string.IsNullOrWhiteSpace(overridden)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".claude.json")
            : Path.Combine(overridden, ".claude.json");
    }

    public static string SkillTarget(string claudeDir) => Path.Combine(claudeDir, "skills", "atlas");

    public static string CommandsTarget(string claudeDir) => Path.Combine(claudeDir, "commands");

    /// <summary>
    /// 동봉 스킬 위치 — from &gt; 각 시작점 바로 아래 skills/atlas &gt; 시작점에서 위로 8단계(dev 레포).
    /// SKILL.md 존재로 검증. 없으면 null.
    /// </summary>
    public static string? ResolveSource(string? from, params string[] starts)
    {
        var candidates = new List<string>();
        if (!string.IsNullOrWhiteSpace(from)) candidates.Add(from);
        foreach (var start in starts)
        {
            var dir = new DirectoryInfo(start);
            for (var i = 0; i < 8 && dir is not null; i++, dir = dir.Parent)
                candidates.Add(Path.Combine(dir.FullName, "skills", "atlas"));
        }
        return candidates.FirstOrDefault(p => File.Exists(Path.Combine(p, "SKILL.md")));
    }

    /// <summary>skills/atlas 의 패키지 루트(= skills 의 부모)에 있는 형제 commands/. atlas-*.md 존재로 검증.</summary>
    public static string? ResolveCommandsSource(string skillSource)
    {
        var pkg = Directory.GetParent(Path.GetFullPath(skillSource).TrimEnd('\\', '/'))?.Parent;
        if (pkg is null) return null;
        var dir = Path.Combine(pkg.FullName, "commands");
        return Directory.Exists(dir) && Directory.GetFiles(dir, CommandPattern).Length > 0 ? dir : null;
    }

    /// <summary>스킬(전용 폴더)과 커맨드(공유 폴더, atlas-*.md 만)를 설치·갱신한다. force 면 스킬 폴더를 비우고 다시 복사.</summary>
    public static SkillInstallResult Install(string source, string claudeDir, bool force)
    {
        var skillTarget = SkillTarget(claudeDir);
        if (force && Directory.Exists(skillTarget))
            Directory.Delete(skillTarget, recursive: true);
        var files = CopyDir(source, skillTarget);

        var commandsSrc = ResolveCommandsSource(source);
        var commandsTarget = CommandsTarget(claudeDir);
        var commandFiles = commandsSrc is null
            ? Array.Empty<string>()
            : CopyAtlasCommands(commandsSrc, commandsTarget);

        return new SkillInstallResult(source, skillTarget, files, commandFiles,
            commandsSrc is null ? null : commandsTarget);
    }

    /// <summary>
    /// 설치본 상태. 동봉본의 모든 파일이 설치본에 같은 내용으로 있으면 Installed.
    /// (설치본에만 있는 파일은 무시 — 사용자가 덧붙인 메모를 '낡음'으로 보지 않는다.)
    /// </summary>
    public static SkillState GetState(string? source, string claudeDir)
    {
        if (source is null) return SkillState.NotBundled;
        var skillTarget = SkillTarget(claudeDir);
        if (!File.Exists(Path.Combine(skillTarget, "SKILL.md"))) return SkillState.NotInstalled;

        foreach (var file in Directory.GetFiles(source, "*", SearchOption.AllDirectories))
        {
            var rel = Path.GetRelativePath(source, file);
            if (!SameContent(file, Path.Combine(skillTarget, rel))) return SkillState.Outdated;
        }
        var commandsSrc = ResolveCommandsSource(source);
        if (commandsSrc is not null)
        {
            var commandsTarget = CommandsTarget(claudeDir);
            foreach (var file in Directory.GetFiles(commandsSrc, CommandPattern))
                if (!SameContent(file, Path.Combine(commandsTarget, Path.GetFileName(file))))
                    return SkillState.Outdated;
        }
        return SkillState.Installed;
    }

    /// <summary>
    /// 제거 — 스킬 폴더 통째, 커맨드는 동봉본에 있는 이름만 지운다(사용자가 만든 다른 atlas-*.md 는 보존).
    /// 지운 커맨드 파일 이름을 돌려준다.
    /// </summary>
    public static string[] Uninstall(string? source, string claudeDir)
    {
        var skillTarget = SkillTarget(claudeDir);
        if (Directory.Exists(skillTarget)) Directory.Delete(skillTarget, recursive: true);

        var commandsSrc = source is null ? null : ResolveCommandsSource(source);
        if (commandsSrc is null) return Array.Empty<string>();
        var commandsTarget = CommandsTarget(claudeDir);
        var removed = new List<string>();
        foreach (var file in Directory.GetFiles(commandsSrc, CommandPattern))
        {
            var name = Path.GetFileName(file);
            var target = Path.Combine(commandsTarget, name);
            if (!File.Exists(target)) continue;
            File.Delete(target);
            removed.Add(name);
        }
        return removed.ToArray();
    }

    private static bool SameContent(string a, string b)
    {
        if (!File.Exists(b)) return false;
        var fa = new FileInfo(a);
        var fb = new FileInfo(b);
        if (fa.Length != fb.Length) return false;
        return File.ReadAllBytes(a).AsSpan().SequenceEqual(File.ReadAllBytes(b));
    }

    // 공유 폴더(~/.claude/commands)에 atlas-*.md 만 파일 단위 덮어쓰기 — 사용자의 다른 커맨드는 보존.
    private static string[] CopyAtlasCommands(string src, string dst)
    {
        Directory.CreateDirectory(dst);
        var names = new List<string>();
        foreach (var file in Directory.GetFiles(src, CommandPattern))
        {
            var name = Path.GetFileName(file);
            File.Copy(file, Path.Combine(dst, name), overwrite: true);
            names.Add(name);
        }
        return names.ToArray();
    }

    private static int CopyDir(string src, string dst)
    {
        Directory.CreateDirectory(dst);
        var n = 0;
        foreach (var file in Directory.GetFiles(src))
        {
            File.Copy(file, Path.Combine(dst, Path.GetFileName(file)), overwrite: true);
            n++;
        }
        foreach (var dir in Directory.GetDirectories(src))
            n += CopyDir(dir, Path.Combine(dst, Path.GetFileName(dir)));
        return n;
    }
}
