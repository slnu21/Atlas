// 'YYYY-MM-DD…' 의 요일 약칭(로케일). UTC 기준으로 읽어 시간대에 따라 하루 밀리지 않게.
export function weekdayShort(ymd: string, lang: string): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat(lang.startsWith('ko') ? 'ko-KR' : 'en-US', { weekday: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

// 주간 업무일지 블록의 이름표 — 서버의 dayLabel 은 한국어 고정(CLI/MCP 용)이라 화면은 날짜로 요일을 직접 붙인다.
// 5일치를 합친 '주간 최종' 블록이면 그 문구.
export function weeklyDayLabel(day: { date: string; isWeekFinal?: boolean }, lang: string, weekFinalLabel: string): string {
  return day.isWeekFinal ? weekFinalLabel : weekdayShort(day.date, lang);
}
