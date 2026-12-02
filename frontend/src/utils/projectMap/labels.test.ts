import { describe, expect, it } from 'vitest';
import { Labeler, textWidth } from './labels';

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
