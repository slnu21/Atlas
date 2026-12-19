using System.ComponentModel;
using System.Reflection;
using System.Text;
using System.Text.Json;
using ModelContextProtocol.Server;
using ProjectManager.Mcp;

namespace ProjectManager.Tests.Mcp;

/// <summary>
/// MCP 도구 목록 크기 — 클라이언트가 대화마다 통째로 싣는다.
/// 스키마의 뜻 없는 바이트 덜어 내기(McpSchemaSlimmer)와, 핵심 묶음 설명이 다시 불어나지 않게 막는 예산.
/// </summary>
public sealed class McpSchemaSlimmerTests
{
    private static JsonElement Parse(string json) => JsonDocument.Parse(json).RootElement.Clone();

    [Fact]
    public void Removes_null_and_false_defaults_and_datetime_format_but_keeps_meaning()
    {
        var schema = Parse("""
        {"type":"object","properties":{
          "projectId":{"description":"프로젝트 ID","type":"integer"},
          "open":{"type":"boolean","default":false},
          "limit":{"type":["integer","null"],"default":null},
          "page":{"type":"integer","default":50},
          "strict":{"type":"boolean","default":true},
          "from":{"type":["string","null"],"format":"date-time","default":null},
          "email":{"type":"string","format":"email"},
          "statuses":{"type":["array","null"],"items":{"type":"string","enum":["Open","Done"]},"default":null}
        },"required":["projectId"]}
        """);

        var slim = McpSchemaSlimmer.Slim(schema);
        var p = slim.GetProperty("properties");

        Assert.False(p.GetProperty("open").TryGetProperty("default", out _));
        Assert.False(p.GetProperty("limit").TryGetProperty("default", out _));
        Assert.False(p.GetProperty("from").TryGetProperty("default", out _));
        Assert.False(p.GetProperty("from").TryGetProperty("format", out _));
        Assert.False(p.GetProperty("statuses").TryGetProperty("default", out _));
        // 뜻이 있는 것은 그대로
        Assert.Equal(50, p.GetProperty("page").GetProperty("default").GetInt32());
        Assert.True(p.GetProperty("strict").GetProperty("default").GetBoolean());
        Assert.Equal("email", p.GetProperty("email").GetProperty("format").GetString());
        Assert.Equal(2, p.GetProperty("statuses").GetProperty("items").GetProperty("enum").GetArrayLength());
        Assert.Equal("projectId", slim.GetProperty("required")[0].GetString());
        Assert.Equal("프로젝트 ID", p.GetProperty("projectId").GetProperty("description").GetString());
        Assert.True(slim.GetRawText().Length < schema.GetRawText().Length);
    }

    // 핵심 25개 도구 설명(도구 + 인자) 의 UTF-8 바이트 상한. 2026-12-19 다이어트 후 8,506 bytes(전 10,513).
    // 넘으면: 새 설명이 꼭 필요한지 보고, 필요하면 다른 곳을 줄이거나 이 상한을 사유와 함께 올린다.
    private const int CoreDescriptionBudgetBytes = 9_000;

    [Fact]
    public void Core_tool_descriptions_stay_within_budget()
    {
        var core = McpToolsets.Core.ToHashSet();
        var methods = typeof(McpEntry).Assembly.GetTypes()
            .SelectMany(t => t.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance))
            .Where(m => m.GetCustomAttribute<McpServerToolAttribute>()?.Name is { } n && core.Contains(n))
            .ToList();
        Assert.Equal(25, methods.Count);

        static int Bytes(string? s) => s is null ? 0 : Encoding.UTF8.GetByteCount(s);
        var total = methods.Sum(m =>
            Bytes(m.GetCustomAttribute<DescriptionAttribute>()?.Description)
            + m.GetParameters().Sum(p => Bytes(p.GetCustomAttribute<DescriptionAttribute>()?.Description)));

        Assert.True(total <= CoreDescriptionBudgetBytes,
            $"핵심 도구 설명 {total} bytes > 예산 {CoreDescriptionBudgetBytes} — 대화마다 실리는 크기라 늘리기 전에 줄일 곳을 찾을 것");
    }
}
