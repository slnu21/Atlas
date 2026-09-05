namespace ProjectManager.Cli;

/// <summary>
/// 이 프로세스가 CLI 인지 MCP stdio 서버인지 가른다.
///
/// MSIX 는 <c>windows.appExecutionAlias</c> 를 <c>&lt;Application&gt;</c> 당 하나만 허용한다.
/// exe 마다 Application 을 두면 시작 메뉴 '모든 앱'에 그 수만큼 항목이 생기고
/// (<c>AppListEntry="none"</c> 으로 숨기면 Store 가 헤드리스 앱이라며 거부한다),
/// 사용자는 눌러도 창이 안 뜨는 항목을 고장으로 읽는다. 그래서 <c>Atlas-Cli.exe</c> 하나가
/// <c>atlas-cli</c>·<c>atlas-mcp</c> 두 별칭을 겸하고 불린 이름으로 모드를 가른다.
/// → docs/pitfalls.md
/// </summary>
internal static class LaunchMode
{
    private const string McpAliasStem = "atlas-mcp";
    private const string McpVerb = "mcp";

    /// <summary>MCP 서버로 떠야 하는가. 별칭 이름이 우선, 없으면 <c>mcp</c> 서브커맨드.</summary>
    internal static bool IsMcp(string? win32CommandLine, IReadOnlyList<string> args)
    {
        if (string.Equals(InvokedName(win32CommandLine), McpAliasStem, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return args.Count > 0 && string.Equals(args[0], McpVerb, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary><c>mcp</c> 서브커맨드로 들어왔으면 그 낱말을 떼고 나머지를 MCP 본체에 넘긴다.</summary>
    internal static string[] StripMcpVerb(string[] args)
        => args.Length > 0 && string.Equals(args[0], McpVerb, StringComparison.OrdinalIgnoreCase)
            ? args[1..]
            : args;

    /// <summary>
    /// 명령줄 원문에서 argv[0] 을 떼어 확장자 없는 파일명을 돌려준다.
    /// 따옴표로 감싼 경로(<c>"C:\...\atlas-mcp.exe" a b</c>)와 맨 경로 둘 다 받는다.
    /// </summary>
    internal static string? InvokedName(string? commandLine)
    {
        if (string.IsNullOrWhiteSpace(commandLine))
        {
            return null;
        }

        var line = commandLine.TrimStart();
        string token;
        if (line[0] == '"')
        {
            var close = line.IndexOf('"', 1);
            if (close <= 1)
            {
                return null;
            }

            token = line[1..close];
        }
        else
        {
            var space = line.IndexOf(' ');
            token = space < 0 ? line : line[..space];
        }

        var name = Path.GetFileNameWithoutExtension(token);
        return string.IsNullOrEmpty(name) ? null : name;
    }
}
