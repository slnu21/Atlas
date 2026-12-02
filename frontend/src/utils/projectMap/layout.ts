// 프로젝트 맵 배치 — 시간축 없이 '관계'로 자리를 정한다(힘 기반). 순수·결정적: 같은 데이터면 늘 같은 자리.
// 초기 위치를 항목 id 해시로 정해, 항목이 하나 늘어도 나머지가 크게 흔들리지 않게 한다.
import type { MapModel } from './model';

export interface Pt { x: number; y: number }
export interface MapLayout { pos: Map<string, Pt>; anchors: Map<string, Pt>; bounds: { x: number; y: number; w: number; h: number } }

/** 문자열 → 0..1 두 값(FNV-1a 변형). */
export function hash2(s: string): [number, number] {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + 0x9e37), 0x5bd1e995);
  }
  return [((h1 >>> 0) % 100000) / 100000, ((h2 >>> 0) % 100000) / 100000];
}

/** 단계 중심점 — 5개 이하는 좌상→우하 물결 대각선(시안과 같은 흐름), 그보다 많으면 지그재그 격자. */
export function phaseAnchors(count: number, scale: number): Pt[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: 0, y: 0 }];
  if (count <= 5) {
    return Array.from({ length: count }, (_, i) => {
      const t = i / (count - 1);
      return { x: (-0.66 + 1.34 * t) * scale, y: (-0.42 + 1.05 * t) * scale - Math.sin(t * Math.PI) * 0.3 * scale };
    });
  }
  const cols = Math.ceil(Math.sqrt(count * 1.4)), rows = Math.ceil(count / cols);
  const gx = (1.5 * scale) / Math.max(1, cols - 1), gy = (1.3 * scale) / Math.max(1, rows - 1);
  return Array.from({ length: count }, (_, i) => {
    const r = Math.floor(i / cols), c0 = i % cols, c = r % 2 === 0 ? c0 : cols - 1 - c0;   // 행마다 방향을 바꿔 순서가 끊기지 않게
    return { x: (c - (cols - 1) / 2) * gx, y: (r - (rows - 1) / 2) * gy + (c % 2 ? 0.18 : -0.18) * gy };
  });
}

export function computeLayout(m: MapModel): MapLayout {
  const ns = [...m.nodes.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const n = ns.length;
  const scale = Math.max(240, 54 * Math.sqrt(Math.max(n, 1)));
  const anchorList = phaseAnchors(m.phases.length, scale);
  const anchors = new Map(m.phases.map((p, i) => [p.id, anchorList[i]]));
  const outer = scale * 0.94, clamp = scale * 1.0, rep = 3200, k = 0.045;
  const P = ns.map((nd) => {
    const a = (nd.phase && anchors.get(nd.phase)) || { x: 0, y: 0 };
    const [h1, h2] = hash2(nd.id);
    return { x: a.x + (h1 - 0.5) * 120, y: a.y + (h2 - 0.5) * 120, vx: 0, vy: 0 };
  });
  const idx = new Map(ns.map((nd, i) => [nd.id, i]));
  const springs = m.edges.map((e) => [idx.get(e.s)!, idx.get(e.t)!, e.kind === 'dep' ? 46 : e.kind === 'child' ? 40 : 34] as const);
  const lone = ns.map((nd) => nd.links.length === 0);
  const iters = n <= 150 ? 450 : Math.max(150, Math.floor((450 * 150) / n));
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      const a = P[i];
      for (let j = i + 1; j < n; j++) {
        const b = P[j];
        const dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 1, d = Math.sqrt(d2);
        const f = Math.min(rep / d2, 3);
        a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
      }
    }
    for (const [s, t, L] of springs) {
      const a = P[s], b = P[t], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) + 0.01, f = (d - L) * 0.04;
      a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      const p = P[i], nd = ns[i];
      if (nd.type === 'task' && nd.phase) { const a = anchors.get(nd.phase)!; p.vx += (a.x - p.x) * k; p.vy += (a.y - p.y) * k; }
      if (lone[i]) { const r = Math.hypot(p.x, p.y) || 1; p.vx += ((p.x / r) * outer - p.x) * 0.02; p.vy += ((p.y / r) * outer - p.y) * 0.02; }
      p.vx -= p.x * 0.002; p.vy -= p.y * 0.002;
      p.x += (p.vx *= 0.82); p.y += (p.vy *= 0.82);
      const r = Math.hypot(p.x, p.y);
      if (r > clamp) { p.x *= clamp / r; p.y *= clamp / r; }
    }
  }
  const pos = new Map<string, Pt>();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  ns.forEach((nd, i) => {
    const p = { x: Math.round(P[i].x * 10) / 10, y: Math.round(P[i].y * 10) / 10 };
    pos.set(nd.id, p);
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  });
  if (!n) { x0 = y0 = -200; x1 = y1 = 200; }
  const pad = 90;
  return { pos, anchors, bounds: { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 } };
}
