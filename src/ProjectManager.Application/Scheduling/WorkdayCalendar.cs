using ProjectManager.Core.Domain;

namespace ProjectManager.Application.Scheduling;

// 영업일 계산 공용 헬퍼. WbsTemplateService(템플릿 적용), SchedulingService(리스케줄),
// CapacityService(수요 분배) 가 같은 정의를 공유. 근무 달력(공휴일, 5-3)은 cal 로 받는다 — null 이면 토·일만.
// 자원별 휴가(ResourceAvailability)는 여기서 다루지 않는다.
public static class WorkdayCalendar
{
    public static bool IsWeekend(DateTime d) => WorkCalendar.IsWeekend(d);

    // skipWeekends=true 면 쉬는 날(토·일·공휴일) 제외하고 days 영업일 전진(음수면 후진). 앵커가 쉬는 날이면 먼저 영업일로.
    public static DateTime Advance(DateTime from, int days, bool skipWeekends, WorkCalendar? cal = null) =>
        skipWeekends ? (cal ?? WorkCalendar.WeekendsOnly).Advance(from, days) : from.AddDays(days);

    // [startInclusive, endInclusive] 구간의 영업일 수. 역구간이면 0.
    public static int WorkingDaysInclusive(DateTime startInclusive, DateTime endInclusive, WorkCalendar? cal = null) =>
        (cal ?? WorkCalendar.WeekendsOnly).WorkingDaysInclusive(startInclusive, endInclusive);

    // [startInclusive, endInclusive] 안에서 주어진 주(weekStart..weekStart+6) 에 떨어지는 영업일 수.
    public static int WorkingDaysInWeek(DateTime startInclusive, DateTime endInclusive, DateTime weekStart, WorkCalendar? cal = null) =>
        (cal ?? WorkCalendar.WeekendsOnly).WorkingDaysInWeek(startInclusive, endInclusive, weekStart);
}
