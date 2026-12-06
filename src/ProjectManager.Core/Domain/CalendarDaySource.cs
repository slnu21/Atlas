namespace ProjectManager.Core.Domain;

// 사용자 항목 출처 — Manual(직접 추가) / Ics(.ics 가져오기). 내장 공휴일은 DB 에 없다(KoreanHolidays 계산).
public enum CalendarDaySource { Manual, Ics }
