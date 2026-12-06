using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>프로젝트 유형(#6-5) — 저장·유지·거르기, 모니터링에서 상시형 분리.</summary>
public sealed class ProjectKindTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    private Task<ProjectDto> CreateAsync(string name, ProjectKind kind, string category = "운영") =>
        _h.Svc<ProjectService, ProjectDto>(s => s.CreateAsync(
            new CreateProjectDto(name, category, "", "", ProjectStatus.InProgress, null, null, null, "", "", "", Kind: kind)));

    private Task<int> SeedAsync(int pid, params (WbsStatus st, DateTime? completed)[] items) => _h.With(async sp =>
    {
        var db = sp.GetRequiredService<AppDbContext>();
        foreach (var (st, completed) in items)
            db.WbsItems.Add(new WbsItem { ProjectId = pid, Name = "w", Status = st, Assignee = "", Notes = "", CompletedDate = completed });
        return await db.SaveChangesAsync();
    });

    [Fact]
    public async Task 유형은_저장되고_수정에서_생략하면_유지된다()
    {
        var p = await CreateAsync("요청", ProjectKind.Ongoing);
        Assert.Equal(ProjectKind.Ongoing, p.Kind);
        var upd = new UpdateProjectDto(p.Name, p.Category, "설명", p.Goal, p.Status, p.StartDate, p.EndDate, p.Budget,
            p.Participants, p.Deliverables, p.RelatedLinks, p.GitRepoPath, p.CompletedDate);
        Assert.Equal(ProjectKind.Ongoing, (await _h.Svc<ProjectService, ProjectDto?>(s => s.UpdateAsync(p.Id, upd)))!.Kind);
        var back = await _h.Svc<ProjectService, ProjectDto?>(s => s.UpdateAsync(p.Id, upd with { Kind = ProjectKind.Scheduled }));
        Assert.Equal(ProjectKind.Scheduled, back!.Kind);
        var plainId = await _h.CreateProjectAsync("기본");
        Assert.Equal(ProjectKind.Scheduled, (await _h.Svc<ProjectService, ProjectDto?>(s => s.GetByIdAsync(plainId)))!.Kind);
    }

    [Fact]
    public async Task 목록을_유형으로_거른다()
    {
        await CreateAsync("요청", ProjectKind.Ongoing);
        await CreateAsync("릴리스", ProjectKind.Scheduled);
        var ongoing = await _h.Svc<ProjectService, IEnumerable<ProjectDto>>(s => s.GetAllAsync(new ProjectListFilter(Kind: ProjectKind.Ongoing)));
        Assert.Equal(["요청"], ongoing.Select(x => x.Name));
    }

    [Fact]
    public async Task 모니터링_진척은_일정형만_상시형은_처리_건수로()
    {
        var today = DateTime.Today;
        var sched = await CreateAsync("릴리스", ProjectKind.Scheduled);
        var ong = await CreateAsync("요청", ProjectKind.Ongoing);
        await SeedAsync(sched.Id, (WbsStatus.Done, today), (WbsStatus.InProgress, null));
        await SeedAsync(ong.Id, (WbsStatus.Done, today), (WbsStatus.Done, today), (WbsStatus.InProgress, null));

        var charts = await _h.Svc<MonitoringService, MonitoringChartsDto>(s => s.GetChartsAsync());
        Assert.Equal([sched.Id], charts.WbsProgress.Select(x => x.ProjectId));
        var row = charts.Projects.Single(x => x.ProjectId == ong.Id);
        Assert.Equal(ProjectKind.Ongoing, row.Kind);
        Assert.Equal(2, row.ThisWeekDone);
        Assert.Null(charts.Projects.Single(x => x.ProjectId == sched.Id).ThisWeekDone);

        var cat = (await _h.Svc<MonitoringService, PortfolioRollupDto>(s => s.GetPortfolioRollupAsync())).Rows.Single();
        Assert.Equal(2, cat.ProjectCount);
        Assert.Equal(2, cat.WbsTotal);   // 일정형 작업만
        Assert.Equal(50, cat.WbsProgressPercent);
        Assert.Equal(1, cat.OngoingCount);
        Assert.Equal(2, cat.OngoingThisWeek);
        Assert.Equal(1, cat.OngoingOpen);
    }

    [Fact]
    public async Task 상시형_멈춤은_처리_건수로_판단한다()
    {
        var ong = await CreateAsync("요청", ProjectKind.Ongoing);
        await SeedAsync(ong.Id, (WbsStatus.Done, DateTime.Today.AddDays(-60)), (WbsStatus.InProgress, null));
        // 방금 만들어 활동 기록은 오늘 — 활동 기준이면 멈춤이 아니지만, 처리 0 이 4주를 넘어 멈춤.
        var stale = await _h.Svc<MonitoringService, IReadOnlyList<StaleProjectDto>>(s => s.GetStaleProjectsAsync(14));
        var row = Assert.Single(stale);
        Assert.Equal(ong.Id, row.ProjectId);
        Assert.Equal(60, row.DaysSince);
        var t = await _h.Svc<ThroughputService, ProjectThroughputDto?>(s => s.GetForProjectAsync(ong.Id));
        Assert.True(t!.Stalled);
    }
}
