using Microsoft.EntityFrameworkCore;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Application.Services;

// 프로젝트 회고 — 선택한 완료 프로젝트들을 비교 분석(순수 조회).
public class RetrospectiveService(AppDbContext db, WorkCalendarService calendarSvc)
{
    public async Task<RetrospectiveDto> GetComparisonAsync(IReadOnlyList<int> projectIds)
    {
        var result = new List<ProjectRetrospectiveDto>();
        if (projectIds is null || projectIds.Count == 0) return new RetrospectiveDto(result);

        var ids = projectIds.Distinct().ToList();
        var cal = await calendarSvc.GetAsync();

        var projects = (await db.Projects.Where(p => ids.Contains(p.Id)).ToListAsync())
            .ToDictionary(p => p.Id);

        foreach (var pid in ids)
        {
            if (!projects.TryGetValue(pid, out var p)) continue;

            // 그룹(그루핑 노드)은 모든 집계/번업에서 제외.
            var leafWbs = await db.WbsItems
                .OnlyTasks()
                .Where(w => w.ProjectId == pid && !w.IsMilestone)
                .ToListAsync();
            var issues = await db.Issues.Where(i => i.ProjectId == pid).ToListAsync();

            var plannedStart = p.StartDate;
            var plannedEnd = p.EndDate;
            var actual = p.CompletedDate;

            // 프로젝트 일정 지연 — 계획종료 대비 실제완료.
            double? delayDays = null, delayRatio = null;
            if (plannedEnd is DateTime pe && actual is DateTime ac)
            {
                delayDays = (ac.Date - pe.Date).TotalDays;
                if (plannedStart is DateTime ps && (pe.Date - ps.Date).TotalDays > 0)
                    delayRatio = Math.Round(delayDays.Value / (pe.Date - ps.Date).TotalDays, 3);
            }

            // WBS 완료/지연 — 계획 종료일(EndDate)보다 늦게 완료된 비율.
            var wbsTotal = leafWbs.Count(w => w.Status != WbsStatus.Suspended); // 중단(종료)은 회고 총계에서 제외
            var wbsDone = leafWbs.Count(w => w.Status == WbsStatus.Done);
            var late = leafWbs.Count(w => w.CompletedDate is DateTime cd && w.EndDate is DateTime ed && cd.Date > ed.Date);
            // 분모 = 지연 여부를 판정할 수 있는 완료 작업(실적 완료일·계획 종료일 둘 다 있음). 예전엔 완료 전체를 분모로 써서
            // 계획일 없는 완료 작업만큼 지연률이 낮게 나왔다(#6-3).
            var lateSample = leafWbs.Count(w => w.Status == WbsStatus.Done && w.CompletedDate is DateTime && w.EndDate is DateTime);
            var lateRatio = lateSample > 0 ? Math.Round((double)late / lateSample, 3) : 0.0;

            // 착수 실적 — 계획시작 대비 실제착수 편차·정시 착수율, 사이클타임(실제착수→실제완료).
            var started = leafWbs.Where(w => w.ActualStartDate is DateTime).ToList();
            double? avgStartVar = null, onTimeStart = null, avgCycle = null;
            var startVarSample = started.Where(w => w.StartDate is DateTime).ToList();
            if (startVarSample.Count > 0)
            {
                avgStartVar = Math.Round(startVarSample.Average(w => (w.ActualStartDate!.Value.Date - w.StartDate!.Value.Date).TotalDays), 1);
                onTimeStart = Math.Round((double)startVarSample.Count(w => w.ActualStartDate!.Value.Date <= w.StartDate!.Value.Date) / startVarSample.Count, 3);
            }
            var cycleSample = started.Where(w => w.CompletedDate is DateTime).ToList();
            if (cycleSample.Count > 0)
                avgCycle = Math.Round(cycleSample.Average(w => (w.CompletedDate!.Value.Date - w.ActualStartDate!.Value.Date).TotalDays), 1);

            // 이슈 발생.
            var issuesTotal = issues.Count;
            var high = issues.Count(i => i.Priority == IssuePriority.High);
            var med = issues.Count(i => i.Priority == IssuePriority.Medium);
            var low = issues.Count(i => i.Priority == IssuePriority.Low);

            double? issueDensity = null;
            if (plannedStart is DateTime ps2 && plannedEnd is DateTime pe2)
            {
                var weeks = (pe2.Date - ps2.Date).TotalDays / 7.0;
                if (weeks > 0) issueDensity = Math.Round(issuesTotal / weeks, 2);
            }

            var resolved = issues.Where(i => i.ResolvedDate is DateTime).ToList();
            double? avgResolution = resolved.Count > 0
                ? Math.Round(resolved.Average(i => (i.ResolvedDate!.Value.Date - (i.OccurredOn ?? i.CreatedAt).Date).TotalDays), 1)
                : null;

            var parentIds = (await db.WbsItems.Where(w => w.ProjectId == pid && w.ParentId != null)
                .Select(w => w.ParentId!.Value).Distinct().ToListAsync()).ToHashSet();
            var burnUp = BuildBurnUp(leafWbs, plannedStart, plannedEnd, actual, w => WbsWeight.Of(w, parentIds.Contains(w.Id), cal));

            result.Add(new ProjectRetrospectiveDto(
                p.Id, p.Name, p.Status,
                plannedStart, plannedEnd, actual,
                delayDays, delayRatio,
                wbsTotal, wbsDone, late, lateRatio,
                avgStartVar, onTimeStart, avgCycle, started.Count,
                issuesTotal, high, med, low,
                issueDensity, avgResolution, resolved.Count,
                burnUp));
        }

        return new RetrospectiveDto(result);
    }

