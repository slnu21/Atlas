using System.Text.Json;
using System.Text.Json.Nodes;

namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>
/// Claude Code 에 Atlas MCP 서버를 등록·해제하는 명령 인자와, 등록 여부 판정 — 순수 로직.
/// 실제 실행은 ClaudeSetupService 가 claude CLI 로 한다(설정 파일 형식은 Claude Code 내부 사항이라 직접 쓰지 않는다).
/// </summary>
public static class McpRegistration
{
    public const string ServerName = "atlas";

    /// <summary>`claude mcp add --scope user atlas -- &lt;command&gt;` (사용자 범위 = 어느 폴더에서 켜도 사용).</summary>
    public static IReadOnlyList<string> AddArgs(string command) =>
        new[] { "mcp", "add", "--scope", "user", ServerName, "--", command };

    public static IReadOnlyList<string> RemoveArgs() =>
        new[] { "mcp", "remove", "--scope", "user", ServerName };

    /// <summary>
    /// ~/.claude.json 원문에서 사용자 범위 atlas 서버의 명령을 찾는다.
    /// 등록 안 됨 = (true, null), 파일을 못 읽음/형식 모름 = (false, null).
    /// </summary>
    public static (bool Known, string? Command) ParseUserRegistration(string? claudeJson)
    {
        if (string.IsNullOrWhiteSpace(claudeJson)) return (true, null);
        try
        {
            var root = JsonNode.Parse(claudeJson) as JsonObject;
            if (root is null) return (false, null);
            if (root["mcpServers"] is not JsonObject servers) return (true, null);
            if (servers[ServerName] is not JsonObject atlas) return (true, null);
            var command = atlas["command"]?.GetValue<string>();
            return (true, string.IsNullOrWhiteSpace(command) ? "?" : command);
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException)
        {
            return (false, null);
        }
    }

    /// <summary>Claude Desktop 등 셸 없는 클라이언트용 설정 조각(claude_desktop_config.json 의 mcpServers).</summary>
    public static string DesktopConfigSnippet(string command)
    {
        var doc = new JsonObject
        {
            ["mcpServers"] = new JsonObject
            {
                [ServerName] = new JsonObject { ["command"] = command },
            },
        };
        return doc.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
    }
}
