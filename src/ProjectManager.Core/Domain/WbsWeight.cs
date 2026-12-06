namespace ProjectManager.Core.Domain;

// 완료율 가중치(GitHub #6-2) — 작업 1건을 1로 세면 「폴더 정리」와 「S/W 개발 58일」이 같은 무게가 되어
// 작은 일이 많을수록 진척률이 부풀었다. 단위는 '인일(person-day)':
//   1) 공수(EstimateHours)가 있으면 공수 ÷ 8
//   2) 없으면 계획 기간의 영업일 수(월~금에서 근무 달력 공휴일 뺌, 시작·종료 포함, 최소 1)
//   3) 날짜도 없으면 1
// 진행 중 작업의 부분 점수는 없다(완료만 분자에 — 사용자 결정 C). 프론트 utils/wbsWeight.ts 와 같은 정의.
// 집계 대상(그룹 제외·마일스톤 제외·중단 제외)은 호출부가 지금처럼 걸러서 넘긴다.
public static class WbsWeight
{
    public const double HoursPerDay = 8.0;

    // hasChildren: 자식이 있는 Task(상위 작업)는 기간이 자식들의 기간과 겹쳐 이중으로 세이므로
    // 기간 가중을 쓰지 않는다 — 공수가 있으면 공수, 없으면 1.
    // cal: 근무 달력(공휴일). null 이면 토·일만(도입 전 동작).
    public static double Of(double? estimateHours, DateTime? start, DateTime? end, bool hasChildren = false, WorkCalendar? cal = null)
    {
        if (estimateHours is > 0) return estimateHours.Value / HoursPerDay;
        if (hasChildren) return 1;
        if (start is DateTime s && end is DateTime e && e.Date >= s.Date)
            return Math.Max(1, BusinessDaysInclusive(s.Date, e.Date, cal));
        return 1;
    }

    public static double Of(WbsItem w, bool hasChildren = false, WorkCalendar? cal = null) =>
        Of(w.EstimateHours, w.StartDate, w.EndDate, hasChildren, cal);

    // 영업일 수(양끝 포함) — 토·일과 달력 공휴일 제외.
    public static int BusinessDaysInclusive(DateTime start, DateTime end, WorkCalendar? cal = null) =>
        (cal ?? WorkCalendar.WeekendsOnly).WorkingDaysInclusive(start, end);

    // 가중 완료율(0~100, 소수 1자리). 분모 0 이면 0.
    public static double Percent(double doneWeight, double totalWeight) =>
        totalWeight > 0 ? Math.Round(doneWeight * 100.0 / totalWeight, 1) : 0;
}
