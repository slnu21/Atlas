// 프로젝트 맵 팔레트 — 하드코딩 색 없이 앱 테마 토큰(index.css)에서 섞어 만든다.
// 프리셋 8종·사용자 지정 테마 모두 그대로 따라간다(사용자 결정 2026-12-02: "지도라고 갈색·파랑 쓰지 말 것").

export type Rgb = [number, number, number];

export function rgbOf(c: string): Rgb {
  const s = c.trim();
  if (s.startsWith('#')) {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((x) => x + x).join('');
    return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16) || 0) as Rgb;
  }
  const m = s.match(/[\d.]+/g);
  return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : [0, 0, 0];
}

const css = ([r, g, b]: Rgb) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;

/** a→b 선형 혼합(t=0 이면 a, 1 이면 b). 결과는 rgb() 문자열. */
export function mix(a: string, b: string, t: number): string {
  const A = rgbOf(a), B = rgbOf(b);
  return css([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

/** 지각 밝기 0..1 (단순 가중합 — 대비 판단용). */
export function lum(c: string): number {
  const [r, g, b] = rgbOf(c);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function dist(a: string, b: string): number {
  const A = rgbOf(a), B = rgbOf(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

/** 배경과 밝기가 너무 붙는 색(예: 드라큘라 accent-2 #8a1a22 on #0d0d10)은 글자색 쪽으로 당겨 보이게. */
export function legible(c: string, bg: string, ink: string): string {
  return Math.abs(lum(c) - lum(bg)) < 0.28 ? mix(c, ink, 0.45) : c;
}

export const TOKEN_NAMES = [
  'bg-base', 'bg-sidebar', 'bg-surface', 'bg-surface-2',
  'text-primary', 'text-secondary', 'text-muted', 'text-done',
  'border-default', 'border-strong',
  'accent', 'accent-2', 'success', 'warning', 'danger',
] as const;
export type TokenName = (typeof TOKEN_NAMES)[number];
export type Tokens = Record<TokenName, string>;

export interface MapPalette {
  light: boolean;
  land: string;            // 판(구역) 바탕 — 라이트 = surface, 다크 = surface-2
  sea: string; sky: string; shoal: string; grid: string; edge: string;
  landPlain: string; landActive: string; landDone: string;
  hill: string; hill2: string; hillTop: string;
  ink: string; ink2: string; inkSoft: string; done: string;
  road: string; roadWalked: string; route: string; fog: string;
  accent: string; gold: string; doc: string;
  ok: string; warn: string; danger: string;
}

export function buildPalette(t: Tokens): MapPalette {
  const base = t['bg-base'], ink = t['text-primary'];
  const light = lum(base) > 0.5;
  const danger = legible(t.danger, base, ink);
  // 액센트가 경보색과 겹치는 테마(드라큘라: 빨강 액센트)는 '진행·활동'을 중립색으로 — 지연·막힘과 헷갈리지 않게.
  let accent = legible(t.accent, base, ink);
  if (dist(accent, danger) < 130) accent = t['text-secondary'];
  const gold = legible(t['accent-2'], base, ink);
  const land = light ? t['bg-surface'] : t['bg-surface-2'];
  return {
    light, land,
    sea: base, sky: t['bg-sidebar'], shoal: mix(base, land, 0.5), grid: t['border-default'], edge: t['border-strong'],
    landPlain: mix(land, base, 0.4),
    landActive: mix(land, accent, light ? 0.06 : 0.09),
    landDone: mix(land, t.success, light ? 0.07 : 0.09),
    hill: mix(land, accent, light ? 0.16 : 0.2),
    hill2: mix(land, accent, light ? 0.34 : 0.42),
    hillTop: mix(land, accent, 0.7),
    ink, ink2: t['text-secondary'], inkSoft: t['text-muted'], done: t['text-done'],
    road: t['text-muted'], roadWalked: t['text-secondary'], route: gold, fog: base,
    accent, gold, doc: accent,
    ok: legible(t.success, base, ink), warn: legible(t.warning, base, ink), danger,
  };
}

/** 현재 문서의 토큰을 읽는다(사용자 지정 테마는 html 인라인 style 로 덮어쓰므로 computed 값이 정답). */
export function readTokens(el: Element = document.documentElement): Tokens {
  const cs = getComputedStyle(el);
  const out = {} as Tokens;
  for (const n of TOKEN_NAMES) out[n] = cs.getPropertyValue('--' + n).trim() || '#808080';
  return out;
}
