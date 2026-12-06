import type { WbsItem } from '../types';
import { holidaysBetween } from './workCalendar';

// 완료율 가중치(GitHub #6-2) — 백엔드 Core/Domain/WbsWeight.cs 와 같은 정의. 단위는 인일(person-day):
//   1) 공수(estimateHours)가 있으면 공수 ÷ 8
//   2) 자식이 있는 작업(상위 작업)은 기간이 자식과 겹쳐 이중 계산되므로 1
//   3) 계획 기간의 영업일 수(월~금에서 근무 달력 공휴일 뺌, 양끝 포함, 최소 1)
//   4) 날짜도 없으면 1
export const HOURS_PER_DAY = 8;

function parseYmd(s: string): number {
  // 'YYYY-MM-DD…' 를 UTC 자정으로 — 시간대에 따라 하루 밀리지 않게.
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function businessDaysInclusive(start: string, end: string): number {
  const s = parseYmd(start);
  const e = parseYmd(end);
  if (e < s) return 0;
  const days = Math.round((e - s) / 86_400_000) + 1;
  const fullWeeks = Math.floor(days / 7);
  let count = fullWeeks * 5;
  const startDow = new Date(s).getUTCDay();
  for (let i = 0; i < days % 7; i++) {
    const dow = (startDow + fullWeeks * 7 + i) % 7;
    if (dow !== 0 && dow !== 6) count++;
  }
  // 근무 달력(5-3) — 서버가 준 쉬는 평일(주말 공휴일은 이미 빠져 있음).
  return count - holidaysBetween(start, end);
}

export function wbsWeightOf(item: Pick<WbsItem, 'estimateHours' | 'startDate' | 'endDate'>, hasChildren = false): number {
  if (item.estimateHours != null && item.estimateHours > 0) return item.estimateHours / HOURS_PER_DAY;
  if (hasChildren) return 1;
  if (item.startDate && item.endDate) return Math.max(1, businessDaysInclusive(item.startDate, item.endDate));
  return 1;
}
