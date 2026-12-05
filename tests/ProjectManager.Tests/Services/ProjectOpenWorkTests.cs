using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>프로젝트 완료 가드·남은 작업 일괄 정리·주의 목록 제외 (#6-4, 옛 openwork 하네스).</summary>
public sealed class ProjectOpenWorkTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    private async Task<int> SeedAsync(string name, DateTime? overdueEnd = null)
    {
        var pid = await _h.CreateProjectAsync(name);
        await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            WbsItem W(string n, WbsStatus st, WbsKind k = WbsKind.Task, DateTime? end = null) =>
                new() { ProjectId = pid, Name = n, Status = st, Kind = k, Assignee = "", Notes = "", EndDate = end };
            db.WbsItems.AddRange(
                W("그룹", WbsStatus.Waiting, WbsKind.Group),
                W("대기 작업", WbsStatus.Waiting, end: overdueEnd),
                W("진행 작업", WbsStatus.InProgress),
                W("완료 작업", WbsStatus.Done),
                W("중단 작업", WbsStatus.Suspended));
            return await db.SaveChangesAsync();
        });
        return pid;
    }

    private static UpdateProjectDto ToDone(ProjectDto p, OpenWorkAction? a, DateTime? completed = null) => new(
        p.Name, p.Category, p.Description, p.Goal, ProjectStatus.Done, p.StartDate, p.EndDate, p.Budget,
        p.Participants, p.Deliverables, p.RelatedLinks, p.GitRepoPath, completed, a);

    private Task<ProjectDto?> CompleteAsync(int pid, OpenWorkAction? a, DateTime? completed = null) =>
        _h.Svc<ProjectService, ProjectDto?>(async s => await s.UpdateAsync(pid, ToDone((await s.GetByIdAsync(pid))!, a, completed)));

    private Task<Dictionary<string, WbsStatus>> StatusesAsync(int pid) => _h.With(sp =>
        sp.GetRequiredService<AppDbContext>().WbsItems.Where(w => w.ProjectId == pid).ToDictionaryAsync(w => w.Name, w => w.Status));

    [Fact]
    public async Task OpenWork_excludes_groups_done_and_suspended()
    {
        var pid = await SeedAsync("P");
        var ow = await _h.Svc<ProjectService, OpenWorkSummaryDto>(s => s.GetOpenWorkAsync(pid));
        Assert.Equal(2, ow.Count);
    }

    [Fact]
    public async Task Completing_without_action_is_rejected_and_nothing_changes()
    {
        var pid = await SeedAsync("P");
        var ex = await Assert.ThrowsAsync<ProjectOpenWorkException>(() => CompleteAsync(pid, null));
        Assert.Equal(2, ex.Summary.Count);
        var p = await _h.Svc<ProjectService, ProjectDto?>(s => s.GetByIdAsync(pid));
        Assert.Equal(ProjectStatus.InProgress, p!.Status);
    }

    [Fact]
    public async Task Suspend_closes_open_tasks_only_and_stamps_completion()
    {
        var pid = await SeedAsync("P");
        await CompleteAsync(pid, OpenWorkAction.Suspend);
        var st = await StatusesAsync(pid);
        Assert.Equal(WbsStatus.Suspended, st["대기 작업"]);
        Assert.Equal(WbsStatus.Suspended, st["진행 작업"]);
        Assert.Equal(WbsStatus.Waiting, st["그룹"]);
        Assert.Equal(WbsStatus.Done, st["완료 작업"]);
        var p = await _h.Svc<ProjectService, ProjectDto?>(s => s.GetByIdAsync(pid));
        Assert.Equal(ProjectStatus.Done, p!.Status);
        Assert.Equal(DateTime.Today, p.CompletedDate);
    }

    [Fact]
    public async Task Complete_uses_project_completion_date_for_tasks()
    {
        var pid = await SeedAsync("P");
        var completed = new DateTime(2026, 11, 20);
        await CompleteAsync(pid, OpenWorkAction.Complete, completed);
        var done = await _h.With(sp => sp.GetRequiredService<AppDbContext>().WbsItems
            .Where(w => w.ProjectId == pid && (w.Name == "대기 작업" || w.Name == "진행 작업")).ToListAsync());
        Assert.All(done, w => { Assert.Equal(WbsStatus.Done, w.Status); Assert.Equal(completed, w.CompletedDate); });
    }

    [Fact]
    public async Task Keep_leaves_tasks_but_drops_them_from_risk_list()
    {
        var pid = await SeedAsync("P", overdueEnd: DateTime.Today.AddDays(-5));
        var before = await _h.Svc<MonitoringService, MonitoringRiskDto>(s => s.GetRiskOverviewAsync());
        await CompleteAsync(pid, OpenWorkAction.Keep);
        var st = await StatusesAsync(pid);
        Assert.Equal(WbsStatus.Waiting, st["대기 작업"]);
        Assert.Equal(WbsStatus.InProgress, st["진행 작업"]);
        var after = await _h.Svc<MonitoringService, MonitoringRiskDto>(s => s.GetRiskOverviewAsync());
        Assert.Single(before.OverdueWbs);
        Assert.Empty(after.OverdueWbs);

        // 나중에 남은 작업 정리
        var closed = await _h.Svc<ProjectService, CloseOpenWorkResultDto>(s => s.CloseOpenWorkAsync(pid, OpenWorkAction.Suspend));
        Assert.Equal(2, closed.Affected);
        Assert.Equal(WbsStatus.Suspended, (await StatusesAsync(pid))["대기 작업"]);

        // 이미 Done 인 프로젝트 편집은 가드 없음
        var edited = await _h.Svc<ProjectService, ProjectDto?>(async s =>
        {
            var cur = (await s.GetByIdAsync(pid))!;
            return await s.UpdateAsync(pid, ToDone(cur, null, cur.CompletedDate) with { Description = "편집" });
        });
        Assert.Equal("편집", edited?.Description);
    }

    [Fact]
    public async Task Project_without_open_work_completes_without_action()
    {
        var pid = await _h.CreateProjectAsync("P");
        var p = await CompleteAsync(pid, null);
        Assert.Equal(ProjectStatus.Done, p?.Status);
    }
}
