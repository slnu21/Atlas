namespace ProjectManager.Core.Domain;

// 공휴일 하루. Date 는 날짜만(시각 0시).
public sealed record PublicHoliday(DateTime Date, string Name);
