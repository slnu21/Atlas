// 'YYYY-MM-DD…' 의 요일 약칭(로케일). UTC 기준으로 읽어 시간대에 따라 하루 밀리지 않게.
export function weekdayShort(ymd: string, lang: string): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat(lang.startsWith('ko') ? 'ko-KR' : 'en-US', { weekday: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}
