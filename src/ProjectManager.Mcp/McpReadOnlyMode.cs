namespace ProjectManager.Mcp;

/// <summary>읽기 전용 MCP 모드 스위치 — 환경 변수 <c>ATLAS_MCP_READONLY</c> 가 1/true/yes/on 이면 켜진다.</summary>
public static class McpReadOnlyMode
{
    public const string EnvVar = "ATLAS_MCP_READONLY";

    public static bool IsEnabled(string? value) =>
        value?.Trim().ToLowerInvariant() is "1" or "true" or "yes" or "on";
}
