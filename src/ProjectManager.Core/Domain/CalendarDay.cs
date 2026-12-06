namespace ProjectManager.Core.Domain;

// 근무 달력 사용자 항목(5-3) — 날짜당 1행(유니크). 내장 공휴일은 계산이라 저장하지 않고,
// 내장 공휴일을 '근무일로' 바꾸면 Kind=Workday 행이 생긴다.
public class CalendarDay
{
    public int Id { get; set; }
    public DateTime Date { get; set; }
    public string Name { get; set; } = string.Empty;
    public CalendarDayKind Kind { get; set; } = CalendarDayKind.Holiday;
    public CalendarDaySource Source { get; set; } = CalendarDaySource.Manual;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