    // 번업 S곡선 — x=계획기간 경과%(0~100), y=누적 완료%. 프로젝트별로 페이스(앞당김/뒤로 밀림)를 비교.
    // y 는 가중치(WbsWeight) 누적 — 큰 작업이 끝날 때 곡선이 그만큼 오른다(#6-2).
    private static IReadOnlyList<SCurvePointDto> BuildBurnUp(
        List<WbsItem> leaf, DateTime? start, DateTime? end, DateTime? actual, Func<WbsItem, double> weight)
    {
        // 분모에서 중단(종료·비완료)을 뺀다 — 위 wbsTotal 과 같은 모수여야 한다.
        // 안 빼면 중단 항목이 있는 프로젝트의 번업 곡선이 영원히 100% 에 못 닿는다(완료될 수 없는 걸 분모에 넣으므로).
        var counted = leaf.Where(w => w.Status != WbsStatus.Suspended).ToList();
        var total = counted.Sum(weight);
        var completed = counted
            .Where(w => w.CompletedDate is DateTime)
            .OrderBy(w => w.CompletedDate!.Value)
            .ToList();
        if (total == 0 || completed.Count == 0) return Array.Empty<SCurvePointDto>();

        // 타임라인 앵커: 시작=계획시작 ?? 첫 완료, 종료=실제완료 ?? 계획종료 ?? 마지막 완료.
        var startAnchor = (start ?? completed[0].CompletedDate!.Value).Date;
        var endAnchor = (actual ?? end ?? completed[^1].CompletedDate!.Value).Date;
        var span = (endAnchor - startAnchor).TotalDays;

        var points = new List<SCurvePointDto> { new(0, 0) };
        var cum = 0.0;
        foreach (var w in completed)
        {
            cum += weight(w);
            var elapsed = span > 0
                ? Math.Clamp((w.CompletedDate!.Value.Date - startAnchor).TotalDays / span * 100.0, 0, 100)
                : 100.0;
            points.Add(new SCurvePointDto(Math.Round(elapsed, 1), Math.Round(cum / total * 100.0, 1)));
        }
        return points;
    }
}
