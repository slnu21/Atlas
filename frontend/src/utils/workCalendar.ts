// 근무 달력(5-3) — 프론트 영업일 계산이 쓰는 쉬는 평일 집합. 서버(/api/calendar/holidays)가 준 날짜를
// 앱 시작·설정 변경 때 채운다(store/useWorkCalendarStore). 순수 함수들이 인자 없이 쓰도록 모듈 상태로 둔다 —
// 브라우저 탭 하나 = 사용자 하나라 충돌이 없고, 테스트는 setHolidays([]) 로 되돌린다.
let holidays: ReadonlyMap<string, string> = new Map();

export function setHolidays(list: { date: string; name: string }[]): void {
  holidays = new Map(list.map((h) => [h.date.slice(0, 10), h.name]));
}

export const holidayName = (ymd: string): string | undefined => holidays.get(ymd.slice(0, 10));
export const isHoliday = (ymd: string): boolean => holidays.has(ymd.slice(0, 10));

// [start, end] 안의 쉬는 평일 수 — 'YYYY-MM-DD' 문자열 비교(사전순 = 날짜순).
export function holidaysBetween(start: string, end: string): number {
  if (holidays.size === 0) return 0;
  const s = start.slice(0, 10);
  const e = end.slice(0, 10);
  let n = 0;
  for (const d of holidays.keys()) if (d >= s && d <= e) n++;
  return n;
}

export const allHolidays = (): ReadonlyMap<string, string> => holidays;
