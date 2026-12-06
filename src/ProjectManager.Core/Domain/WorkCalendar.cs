namespace ProjectManager.Core.Domain;

// 근무 달력(5-3) — 토·일 + 공휴일(쉬는 평일) 집합. 불변 값 객체라 계산 함수에 넘겨 쓴다(전역 상태 없음 —
// 테스트가 병렬로 돌아도 서로 영향 없다). 공휴일 반영을 끄면 WeekendsOnly(도입 전 동작 그대로).
public sealed class WorkCalendar
{
    public static readonly WorkCalendar WeekendsOnly = new([]);

    private readonly HashSet<DateTime> _off;

    public WorkCalendar(IEnumerable<DateTime> holidays) =>
        _off = holidays.Select(d => d.Date).Where(d => !IsWeekend(d)).ToHashSet();

    // 평일에 걸린 공휴일(주말 공휴일은 이미 쉬는 날이라 넣지 않는다).
    public IReadOnlyCollection<DateTime> Holidays => _off;
    public bool HasHolidays => _off.Count > 0;

    public static bool IsWeekend(DateTime d) => d.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday;
    public bool IsHoliday(DateTime d) => _off.Contains(d.Date);
    public bool IsWorkday(DateTime d) => !IsWeekend(d) && !IsHoliday(d);

    // [start, end] 영업일 수(양끝 포함). 역구간이면 0.
    public int WorkingDaysInclusive(DateTime start, DateTime end)
    {
        var s = start.Date; var e = end.Date;
        if (e < s) return 0;
        var days = (int)(e - s).TotalDays + 1;
        var full = days / 7;
        var count = full * 5;
        for (var d = s.AddDays(full * 7); d <= e; d = d.AddDays(1))
            if (!IsWeekend(d)) count++;
        if (_off.Count > 0) count -= _off.Count(h => h >= s && h <= e);
        return count;
    }

    // 영업일 days 만큼 전진(음수면 후진). 앵커가 쉬는 날이면 먼저 다음 영업일로 정규화.
    public DateTime Advance(DateTime from, int days)
    {
        var d = from.Date;
        while (!IsWorkday(d)) d = d.AddDays(1);
        var step = days >= 0 ? 1 : -1;
        for (var remaining = Math.Abs(days); remaining > 0;)
        {
            d = d.AddDays(step);
            if (IsWorkday(d)) remaining--;
        }
        return d;
    }

    // [start, end] 중 weekStart 주(월~일)에 떨어지는 영업일 수.
    public int WorkingDaysInWeek(DateTime start, DateTime end, DateTime weekStart)
    {
        var ws = weekStart.Date; var we = ws.AddDays(6);
        return WorkingDaysInclusive(start.Date > ws ? start.Date : ws, end.Date < we ? end.Date : we);
    }
}
