using ProjectManager.Cli;

namespace ProjectManager.Tests.Cli;

/// <summary>한 exe(Atlas-Cli.exe)가 불린 이름으로 CLI/MCP 를 가른다 — MSIX 시작 메뉴 항목 1개 구조의 핵심.</summary>
public sealed class LaunchModeTests
{
    [Theory]
    [InlineData("\"C:\\Program Files\\WindowsApps\\Atlas\\atlas-mcp.exe\" --x", "atlas-mcp")]
    [InlineData("C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\atlas-cli.exe wbs list", "atlas-cli")]
    [InlineData("atlas-mcp", "atlas-mcp")]
    [InlineData("   Atlas-Cli.exe", "Atlas-Cli")]
    [InlineData("\"\" x", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void InvokedName(string? commandLine, string? expected)
        => Assert.Equal(expected, LaunchMode.InvokedName(commandLine));

    [Fact]
    public void Mcp_alias_name_wins_over_arguments()
        => Assert.True(LaunchMode.IsMcp("\"C:\\x\\ATLAS-MCP.EXE\"", ["wbs", "list"]));

    [Fact]
    public void Mcp_verb_starts_server_from_cli_name()
    {
        Assert.True(LaunchMode.IsMcp("atlas-cli.exe mcp", ["mcp"]));
        Assert.False(LaunchMode.IsMcp("atlas-cli.exe wbs list", ["wbs", "list"]));
        Assert.False(LaunchMode.IsMcp(null, []));
    }

    [Fact]
    public void StripMcpVerb_removes_only_leading_verb()
    {
        Assert.Equal(["--flag"], LaunchMode.StripMcpVerb(["MCP", "--flag"]));
        Assert.Equal(["wbs", "mcp"], LaunchMode.StripMcpVerb(["wbs", "mcp"]));
        Assert.Empty(LaunchMode.StripMcpVerb([]));
    }
}
