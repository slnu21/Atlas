using ProjectManager.Mcp;

namespace ProjectManager.Tests.Mcp;

public sealed class McpReadOnlyModeTests
{
    [Theory]
    [InlineData("1")]
    [InlineData("true")]
    [InlineData(" TRUE ")]
    [InlineData("yes")]
    [InlineData("on")]
    public void Enabled_values(string v) => Assert.True(McpReadOnlyMode.IsEnabled(v));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("0")]
    [InlineData("no")]
    [InlineData("false")]
    [InlineData("readonly")]
    public void Disabled_values(string? v) => Assert.False(McpReadOnlyMode.IsEnabled(v));
}
