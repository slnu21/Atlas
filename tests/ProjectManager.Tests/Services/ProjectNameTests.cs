using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>프로젝트 이름 필수 — 화면·CLI·MCP 가 같은 서비스 경로라 여기서 막는다.</summary>
public sealed class ProjectNameTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    private static CreateProjectDto Create(string name) =>
        new(name, "", "", "", ProjectStatus.InProgress, null, null, null, "", "", "");

    private static UpdateProjectDto Update(ProjectDto p, string name, ProjectStatus? status = null) =>
        new(name, p.Category, p.Description, p.Goal, status ?? p.Status, p.StartDate, p.EndDate, p.Budget,
            p.Participants, p.Deliverables, p.RelatedLinks, p.GitRepoPath, p.CompletedDate);

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task 빈_이름으로는_만들_수_없다(string name)
    {
        var ex = await Assert.ThrowsAsync<ArgumentException>(() => _h.Svc<ProjectService, ProjectDto>(s => s.CreateAsync(Create(name))));
        Assert.Equal("프로젝트 이름을 입력하세요.", ex.Message); // paramName 꼬리 없이 — 화면 토스트로 나간다
        Assert.Empty(await _h.Svc<ProjectService, IEnumerable<ProjectDto>>(s => s.GetAllAsync()));
    }

    [Fact]
    public async Task 이름의_앞뒤_공백은_걷어_낸다()
    {
        var p = await _h.Svc<ProjectService, ProjectDto>(s => s.CreateAsync(Create("  독서 기록 앱  ")));
        Assert.Equal("독서 기록 앱", p.Name);
        var renamed = await _h.Svc<ProjectService, ProjectDto?>(s => s.UpdateAsync(p.Id, Update(p, " 새 이름 ")));
        Assert.Equal("새 이름", renamed!.Name);
    }

    [Fact]
    public async Task 빈_이름으로_수정하면_아무것도_바뀌지_않는다()
    {
        var id = await _h.CreateProjectAsync("원래 이름");
        // 미완 작업이 있는 채 완료 전환 + 빈 이름 → 작업 정리보다 이름 검사가 먼저라 작업도 그대로여야 한다
        await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            db.WbsItems.Add(new WbsItem { ProjectId = id, Name = "남은 일", Status = WbsStatus.InProgress, Assignee = "", Notes = "" });
            return await db.SaveChangesAsync();
        });
        var p = (await _h.Svc<ProjectService, ProjectDto?>(s => s.GetByIdAsync(id)))!;
        var dto = Update(p, "", ProjectStatus.Done) with { OpenWork = OpenWorkAction.Complete };

        await Assert.ThrowsAsync<ArgumentException>(() => _h.Svc<ProjectService, ProjectDto?>(s => s.UpdateAsync(id, dto)));

        var after = (await _h.Svc<ProjectService, ProjectDto?>(s => s.GetByIdAsync(id)))!;
        Assert.Equal("원래 이름", after.Name);
        Assert.Equal(ProjectStatus.InProgress, after.Status);
        Assert.Equal(1, (await _h.Svc<ProjectService, OpenWorkSummaryDto>(s => s.GetOpenWorkAsync(id))).Count);
    }
}
