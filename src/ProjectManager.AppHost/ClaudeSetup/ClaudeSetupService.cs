using System.Diagnostics;
using ProjectManager.AppHost.Services;

namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>
/// 설정 › Claude Code 연동 — 스킬 설치, CLI 명령어 등록(사용자 PATH), MCP 등록(claude CLI 경유).
/// 모두 이 PC 의 사용자 프로필만 바꾼다. 서버 모드에서는 컨트롤러가 막는다.
/// </summary>
public class ClaudeSetupService
{
    private readonly string _baseDir = AppContext.BaseDirectory;
    private readonly string _claudeDir = SkillInstaller.DefaultClaudeDir();
    private readonly string _claudeJson = SkillInstaller.DefaultClaudeJson();

    private bool Packaged => AppPackaging.IsPackaged;

    private string? SkillSource => SkillInstaller.ResolveSource(null, _baseDir);

    private string? CliExe
    {
        get
        {
            if (Packaged) return null;
            var p = Path.Combine(_baseDir, "Atlas-Cli.exe");
            return File.Exists(p) ? p : null;
        }
    }

    private string? McpCommand
    {
        get
        {
            if (Packaged) return "atlas-mcp";
            var p = Path.Combine(_baseDir, "Atlas-Mcp.exe");
            return File.Exists(p) ? p : null;
        }
    }

    public ClaudeSetupStatus GetStatus()
    {
        var cliExe = CliExe;
        var cliReady = Packaged
            || (cliExe is not null && OperatingSystem.IsWindows()
                && UserPathList.Contains(UserPathRegistry.Read(), _baseDir));

        string? json = null;
        var readable = true;
        try { if (File.Exists(_claudeJson)) json = File.ReadAllText(_claudeJson); }
        catch (IOException) { readable = false; }
        catch (UnauthorizedAccessException) { readable = false; }
        var (known, registered) = readable ? McpRegistration.ParseUserRegistration(json) : (false, null);

        var mcpCommand = McpCommand;
        return new ClaudeSetupStatus(
            Packaged,
            ClaudeExecutable.Find(),
            cliExe,
            cliReady,
            SkillInstaller.GetState(SkillSource, _claudeDir).ToString(),
            SkillInstaller.SkillTarget(_claudeDir),
            mcpCommand,
            known,
            registered,
            mcpCommand is null ? null : McpRegistration.DesktopConfigSnippet(mcpCommand));
    }

    public void InstallSkill()
    {
        var source = SkillSource ?? throw new InvalidOperationException("앱에 동봉된 스킬을 찾을 수 없습니다.");
        SkillInstaller.Install(source, _claudeDir, force: true);
    }

    public void UninstallSkill() => SkillInstaller.Uninstall(SkillSource, _claudeDir);

    public void AddCliToPath()
    {
        if (Packaged) throw new InvalidOperationException("Store 설치본은 atlas-cli 를 이미 쓸 수 있습니다.");
        if (CliExe is null) throw new InvalidOperationException("Atlas-Cli.exe 를 찾을 수 없습니다.");
        if (!OperatingSystem.IsWindows()) throw new InvalidOperationException("Windows 에서만 지원합니다.");
        var current = UserPathRegistry.Read();
        if (!UserPathList.Contains(current, _baseDir))
            UserPathRegistry.Write(UserPathList.Add(current, _baseDir));
    }

    public void RemoveCliFromPath()
    {
        if (!OperatingSystem.IsWindows()) throw new InvalidOperationException("Windows 에서만 지원합니다.");
        var current = UserPathRegistry.Read();
        if (UserPathList.Contains(current, _baseDir))
            UserPathRegistry.Write(UserPathList.Remove(current, _baseDir));
    }

    public async Task RegisterMcpAsync(CancellationToken ct)
    {
        var command = McpCommand ?? throw new InvalidOperationException("Atlas-Mcp.exe 를 찾을 수 없습니다.");
        var claude = RequireClaude();
        // 이미 있으면 add 가 실패하므로 먼저 지운다(다른 경로로 등록돼 있던 경우도 새 경로로 바뀐다).
        if (GetStatus().McpRegistered is not null)
            await RunClaudeAsync(claude, McpRegistration.RemoveArgs(), ct);
        await RunClaudeAsync(claude, McpRegistration.AddArgs(command), ct);
    }

    public async Task UnregisterMcpAsync(CancellationToken ct)
        => await RunClaudeAsync(RequireClaude(), McpRegistration.RemoveArgs(), ct);

    private static string RequireClaude() =>
        ClaudeExecutable.Find() ?? throw new InvalidOperationException("Claude Code(claude)를 찾을 수 없습니다.");

    private static async Task RunClaudeAsync(string claude, IReadOnlyList<string> args, CancellationToken ct)
    {
        using var proc = new Process { StartInfo = ClaudeExecutable.StartInfo(claude, args) };
        proc.Start();
        var stdout = proc.StandardOutput.ReadToEndAsync(ct);
        var stderr = proc.StandardError.ReadToEndAsync(ct);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(30));
        try
        {
            await proc.WaitForExitAsync(timeout.Token);
        }
        catch (OperationCanceledException)
        {
            try { proc.Kill(entireProcessTree: true); } catch { /* best-effort */ }
            throw new InvalidOperationException("claude 응답 시간 초과 (30초)");
        }
        if (proc.ExitCode != 0)
        {
            var err = (await stderr).Trim();
            if (err.Length == 0) err = (await stdout).Trim();
            throw new InvalidOperationException(err.Length > 0 ? err : $"claude 실행 실패 (exit {proc.ExitCode})");
        }
    }
}
