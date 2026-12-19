using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>
/// 주간 업무일지 블록 — 화면은 서버의 한국어 dayLabel 대신 Date 와 IsWeekFinal 로 UI 언어 이름표를 붙인다.
/// 그래서 '주간 최종'(5일 합본) 블록에만 IsWeekFinal 이 서야 한다.
/// </summary>
public sealed class WeeklyWorkLogLabelTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    [Fact]
    public async Task 주간_최종_블록에만_IsWeekFinal_이_선다()
    {
        var monday = new DateTime(2026, 12, 14);
        var pid = await _h.CreateProjectAsync("주간 라벨");
        await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            db.WorkLogs.Add(new WorkLog { ProjectId = pid, Date = monday, Done = "- 월요일 일" });
            db.WorkLogs.Add(new WorkLog { ProjectId = pid, Date = monday.AddDays(1), Done = "- 화요일 일" });
            await db.SaveChangesAsync();
            return 0;
        });

        var daily = await _h.Svc<MonitoringService, WeeklyWorkLogDto>(s => s.GetWeeklyWorkLogsAsync(monday));
        var days = daily.Projects.Single(p => p.ProjectId == pid).Days.ToList();
        Assert.NotEmpty(days);
        Assert.All(days, d => Assert.False(d.IsWeekFinal));
        Assert.Contains(days, d => d.Date == "2026-12-15" && d.Done.Contains("화요일"));

        var final = await _h.Svc<MonitoringService, WeeklyWorkLogDto>(s => s.GetWeeklyWorkLogsAsync(monday, finalState: true));
        var block = Assert.Single(final.Projects.Single(p => p.ProjectId == pid).Days);
        Assert.True(block.IsWeekFinal);
        Assert.Equal("2026-12-14", block.Date);
    }
}
