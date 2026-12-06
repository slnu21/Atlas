using ProjectManager.Core.Domain;

namespace ProjectManager.Core.DTOs;

// 근무 달력 설정(5-3). Holidays = on|off|ask(업데이트 후 아직 안 정함 — 계산은 off 처럼). Country = KR|none.
public record WorkCalendarSettingsDto(string Holidays, string Country, int MinBuiltInYear, int MaxBuiltInYear);

public record UpdateWorkCalendarSettingsDto(string? Holidays = null, string? Country = null);

// 목록 한 줄. Source = BuiltIn|Manual|Ics. IsWorkday = 내장 공휴일을 근무일로 돌려놓음(계산에서 빠짐).
// Id = 사용자 항목 id(내장이면 null — 근무일로 바꾼 내장은 그 Workday 행 id).
public record WorkCalendarDayDto(int? Id, DateTime Date, string Name, string Source, bool IsWorkday);

public record WorkCalendarYearDto(int Year, bool BuiltInAvailable, IReadOnlyList<WorkCalendarDayDto> Days);

public record AddCalendarDayDto(DateTime Date, string Name);

public record ImportIcsDto(string Content);

public record ImportIcsResultDto(int Added, int Skipped, int Total);

// 실제로 쓰이는 쉬는 평일(공휴일 반영이 켜졌을 때만) — 프론트 영업일 계산·간트 음영용.
public record HolidayDateDto(DateTime Date, string Name);

// 공휴일 반영을 켜면 달라지는 것 — 첫 실행 안내 창.
public record WorkCalendarImpactDto(int WeightChangedTasks, int AffectedResources, string? ExampleTask, int? ExampleBefore, int? ExampleAfter);

public record SetWorkdayDto(DateTime Date, bool Workday);
