using ProjectManager.Core.Domain;

namespace ProjectManager.Tests.Domain;

/// <summary>상시형 프로젝트 지표(#6-5) — 주별 처리·열린 일·멈춤 계산.</summary>
public sealed class ProjectThroughputTests
{
    private static readonly DateTime Today = new(2026, 12, 9); // 수요일 → 이번 주 = 12/7(월)~
    private static DateTime D(int m, int d) => new(2026, m, d);
    private static WorkUnit Done(DateTime opened, DateTime done, bool issue = false) => new(opened, done, false, issue);
    private static WorkUnit Open(DateTime opened, bool issue = false) => new(opened, null, true, issue);

    [Fact]
    public void 주는_월요일_시작()
    {
        Assert.Equal(D(12, 7), ProjectThroughput.WeekStart(D(12, 9)));
        Assert.Equal(D(12, 7), ProjectThroughput.WeekStart(D(12, 7)));
        Assert.Equal(D(11, 30), ProjectThroughput.WeekStart(D(12, 6))); // 일요일은 앞 주
    }

    [Fact]
    public void 이번_주_처리는_작업과_이슈로_나눠_세고_8주_밖은_버린다()
    {
        var r = ProjectThroughput.Compute(1, "p", [
            Done(D(11, 1), D(12, 8)),              // 이번 주 작업
            Done(D(11, 1), D(12, 9), issue: true), // 이번 주 이슈
            Done(D(11, 1), D(12, 1)),              // 지난주
            Done(D(9, 1), D(10, 1)),               // 8주(10/19~) 밖
        ], Today);
        Assert.Equal(8, r.Weekly.Count);
        Assert.Equal(2, r.ThisWeek);
        Assert.Equal(1, r.ThisWeekTasks);
        Assert.Equal(1, r.ThisWeekIssues);
        Assert.Equal(1, r.Weekly[6]);
        Assert.Equal(3, r.Weekly.Sum());
        Assert.Equal(Math.Round(1 / 7.0, 1), r.WeeklyAverage); // 이번 주 뺀 7주 평균
        Assert.Equal(D(12, 9), r.LastDone);
    }

    [Fact]
    public void 열린_일_증감과_오래_열린_일()
    {
        var r = ProjectThroughput.Compute(1, "p", [
            Open(D(12, 8)),              // 이번 주에 생김 → +1
            Done(D(11, 20), D(12, 8)),   // 주 시작엔 열려 있었고 이번 주에 끝남 → −1
            Open(D(11, 1), issue: true), // 계속 열림, 38일 → 오래 열린 일
            new(D(10, 1), null, false, false), // 닫혔는데 완료일 없음(중단) — 어디에도 안 잡힘
        ], Today);
        Assert.Equal(2, r.Open);
        Assert.Equal(0, r.OpenDelta); // 지금 2 − 주 시작 2
        Assert.Equal(1, r.AgedOpen);
    }

    [Fact]
    public void 멈춤은_열린_일이_있는데_4주_연속_처리_0()
    {
        Assert.True(ProjectThroughput.Compute(1, "p", [Open(D(10, 1)), Done(D(10, 1), D(11, 6))], Today).Stalled);
        Assert.False(ProjectThroughput.Compute(1, "p", [Open(D(10, 1)), Done(D(10, 1), D(11, 17))], Today).Stalled); // 11/16 주 = 최근 4주(11/16~12/7) 안
        Assert.False(ProjectThroughput.Compute(1, "p", [Done(D(10, 1), D(10, 20))], Today).Stalled);                 // 열린 일 없음
        Assert.Null(ProjectThroughput.Compute(1, "p", [], Today).LastDone);
    }

    [Fact]
    public void 작업과_이슈를_처리_단위로_바꾼다()
    {
        var created = new DateTime(2026, 11, 1, 3, 0, 0, DateTimeKind.Utc);
        WbsItem W(WbsStatus s, WbsKind k = WbsKind.Task, DateTime? completed = null) =>
            new() { Name = "w", Status = s, Kind = k, CreatedAt = created, CompletedDate = completed };
        Issue I(IssueStatus s, DateTime? resolved = null) => new() { Title = "i", Status = s, CreatedAt = created, ResolvedDate = resolved };
        var units = ProjectThroughput.Units(
            [W(WbsStatus.Done, completed: D(12, 8)), W(WbsStatus.Done), W(WbsStatus.InProgress), W(WbsStatus.Suspended),
             W(WbsStatus.Waiting, WbsKind.Group)],
            [I(IssueStatus.Resolved, D(12, 9)), I(IssueStatus.Open), I(IssueStatus.Closed)]).ToList();
        Assert.Equal(7, units.Count); // 그룹 제외
        Assert.Equal(2, units.Count(u => u.Done.HasValue));
        Assert.Equal(2, units.Count(u => u.IsOpen)); // 진행 작업 + 열린 이슈
        Assert.Equal(2, units.Count(u => u.IsIssue && !u.IsOpen));
    }
}
