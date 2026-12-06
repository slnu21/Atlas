using ProjectManager.Core.DTOs;

namespace ProjectManager.Core.Domain;

// 상시형 지표 계산 — 순수 함수. 주는 월요일 시작.
public static class ProjectThroughput
{
    public const int DefaultWeeks = 8;
    public const int AgedDays = 30;
    public const int StallWeeks = 4;

    public static DateTime WeekStart(DateTime date)
    {
        var d = date.Date;
        return d.AddDays(-(((int)d.DayOfWeek + 6) % 7));
    }

    public static IEnumerable<WorkUnit> Units(IEnumerable<WbsItem> wbs, IEnumerable<Issue> issues) =>
        wbs.Where(WbsPredicates.IsTask)
            .Select(w => new WorkUnit(w.CreatedAt.ToLocalTime().Date,
                w.Status == WbsStatus.Done ? w.CompletedDate?.Date : null,
                WbsPredicates.IsOpen(w), false))
            .Concat(issues.Select(i =>
            {
                var closed = i.Status is IssueStatus.Resolved or IssueStatus.Closed;
                return new WorkUnit(i.CreatedAt.ToLocalTime().Date, closed ? i.ResolvedDate?.Date : null, !closed, true);
            }));

    public static ProjectThroughputDto Compute(int projectId, string name, IEnumerable<WorkUnit> units, DateTime today, int weeks = DefaultWeeks)
    {
        var list = units.ToList();
        var thisWeek = WeekStart(today);
        var first = thisWeek.AddDays(-7 * (weeks - 1));
        var weekly = new int[weeks];
        int tasks = 0, issues = 0;
        foreach (var u in list)
        {
            if (u.Done is not DateTime d || d < first || d >= thisWeek.AddDays(7)) continue;
            var idx = (int)((WeekStart(d) - first).TotalDays / 7);
            weekly[idx]++;
            if (idx == weeks - 1) { if (u.IsIssue) issues++; else tasks++; }
        }
        var open = list.Count(u => u.IsOpen);
        // 이번 주 시작 시점에 열려 있던 것: 그 전에 등록됐고, 아직 열려 있거나 이번 주 이후에 끝남.
        var openAtWeekStart = list.Count(u => u.Opened < thisWeek && (u.IsOpen || (u.Done is DateTime d && d >= thisWeek)));
        var aged = list.Count(u => u.IsOpen && (today.Date - u.Opened).TotalDays > AgedDays);
        var completed = weekly.Take(weeks - 1).ToArray();
        var avg = completed.Length == 0 ? 0 : Math.Round(completed.Average(), 1);
        var stalled = open > 0 && weekly.Skip(Math.Max(0, weeks - StallWeeks)).Sum() == 0;
        return new ProjectThroughputDto(projectId, name, weekly[weeks - 1], tasks, issues,
            weekly, avg, open, open - openAtWeekStart, aged, stalled,
            list.Where(u => u.Done.HasValue).Select(u => u.Done).Max());
    }
}
