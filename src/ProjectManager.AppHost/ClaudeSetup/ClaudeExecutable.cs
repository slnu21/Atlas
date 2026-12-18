using System.Diagnostics;

namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>
/// 이 PC 의 Claude Code CLI 찾기. 네이티브 설치(~/.local/bin/claude.exe) 를 먼저 보고, 없으면 PATH 의
/// claude.exe → claude.cmd(npm 설치) 순. 앱이 PATH 를 늦게 물려받는 경우가 있어 명시 경로를 우선한다.
/// </summary>
public static class ClaudeExecutable
{
    public static string? Find()
    {
        var local = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".local", "bin", "claude.exe");
        if (File.Exists(local)) return local;

        var dirs = (Environment.GetEnvironmentVariable("PATH") ?? string.Empty)
            .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        foreach (var name in new[] { "claude.exe", "claude.cmd" })
            foreach (var dir in dirs)
            {
                try
                {
                    var p = Path.Combine(dir.Trim('"'), name);
                    if (File.Exists(p)) return p;
                }
                catch (ArgumentException) { /* 잘못된 PATH 항목은 건너뛴다 */ }
            }
        return null;
    }

    /// <summary>claude 실행 정보 — .cmd 는 cmd.exe 를 거쳐야 한다.</summary>
    public static ProcessStartInfo StartInfo(string claudePath, IEnumerable<string> args)
    {
        var psi = new ProcessStartInfo
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        if (claudePath.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase))
        {
            psi.FileName = "cmd.exe";
            psi.ArgumentList.Add("/d");
            psi.ArgumentList.Add("/c");
            psi.ArgumentList.Add(claudePath);
        }
        else
        {
            psi.FileName = claudePath;
        }
        foreach (var a in args) psi.ArgumentList.Add(a);
        return psi;
    }
}
