using System.CommandLine;
using ProjectManager.Cli.Commands;

namespace ProjectManager.Tests.Cli;

/// <summary>목록 옵션(IntList) — 생략과 빈 목록을 구분해야 update 가 연결을 지우지 않는다.</summary>
public sealed class CliOptionsTests
{
    private static (Command Cmd, Option<int[]?> Opt) Build()
    {
        var opt = CliOptions.IntList("--wbs", "ids");
        return (new Command("t") { opt }, opt);
    }

    [Fact]
    public void Omitted_list_option_is_null_not_empty()
    {
        var (cmd, opt) = Build();
        var pr = cmd.Parse("");
        Assert.Null(CliOptions.GivenList(pr, opt));
        // 함정 기록: 그냥 꺼내면 생략해도 빈 배열이 나온다 — 그래서 GivenList 가 필요하다.
        Assert.Empty(pr.GetValueForOption(opt) ?? []);
    }

    [Theory]
    [InlineData("--wbs 1,2", new[] { 1, 2 })]
    [InlineData("--wbs 3 --wbs 4", new[] { 3, 4 })]
    public void Given_list_option_returns_values(string args, int[] expected)
    {
        var (cmd, opt) = Build();
        Assert.Equal(expected, CliOptions.GivenList(cmd.Parse(args), opt));
    }
}
