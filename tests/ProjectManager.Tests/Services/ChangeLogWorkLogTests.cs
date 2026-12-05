using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>변경이력 = 방향 전환 — 요약 줄 추출과 등록 시 업무일지 [방향 전환] 줄 (#5, 옛 changelog 하네스).</summary>
public sealed class ChangeLogWorkLogTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    [Theory]
    [InlineData("요약: 범위에서 PDF 내보내기 제외\n\n## 변경 전\n포함", "범위에서 PDF 내보내기 제외")]
    [InlineData("Summary: Drop PDF export\n\n## Before", "Drop PDF export")]
    [InlineData("요약: \n\n## 변경 전\n\n\n## 변경 후\n\n\n## 사유\n\n\n## 영향\n", "")]
    [InlineData("## 변경 전\n- 일정 3월 말\n## 변경 후\n- 4월 말", "일정 3월 말")]
    [InlineData("API 응답 형식을 v2 로 전환\n세부...", "API 응답 형식을 v2 로 전환")]
    public void SummaryLine_picks_summary_or_first_plain_line(string content, string expected)
        => Assert.Equal(expected, ChangeLogService.SummaryLine(content));

    [Fact]
    public void SummaryLine_is_capped_at_80_chars_plus_ellipsis()
        => Assert.Equal(81, ChangeLogService.SummaryLine("요약: " + new string('가', 100)).Length);

    [Fact]
    public async Task Creating_a_change_adds_one_direction_change_line_to_that_days_work_log()
    {
        var pid = await _h.CreateProjectAsync("P");
        var day = new DateTime(2026, 12, 1);
        await _h.Svc<ChangeLogService, int>(async cl =>
        {
            await cl.CreateAsync(new CreateChangeLogDto(pid, day, "요약: 1차 범위에서 모바일 제외\n\n## 변경 전\n웹+모바일", ImpactLevel.High, "", null, null));
            await cl.CreateAsync(new CreateChangeLogDto(pid, day, "요약: \n\n## 변경 전\n\n## 변경 후\n", ImpactLevel.Low, "", null, null));
            return 0;
        });
        var done = await _h.With(async sp =>
            (await sp.GetRequiredService<AppDbContext>().WorkLogs.FirstOrDefaultAsync(w => w.ProjectId == pid && w.Date == day))?.Done ?? "");
        Assert.Contains("- [방향 전환] 1차 범위에서 모바일 제외", done);
        Assert.Single(done.Split('\n'), l => l.Contains("[방향 전환]"));   // 요약이 빈 두 번째 건은 안 남김
    }
}
