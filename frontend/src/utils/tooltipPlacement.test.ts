import { describe, expect, it } from 'vitest';
import { placeTooltip, TIP_GAP, TIP_MARGIN } from './tooltipPlacement';

const view = { width: 1000, height: 700 };
const tip = { width: 224, height: 60 };
const anchor = (left: number, top: number) => ({ left, right: left + 13, top, bottom: top + 13 });

describe('placeTooltip', () => {
  it('기본 — 아이콘 아래, 왼쪽 맞춤', () => {
    expect(placeTooltip(anchor(100, 100), tip, view)).toEqual({ top: 113 + TIP_GAP, left: 100 });
  });

  it('오른쪽 끝 — 창 안으로 당긴다', () => {
    expect(placeTooltip(anchor(950, 100), tip, view).left).toBe(1000 - 224 - TIP_MARGIN);
  });

  it('왼쪽 끝 — 여백만큼은 띄운다', () => {
    expect(placeTooltip(anchor(2, 100), tip, view).left).toBe(TIP_MARGIN);
  });

  it('아래가 모자라면 위로 뒤집는다', () => {
    expect(placeTooltip(anchor(100, 660), tip, view).top).toBe(660 - TIP_GAP - 60);
  });

  it('위도 모자라면 아래에 둔다', () => {
    const tall = { width: 224, height: 690 };
    expect(placeTooltip(anchor(100, 100), tall, view).top).toBe(113 + TIP_GAP);
  });
});
