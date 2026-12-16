using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>업무일지 문구 설정 — 서버 AppSetting 저장·검증, 그리고 실제 자동 기록에 반영.</summary>
public sealed class WorkLogLabelServiceTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    // 자동 기록은 주말이면 금요일 일지로 간다 — 날짜는 쿼리 밖에서 계산(EF 가 정적 메서드를 번역하지 못한다).
    private static readonly DateTime LogDay = WorkLogService.ToWeekdayDate(DateTime.Today);

    private Task<string> DoneTextAsync(int pid) => _h.With(async sp =>
        (await sp.GetRequiredService<AppDbContext>().WorkLogs
            .FirstOrDefaultAsync(w => w.ProjectId == pid && w.Date == LogDay))?.Done ?? "");

    private Task<string> IssuesTextAsync(int pid) => _h.With(async sp =>
        (await sp.GetRequiredService<AppDbContext>().WorkLogs
            .FirstOrDefaultAsync(w => w.ProjectId == pid && w.Date == LogDay))?.Issues ?? "");

    [Fact]
    public async Task 저장한_적_없으면_기본_한국어_문구()
    {
        var dto = await _h.Svc<WorkLogLabelService, WorkLogLabelsDto>(s => s.GetAsync());
        Assert.True(dto.IsDefault);
        Assert.Equal(WorkLogLabels.Korean, dto.Labels);
    }

    [Fact]
    public async Task 저장하면_공백을_걷고_다시_읽힌다()
    {
        var saved = await _h.Svc<WorkLogLabelService, WorkLogLabelsDto>(s => s.UpdateAsync(WorkLogLabels.English with { Completed = "  Done  " }));
        Assert.False(saved.IsDefault);
        var back = await _h.Svc<WorkLogLabelService, WorkLogLabelsDto>(s => s.GetAsync());
        Assert.False(back.IsDefault);
        Assert.Equal(WorkLogLabels.English, back.Labels);
    }

    [Fact]
    public async Task 허용되지_않는_문구는_저장하지_않는다()
    {
        await Assert.ThrowsAsync<ArgumentException>(() =>
            _h.Svc<WorkLogLabelService, WorkLogLabelsDto>(s => s.UpdateAsync(WorkLogLabels.Korean with { Task = "(작업)" })));
        Assert.True((await _h.Svc<WorkLogLabelService, WorkLogLabelsDto>(s => s.GetAsync())).IsDefault);
    }

    [Fact]
    public async Task 깨진_저장값은_기본_문구로_계속_기록한다()
    {
        await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            db.AppSettings.Add(new AppSetting { Key = WorkLogLabelService.Key, Value = "{ not json" });
            return await db.SaveChangesAsync();
        });
        var dto = await _h.Svc<WorkLogLabelService, WorkLogLabelsDto>(s => s.GetAsync());
        Assert.True(dto.IsDefault);
        Assert.Equal(WorkLogLabels.Korean, dto.Labels);
    }

    [Fact]
    public async Task 작업_상태_변경과_신규_이슈가_설정_문구로_기록된다()
    {
        var pid = await _h.CreateProjectAsync("p");
        await _h.Svc<WorkLogLabelService, WorkLogLabelsDto>(s => s.UpdateAsync(WorkLogLabels.English));

        await _h.With(async sp =>
        {
            var s = sp.GetRequiredService<WorkLogService>();
            await s.UpsertDoneHierarchicalAsync(pid, DateTime.Today, ["Build"], WorkLogKind.Task, "Sign-in screen", "Jun", WorkLogMerge.DoneMarker.Started);
            await s.UpsertDoneHierarchicalAsync(pid, DateTime.Today, ["Build"], WorkLogKind.Task, "Sign-in screen", "Jun", WorkLogMerge.DoneMarker.Completed);
            await s.AppendIssuesAsync(pid, DateTime.Today, await s.NewIssueLineAsync("Slow search"));
            return 0;
        });

        var lines = (await DoneTextAsync(pid)).Split('\n');
        Assert.Equal(2, lines.Length);
        Assert.Equal("- Build", lines[0]);
        Assert.StartsWith("  - [Done] (Task) Sign-in screen - Jun, ", lines[1]);
        Assert.Equal("- [New] Slow search", await IssuesTextAsync(pid));
    }

    [Fact]
    public async Task 방향_전환_줄은_문구를_바꾼_뒤에도_업무일지로_옮길_때_바꿔치기된다()
    {
        var pid = await _h.CreateProjectAsync("p");
        // 기본 한국어 문구일 때 변경이력 등록 → "- [방향 전환] 범위 축소"
        var log = await _h.Svc<ChangeLogService, ChangeLogDto>(s => s.CreateAsync(
            new CreateChangeLogDto(pid, LogDay, "범위 축소", ImpactLevel.Medium, "", null, null)));
        Assert.Contains("- [방향 전환] 범위 축소", await DoneTextAsync(pid));

        // 문구를 English 로 바꾼 뒤 정리하기(업무일지로 옮기기) → 예전 표기 줄도 찾아서 바꾼다
        await _h.Svc<WorkLogLabelService, WorkLogLabelsDto>(s => s.UpdateAsync(WorkLogLabels.English));
        await _h.Svc<ChangeLogService, ChangeLogToWorkLogResultDto>(s => s.MoveToWorkLogAsync(pid, new ChangeLogToWorkLogDto([log.Id], false)));
        var done = await DoneTextAsync(pid);
        Assert.DoesNotContain("[방향 전환]", done);
        Assert.Contains("- 범위 축소", done);
    }
}
