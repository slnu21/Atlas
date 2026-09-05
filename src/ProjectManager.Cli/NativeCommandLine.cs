using System.Runtime.InteropServices;

namespace ProjectManager.Cli;

/// <summary>
/// 프로세스의 <b>진짜</b> Win32 명령줄(PEB)을 읽는다.
///
/// <c>Environment.CommandLine</c> 을 쓰면 안 된다 — .NET 호스트(apphost)가 argv[0] 을
/// 관리 dll 경로로 바꿔치기해서 실행에 쓰인 이름이 사라진다. 실측(2026-09-06, MSIX 등록본):
/// <code>
///   별칭 atlas-mcp.exe 로 실행
///     Environment.CommandLine             = "...\Atlas-Cli.dll" someverb
///     Environment.GetCommandLineArgs()[0] = "...\Atlas-Cli.dll"
///     Environment.ProcessPath             = "...\Atlas-Cli.exe"
///     GetCommandLineW()                   = "...\WindowsApps\atlas-mcp.exe" someverb   ← 여기만 살아 있다
/// </code>
/// 별칭 이름으로 모드를 가르는 이상 PEB 원문이 유일한 근거다.
/// </summary>
internal static class NativeCommandLine
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetCommandLineW();

    /// <summary>못 읽으면 null — 호출부는 인자 기반 판정으로 폴백한다(fail-soft).</summary>
    internal static string? Get()
    {
        try
        {
            return Marshal.PtrToStringUni(GetCommandLineW());
        }
        catch (Exception)
        {
            return null;
        }
    }
}
