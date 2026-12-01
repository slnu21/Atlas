import { describe, expect, it } from 'vitest';
import type { WbsDependencyType } from '../../types';
import { ARROW_LENGTH, arrowHead, finishToStart, lastRunLength, linkRoute, orthoPath, type Box } from './ganttLinks';

const ROW = 32;
/** 행 i 의 막대(높이 16, 행 가운데). */
const bar = (row: number, x: number, w: number): Box => ({ x, y: row * ROW + 8, w, h: 16 });

describe('FS 네 갈래', () => {
  it('같은 줄 앞으로 → 직선', () => {
    expect(finishToStart(bar(0, 0, 50), bar(0, 80, 20), ROW).shape).toBe('straight');
  });
  it('충분히 앞으로 → 곡선, 끝 접선 수평', () => {
    const r = finishToStart(bar(0, 0, 50), bar(1, 100, 20), ROW);
    expect(r.shape).toBe('curve');
    expect(r.dir).toEqual([1, 0]);
  });
  it('간격이 좁으면 사선 — 화살촉은 선 방향', () => {
    const r = finishToStart(bar(0, 0, 50), bar(1, 60, 20), ROW);
    expect(r.shape).toBe('diagonal');
    expect(r.dir[0]).toBeGreaterThan(0);
    expect(r.dir[1]).toBeGreaterThan(0);
    expect(Math.hypot(r.dir[0], r.dir[1])).toBeCloseTo(1);
  });
  it('후행이 선행 끝보다 왼쪽(같은 날·겹침) → 우회, 끝은 오른쪽을 향함', () => {
    const r = finishToStart(bar(0, 0, 50), bar(1, 40, 30), ROW);
    expect(r.shape).toBe('detour');
    expect(r.dir).toEqual([1, 0]);
    expect(r.end[0]).toBeLessThan(40);
  });
  it('끝점은 막대에서 2px 떨어진다', () => {
    const r = finishToStart(bar(0, 0, 50), bar(1, 100, 20), ROW);
    expect(r.end).toEqual([98, ROW + 16]);
  });
});

describe('불변식 — 마지막 직선 구간은 화살촉보다 길다 (예전 "목 꺾임" 회귀 방지)', () => {
  const types: WbsDependencyType[] = ['FinishToStart', 'StartToStart', 'FinishToFinish', 'StartToFinish'];
  // 하루 간격이 몇 px 에 불과한 긴 프로젝트 상황을 포함해, 간격을 촘촘히 훑는다.
  const gaps = [-80, -20, -5, 0, 1, 3, 5, 8, 9, 12, 15, 21, 22, 30, 60, 200];
  // Atlas 간트는 작업마다 행이 하나라 선행·후행은 늘 다른 행이다(같은 행 연결은 Cairn 흐름도에만 있다).
  for (const type of types) {
    for (const rows of [1, 3, -2]) {
      for (const g of gaps) {
        it(`${type} 행차 ${rows} 간격 ${g}px`, () => {
          const from = bar(0, 100, 40);
          const to = bar(rows, 140 + g, 30);
          const r = linkRoute(from, to, type, ROW);
          if (r.shape === 'diagonal') return; // 사선은 꺾임이 없어 길이 = 선 전체
          expect(lastRunLength(r.d)).toBeGreaterThan(ARROW_LENGTH);
        });
      }
    }
  }
});

describe('유형별로 붙는 쪽이 다르다', () => {
  const from = bar(0, 100, 60);
  const to = bar(2, 120, 60);
  it('SS: 두 막대의 시작(왼쪽)끼리, 화살촉은 오른쪽을 향해 후행 시작에', () => {
    const r = linkRoute(from, to, 'StartToStart', ROW);
    expect(r.end[0]).toBe(118);
    expect(r.dir).toEqual([1, 0]);
    expect(r.d.startsWith('M98,')).toBe(true);
  });
  it('FF: 두 막대의 끝(오른쪽)끼리, 화살촉은 왼쪽을 향해 후행 종료에', () => {
    const r = linkRoute(from, to, 'FinishToFinish', ROW);
    expect(r.end[0]).toBe(182);
    expect(r.dir).toEqual([-1, 0]);
  });
  it('SF: 선행 시작 → 후행 종료', () => {
    const r = linkRoute(from, to, 'StartToFinish', ROW);
    expect(r.d.startsWith('M98,')).toBe(true);
    expect(r.end[0]).toBe(182);
    expect(r.dir).toEqual([-1, 0]);
  });
  it('같은 줄 SS 는 막대 아래 틈으로 돈다', () => {
    const r = linkRoute(bar(0, 100, 40), bar(0, 120, 40), 'StartToStart', ROW);
    expect(r.d).toContain(',32'); // 행 0 막대 아래(8+16=24) ~ 다음 행 사이 틈의 가운데
  });
});

describe('arrowHead', () => {
  it('오른쪽 진행: 끝점이 꼭짓점, 밑변은 왼쪽', () => {
    expect(arrowHead({ end: [100, 50], dir: [1, 0] })).toEqual([[100, 50], [93, 53.5], [93, 46.5]]);
  });
  it('왼쪽 진행: 밑변이 오른쪽', () => {
    const [tip, a, b] = arrowHead({ end: [100, 50], dir: [-1, 0] });
    expect(tip).toEqual([100, 50]);
    expect(a[0]).toBe(107);
    expect(b[0]).toBe(107);
  });
});

describe('orthoPath', () => {
  it('한 직선 위의 가운데 점·중복 점은 걸러 낸다', () => {
    expect(orthoPath([[0, 0], [10, 0], [10, 0], [20, 0]])).toBe('M0,0 L20,0');
  });
  it('모서리는 둥글게', () => {
    expect(orthoPath([[0, 0], [20, 0], [20, 20]])).toBe('M0,0 L14,0 Q20,0 20,6 L20,20');
  });
});
