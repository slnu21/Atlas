using System.Reflection;
using ModelContextProtocol.Server;
using ProjectManager.Mcp;

namespace ProjectManager.Tests.Mcp;

/// <summary>MCP 도구 묶음 — 모든 도구가 정확히 한 묶음에 속하고, 환경 변수 해석이 맞는지.</summary>
public sealed class McpToolsetsTests
{
    // 서버가 실제로 등록하는 도구 이름 = Mcp 어셈블리의 [McpServerTool(Name = ...)].
    private static readonly string[] Registered = typeof(McpEntry).Assembly.GetTypes()
        .SelectMany(t => t.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance))
        .Select(m => m.GetCustomAttribute<McpServerToolAttribute>()?.Name)
        .OfType<string>()
        .ToArray();

    private static IEnumerable<string> AllAssigned =>
        McpToolsets.Core.Concat(McpToolsets.Optional.Values.SelectMany(v => v));

    [Fact]
    public void Every_registered_tool_is_in_exactly_one_set()
    {
        Assert.Equal(95, Registered.Length);
        var assigned = AllAssigned.ToList();
        var missing = Registered.Except(assigned).ToList();
        Assert.True(missing.Count == 0, "묶음에 없는 도구: " + string.Join(", ", missing));
        var dupes = assigned.GroupBy(n => n).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
        Assert.True(dupes.Count == 0, "두 묶음에 있는 도구: " + string.Join(", ", dupes));
        var ghosts = assigned.Except(Registered).ToList();
        Assert.True(ghosts.Count == 0, "없는 도구 이름: " + string.Join(", ", ghosts));
    }

    [Fact]
    public void Core_is_25_and_keeps_the_agent_workflow_tools()
    {
        Assert.Equal(25, McpToolsets.Core.Count);
        foreach (var name in new[] { "atlas_wbs_context", "atlas_search", "atlas_wbs_update", "atlas_issue_create", "atlas_decision_create" })
            Assert.Contains(name, McpToolsets.Core);
        Assert.DoesNotContain(McpToolsets.Core, n => n.EndsWith("_delete", StringComparison.Ordinal));
    }

    [Fact]
    public void Deletes_live_only_in_the_delete_set()
    {
        var deletes = Registered.Where(n => n.EndsWith("_delete", StringComparison.Ordinal)).OrderBy(n => n);
        Assert.Equal(deletes, McpToolsets.Optional["delete"].OrderBy(n => n));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("core")]
    public void Empty_or_core_means_core_only(string? value)
    {
        var allowed = McpToolsets.Resolve(value, out var unknown);
        Assert.NotNull(allowed);
        Assert.Equal(McpToolsets.Core.OrderBy(n => n), allowed!.OrderBy(n => n));
        Assert.Empty(unknown);
    }

    [Theory]
    [InlineData("all")]
    [InlineData("ALL")]
    [InlineData("schedule, all")]
    public void All_means_no_filter(string value) => Assert.Null(McpToolsets.Resolve(value, out _));

    [Fact]
    public void Named_sets_add_to_core_and_unknown_names_are_reported()
    {
        var allowed = McpToolsets.Resolve("Schedule; templates  nope", out var unknown)!;
        Assert.Equal(25 + 9 + 6, allowed.Count);
        Assert.Contains("atlas_wbs_reschedule", allowed);
        Assert.Contains("atlas_template_apply", allowed);
        Assert.DoesNotContain("atlas_project_delete", allowed);
        Assert.Equal(new[] { "nope" }, unknown);
    }
}
