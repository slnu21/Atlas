import { describe, expect, it } from 'vitest';
import { isOngoing, scheduledOnly, signed, sparkHeights } from './projectKind';

describe('프로젝트 유형', () => {
  it('상시형 판정 — 값이 없으면 일정형', () => {
    expect(isOngoing({ kind: 'Ongoing' })).toBe(true);
    expect(isOngoing({ kind: 'Scheduled' })).toBe(false);
    expect(isOngoing({})).toBe(false);
    expect(isOngoing(null)).toBe(false);
    expect(scheduledOnly([{ kind: 'Ongoing' as const, id: 1 }, { kind: 'Scheduled' as const, id: 2 }]).map((p) => p.id)).toEqual([2]);
  });
  it('막대 높이 — 최댓값 100, 바닥 4', () => {
    expect(sparkHeights([0, 5, 10])).toEqual([4, 50, 100]);
    expect(sparkHeights([0, 0])).toEqual([4, 4]);
    expect(sparkHeights([])).toEqual([]);
  });
  it('증감 표시', () => {
    expect(signed(3)).toBe('+3');
    expect(signed(-2)).toBe('−2');
    expect(signed(0)).toBe('±0');
  });
});
