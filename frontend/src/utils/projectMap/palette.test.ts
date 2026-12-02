import { describe, expect, it } from 'vitest';
import { buildPalette, dist, legible, lum, mix, rgbOf, type Tokens } from './palette';

// index.css 프리셋 값 일부(기본 다크·라이트·드라큘라)
const DARK: Tokens = {
  'bg-base': '#12151b', 'bg-sidebar': '#0c0e13', 'bg-surface': '#1f232b', 'bg-surface-2': '#2a2f3a',
  'text-primary': '#f0f2f7', 'text-secondary': '#cfd3dc', 'text-muted': '#a8aebd', 'text-done': '#6c7282',
  'border-default': '#3a4051', 'border-strong': '#545b6e', accent: '#9eb2ce', 'accent-2': '#e6b552',
  success: '#5cbf92', warning: '#e69a3b', danger: '#f87171',
};
const LIGHT: Tokens = { ...DARK, 'bg-base': '#f6f3ec', 'bg-surface': '#ffffff', 'bg-surface-2': '#f0ebe0', 'text-primary': '#1a1d24', 'text-secondary': '#3d4250', accent: '#4a6797', 'accent-2': '#a3742d', danger: '#b91c1c' };
const DRACULA: Tokens = { ...DARK, 'bg-base': '#0d0d10', accent: '#d8202f', 'accent-2': '#8a1a22', danger: '#ff6b6b', 'text-secondary': '#cfcfd6' };

describe('색 도우미', () => {
  it('rgbOf: #rgb·#rrggbb·rgb()·rgba()', () => {
    expect(rgbOf('#fff')).toEqual([255, 255, 255]);
    expect(rgbOf('#12151b')).toEqual([18, 21, 27]);
    expect(rgbOf('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(rgbOf('rgba(158,178,206,.18)')).toEqual([158, 178, 206]);
  });
  it('mix 양끝과 중간', () => {
    expect(mix('#000000', '#ffffff', 0)).toBe('rgb(0,0,0)');
    expect(mix('#000000', '#ffffff', 1)).toBe('rgb(255,255,255)');
    expect(mix('#000000', '#ffffff', 0.5)).toBe('rgb(128,128,128)');
  });
  it('lum·dist', () => {
    expect(lum('#ffffff')).toBeCloseTo(1);
    expect(lum('#000')).toBe(0);
    expect(dist('#000', '#000')).toBe(0);
  });
  it('legible: 배경에 붙는 색은 글자색 쪽으로', () => {
    expect(legible('#8a1a22', '#0d0d10', '#f4f4f6')).not.toBe('#8a1a22');
    expect(legible('#e6b552', '#12151b', '#f0f2f7')).toBe('#e6b552');
  });
});

describe('buildPalette', () => {
  it('바다(배경)는 테마 배경 그대로 — 지도용 하드코딩 색이 없다', () => {
    expect(buildPalette(DARK).sea).toBe('#12151b');
    expect(buildPalette(LIGHT).sea).toBe('#f6f3ec');
  });
  it('라이트 판정', () => {
    expect(buildPalette(DARK).light).toBe(false);
    expect(buildPalette(LIGHT).light).toBe(true);
  });
  it('액센트가 경보색과 겹치면 진행 표시는 중립색', () => {
    expect(buildPalette(DRACULA).accent).toBe('#cfcfd6');
    expect(buildPalette(DARK).accent).toBe('#9eb2ce');
  });
  it('어두운 accent-2(드라큘라 와인)는 지나온 길이 보이게 보정', () => {
    expect(buildPalette(DRACULA).route).not.toBe('#8a1a22');
  });
});
