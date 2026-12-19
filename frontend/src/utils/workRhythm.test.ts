import { describe, expect, it } from 'vitest';
import { dateDay } from './projectMap/model';
import { actorsOf, byActor, isNight, peopleRows, rhythmFacts, rhythmRange, toPoints, weekdayOf, type RhythmPoint } from './workRhythm';

const D = (s: string) => dateDay(s)!;
// 2026-12-14 = 월요일
const MON = D('2026-12-14');
const pt = (dayOff: number, hour: number, actor = '서준', kind: RhythmPoint['kind'] = 'task'): RhythmPoint =>
  ({ day: MON + dayOff, hour, weekday: weekdayOf(MON + dayOff), kind, actor });

describe('weekdayOf · isNight', () => {
  it('월=0, 일=6', () => {
    expect(weekdayOf(MON)).toBe(0);
    expect(weekdayOf(MON + 6)).toBe(6);
  });
  it('22시~06시가 야간(경계: 22 포함, 6 제외)', () => {
    expect(isNight(22)).toBe(true);
    expect(isNight(5.99)).toBe(true);
    expect(isNight(6)).toBe(false);
    expect(isNight(21.9)).toBe(false);
  });
});

describe('toPoints', () => {
  it('UTC 칸 → 로컬 날짜·시각(같은 순간이면 날짜+시각이 원래 순간을 가리킨다)', () => {
    const [p] = toPoints([{ slotUtc: '2026-12-14T09:10:00Z', actor: '서준', kind: 'issue', count: 3 }]);
    const ms = Date.parse('2026-12-14T09:10:00Z');
    const local = new Date(ms);
    expect(p.hour).toBeCloseTo(local.getHours() + local.getMinutes() / 60, 5);
    expect(p.kind).toBe('issue');
    expect(p.weekday).toBe(weekdayOf(p.day));
  });
  it('잘못된 시각은 버린다', () => {
    expect(toPoints([{ slotUtc: 'nope', actor: '', kind: 'task', count: 1 }])).toEqual([]);
  });
});

describe('rhythmFacts', () => {
  const pts = [pt(0, 10), pt(0, 23), pt(1, 9), pt(5, 11), pt(7, 10), pt(7, 2)];
  // 범위: 월(0) ~ 다음 주 월(7)
  const f = rhythmFacts(pts, MON, MON + 7);
  it('야간·주말 비율', () => {
    expect(f.total).toBe(6);
    expect(f.nightShare).toBeCloseTo(2 / 6);
    expect(f.weekendShare).toBeCloseTo(1 / 6);
  });
  it('가장 바쁜 요일 = 월', () => {
    expect(f.busiestWeekday).toBe(0);
  });
  it('가장 긴 공백 = 활동 없는 평일 연속(수·목·금 = 3), 주말은 건너뛴다', () => {
    expect(f.longestGap).toBe(3);
  });
  it('범위 밖 점은 세지 않는다', () => {
    expect(rhythmFacts(pts, MON + 1, MON + 6).total).toBe(2);
  });
  it('점이 없으면 0·null, 공백 = 범위 안 평일 수', () => {
    const e = rhythmFacts([], MON, MON + 6);
    expect(e).toEqual({ total: 0, nightShare: 0, weekendShare: 0, busiestWeekday: null, longestGap: 5 });
  });
});

describe('사람별', () => {
  const pts = [pt(0, 10, '하린'), pt(0, 23, '도윤'), pt(1, 23, '도윤'), pt(5, 11, '도윤'), pt(1, 9, '하린')];
  it('actorsOf 정렬, byActor 필터(null = 전체)', () => {
    expect(actorsOf(pts)).toEqual(['도윤', '하린']);
    expect(byActor(pts, '하린')).toHaveLength(2);
    expect(byActor(pts, null)).toHaveLength(5);
  });
  it('peopleRows — 많은 순, 사람별 야간·주말', () => {
    const rows = peopleRows(pts, MON, MON + 6);
    expect(rows.map((r) => r.actor)).toEqual(['도윤', '하린']);
    expect(rows[0].nightShare).toBeCloseTo(2 / 3);
    expect(rows[0].weekendShare).toBeCloseTo(1 / 3);
    expect(rows[1].nightShare).toBe(0);
  });
});

describe('rhythmRange', () => {
  it('프로젝트 기간과 활동을 둘 다 담는다', () => {
    expect(rhythmRange([pt(10, 9)], MON, MON + 5)).toEqual({ from: MON, to: MON + 10 });
    expect(rhythmRange([pt(-3, 9)], MON, MON + 5)).toEqual({ from: MON - 3, to: MON + 5 });
  });
  it('기간이 없으면 활동만, 둘 다 없으면 null', () => {
    expect(rhythmRange([pt(1, 9), pt(4, 9)], null, null)).toEqual({ from: MON + 1, to: MON + 4 });
    expect(rhythmRange([], null, null)).toBeNull();
  });
});
