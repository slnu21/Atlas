import { describe, expect, it } from 'vitest';
import { weekdayShort, weeklyDayLabel } from './calendarFormat';

describe('weekdayShort', () => {
  it('UI 언어로 요일 약칭을 붙인다 (2026-12-14 = 월요일)', () => {
    expect(weekdayShort('2026-12-14', 'ko')).toBe('월');
    expect(weekdayShort('2026-12-14', 'en')).toBe('Mon');
    expect(weekdayShort('2026-12-18T00:00:00', 'en-US')).toBe('Fri');
  });
});

describe('weeklyDayLabel', () => {
  it('보통 블록은 날짜의 요일, 서버의 한국어 dayLabel 은 쓰지 않는다', () => {
    expect(weeklyDayLabel({ date: '2026-12-16' }, 'en', 'Week summary')).toBe('Wed');
    expect(weeklyDayLabel({ date: '2026-12-16', isWeekFinal: false }, 'ko', '주간 최종')).toBe('수');
  });
  it('주간 최종 블록은 넘겨준 문구', () => {
    expect(weeklyDayLabel({ date: '2026-12-14', isWeekFinal: true }, 'en', 'Week summary')).toBe('Week summary');
  });
});
