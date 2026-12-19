import { describe, expect, it } from 'vitest';
import { boxAround, boxesOverlap, Labeler, nodeLabelBox, nodeLabelText, placeGroupChips, textWidth, type ChipRequest } from './labels';

describe('placeGroupChips', () => {
  const req = (id: string, x0: number, y0: number, x1: number, y1: number): ChipRequest => ({ id, w: 40, h: 10, gap: 4, area: { x0, y0, x1, y1 } });

  it('비어 있으면 무리 위 가운데', () => {
    const at = placeGroupChips([req('a', 0, 0, 100, 50)], []).get('a')!;
    expect(at).toEqual({ x: 50, y: -9 });
  });

  it('위가 장애물(작업 이름표)에 막히면 아래로', () => {
    const blocker = boxAround(50, -9, 60, 12);
    const at = placeGroupChips([req('a', 0, 0, 100, 50)], [blocker]).get('a')!;
    expect(at.y).toBeGreaterThan(50);
    expect(boxesOverlap(boxAround(at.x, at.y, 40, 10), blocker)).toBe(false);
  });

  it('먼저 놓인 무리 이름표를 피한다 — 맞붙은 두 무리가 같은 자리를 다투면 둘째는 다른 곳', () => {
    const placed = placeGroupChips([req('a', 0, 0, 100, 50), req('b', 0, 0, 100, 50)], []);
    const a = placed.get('a')!, b = placed.get('b')!;
    expect(boxesOverlap(boxAround(a.x, a.y, 40, 10), boxAround(b.x, b.y, 40, 10))).toBe(false);
  });

  it('사방이 막혀도 자리는 준다 — 겹침이 가장 작은 곳', () => {
    const wall = [boxAround(50, -9, 200, 30), boxAround(50, 59, 200, 30), boxAround(-24, 25, 30, 200), boxAround(124, 25, 30, 200)];
    const at = placeGroupChips([req('a', 0, 0, 100, 50)], wall).get('a');
    expect(at).toBeDefined();
  });
});

describe('nodeLabelBox', () => {
  it('배지 위에, 화면 px 크기를 upp 로 환산', () => {
    const b1 = nodeLabelBox(0, 0, 10, 1, 'API', 1), b2 = nodeLabelBox(0, 0, 10, 1, 'API', 0.5);
    expect(b1.y1).toBeLessThan(0);                       // 배지 중심보다 위
    expect(b2.x1 - b2.x0).toBeCloseTo((b1.x1 - b1.x0) / 2); // 확대(upp↓)하면 배치 단위로는 작아진다
  });
  it('긴 이름은 Badge 와 같은 규칙으로 줄인다', () => {
    expect(nodeLabelText('가'.repeat(30))).toHaveLength(28);
    expect(nodeLabelText('짧은 이름')).toBe('짧은 이름');
  });
});

describe('textWidth', () => {
  it('한글은 라틴보다 넓다', () => {
    expect(textWidth('가나', 10)).toBeGreaterThan(textWidth('ab', 10));
    expect(textWidth('', 10)).toBe(0);
  });
});

describe('Labeler', () => {
  it('겹치면 거절, force 면 허용', () => {
    const L = new Labeler();
    expect(L.place(0, 10, 50, 10)).toBe(true);
    expect(L.place(10, 12, 50, 10)).toBe(false);
    expect(L.place(10, 12, 50, 10, true)).toBe(true);
  });
  it('떨어져 있으면 둘 다 놓인다', () => {
    const L = new Labeler();
    expect(L.place(0, 10, 20, 10)).toBe(true);
    expect(L.place(100, 10, 20, 10)).toBe(true);
  });
  it('placeBeside: 오른쪽이 막히면 왼쪽, 둘 다 막히면 null', () => {
    const L = new Labeler();
    L.place(10, 10, 40, 10);
    expect(L.placeBeside(10, 0, 10, 20, 10)).toBe(-20);
    expect(L.placeBeside(10, 0, 10, 20, 10)).toBeNull();
  });
});
