using System.Text.Json;
using System.Text.Json.Nodes;

namespace ProjectManager.Mcp;

/// <summary>
/// 도구 입력 스키마에서 뜻이 없는 바이트를 덜어 낸다. MCP 클라이언트는 도구 목록 전체를 대화마다 싣는다.
/// <list type="bullet">
/// <item><c>"default": null</c> · <c>"default": false</c> — 선택 인자라 빠지면 원래 그 값이다(필수 목록에 없음).</item>
/// <item><c>"format": "date-time"</c> — C# <c>DateTime?</c> 에서 붙는데, Atlas 날짜 인자는 날짜만(YYYY-MM-DD, 설명에 적혀 있음) 받으므로 오히려 틀린 안내다.</item>
/// </list>
/// 타입·필수·열거값·숫자 기본값은 그대로 둔다(뜻이 있다).
/// </summary>
public static class McpSchemaSlimmer
{
    public static JsonElement Slim(JsonElement schema)
    {
        var node = JsonNode.Parse(schema.GetRawText());
        if (node is null) return schema;
        Visit(node);
        return JsonSerializer.SerializeToElement(node);
    }

    private static void Visit(JsonNode node)
    {
        switch (node)
        {
            case JsonObject obj:
                if (obj.TryGetPropertyValue("default", out var d) && (d is null || (d is JsonValue v && v.TryGetValue<bool>(out var b) && !b)))
                    obj.Remove("default");
                if (obj.TryGetPropertyValue("format", out var f) && f is JsonValue fv && fv.TryGetValue<string>(out var fs) && fs == "date-time")
                    obj.Remove("format");
                foreach (var (_, child) in obj.ToList())
                    if (child is not null) Visit(child);
                break;
            case JsonArray arr:
                foreach (var child in arr)
                    if (child is not null) Visit(child);
                break;
        }
    }
}
