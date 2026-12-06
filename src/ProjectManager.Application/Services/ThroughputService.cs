using Microsoft.EntityFrameworkCore;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Application.Services;

// 상시형 프로젝트(#6-5)의 주별 처리 건수·열린 일. 계산은 ProjectThroughput(순수), 여기선 조회만.
public class ThroughputService(AppDbContext db)
{
    // projectIds 가 null 이면 모든 상시형 프로젝트. 지정하면 유형과 무관하게 그 프로젝트들.
    public async Task<IReadOnlyList<ProjectThroughputDto>> GetAsync(IReadOnlyCollection<int>? projectIds = null, DateTime? today = null)
    {
        var q = db.Projects.AsNoTracking();
        q = projectIds is null ? q.Where(p => p.Kind == ProjectKind.Ongoing) : q.Where(p => projectIds.Contains(p.Id));
        var projects = await q.OrderBy(p => p.Name).Select(p => new { p.Id, p.Name }).ToListAsync();
        if (projects.Count == 0) return [];
        var ids = projects.Select(p => p.Id).ToList();
        // 버전 트리(VersionId != null)는 빼고 기본 트리만.
        var wbs = await db.WbsItems.AsNoTracking().Where(w => ids.Contains(w.ProjectId) && w.VersionId == null).ToListAsync();
        var issues = await db.Issues.AsNoTracking().Where(i => ids.Contains(i.ProjectId)).ToListAsync();
        var day = (today ?? DateTime.Today).Date;
        return projects.Select(p => ProjectThroughput.Compute(p.Id, p.Name,
                ProjectThroughput.Units(wbs.Where(w => w.ProjectId == p.Id), issues.Where(i => i.ProjectId == p.Id)), day))
            .ToList();
    }

    public async Task<ProjectThroughputDto?> GetForProjectAsync(int projectId) =>
        (await GetAsync([projectId])).FirstOrDefault();
}
