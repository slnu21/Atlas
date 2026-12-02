// 프로젝트 맵 배치 — 시간축 없이 '관계'로 자리를 정한다(힘 기반). 순수·결정적: 같은 데이터면 늘 같은 자리.
// 초기 위치를 항목 id 해시로 정해, 항목이 하나 늘어도 나머지가 크게 흔들리지 않게 한다.
import type { MapModel, MapNode, MeetingTrail } from './model';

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

/** 기호·라벨이 겹치지 않을 최소 간격 — 라벨이 옆으로 길어서 가로를 더 띄운다(타원 거리). */
export const GAP = { task: 80, other: 46, xStretch: 2 };
const gapOf = (a: MapNode, b: MapNode) => (a.type === 'task' && b.type === 'task' ? GAP.task : GAP.other);
const ellDist = (dx: number, dy: number) => Math.hypot(dx / GAP.xStretch, dy);

/** 연결 없는 회의 — 날짜로 정해진 길 위 자리(앞 작업 a → 뒤 작업 b 사이)에서 길 옆으로 살짝 비켜 놓는다. */
export function trailPoint(tr: MeetingTrail, pos: Map<string, Pt>, id: string): Pt {
  const [h1, h2] = hash2(id);
  const A = tr.a ? pos.get(tr.a) : undefined, Bp = tr.b ? pos.get(tr.b) : undefined;
  if (A && Bp) {
    const x = A.x + (Bp.x - A.x) * tr.t, y = A.y + (Bp.y - A.y) * tr.t;
    const dx = Bp.x - A.x, dy = Bp.y - A.y, d = Math.hypot(dx, dy) || 1, side = h1 < 0.5 ? 1 : -1;
    return { x: x - (dy / d) * 30 * side, y: y + (dx / d) * 30 * side };
  }
  const P0 = A ?? Bp;
  if (!P0) return { x: (h1 - 0.5) * 80, y: (h2 - 0.5) * 80 };
  const ang = h2 * Math.PI * 2;
  return { x: P0.x + Math.cos(ang) * 40, y: P0.y + Math.sin(ang) * 40 };
}

const REP_CUTOFF = 200;

/** 격자 칸(cell)에 점을 담아, 같은·이웃 칸의 쌍(i<j)만 돈다. 칸 크기 ≥ 관심 거리여야 빠짐이 없다. */
function forNearPairs<T extends { x: number; y: number }>(P: T[], cell: number, fn: (a: T, b: T, i: number, j: number) => void) {
  const grid = new Map<number, number[]>(), key = (cx: number, cy: number) => cx * 100003 + cy;
  const cs = P.map((p) => [Math.floor(p.x / cell), Math.floor(p.y / cell)] as const);
  cs.forEach(([cx, cy], i) => { const k = key(cx, cy), a = grid.get(k); if (a) a.push(i); else grid.set(k, [i]); });
  for (let i = 0; i < P.length; i++) {
    const [cx, cy] = cs[i];
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const bucket = grid.get(key(cx + ox, cy + oy));
      if (bucket) for (const j of bucket) if (j > i) fn(P[i], P[j], i, j);
    }
  }
}

// 같은 데이터로 맵을 다시 열 때(페이지 이동 후 복귀·언어 전환) 다시 계산하지 않는다.
const cache = new Map<string, MapLayout>();
function signature(m: MapModel): string {
  const parts: string[] = [];
  for (const n of m.nodes.values()) parts.push(`${n.id}:${n.phase ?? ''}:${n.links.length}:${n.trail ? `${n.trail.a}>${n.trail.b}@${n.trail.t.toFixed(3)}` : ''}`);
  for (const e of m.edges) parts.push(`${e.kind}${e.s}>${e.t}`);
  return m.phases.map((p) => p.id).join(',') + '|' + parts.join(';');
}

export function computeLayout(m: MapModel): MapLayout {
  const sig = signature(m), hit = cache.get(sig);
  if (hit) return hit;
  const L = computeLayoutUncached(m);
  cache.set(sig, L);
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  return L;
}

function computeLayoutUncached(m: MapModel): MapLayout {
  const all = [...m.nodes.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const onTrail = all.filter((nd) => nd.trail);         // 날짜로 놓이는 회의는 힘 배치에서 빼고 나중에 얹는다
  const ns = all.filter((nd) => !nd.trail);
  const n = ns.length;
  // 2026-12-02: 지점이 너무 붙어 보인다는 피드백 → 단계 간 거리·반발·연결 길이를 키우고, 끝에 겹침 해소 패스를 둔다.
  const scale = Math.max(300, 78 * Math.sqrt(Math.max(n, 1)));
  const anchorList = phaseAnchors(m.phases.length, scale);
  const anchors = new Map(m.phases.map((p, i) => [p.id, anchorList[i]]));
  const outer = scale * 0.94, clamp = scale * 1.05, rep = 7000, k = 0.022;
  const P = ns.map((nd) => {
    const a = (nd.phase && anchors.get(nd.phase)) || { x: 0, y: 0 };
    const [h1, h2] = hash2(nd.id);
    return { x: a.x + (h1 - 0.5) * 160, y: a.y + (h2 - 0.5) * 160, vx: 0, vy: 0 };
  });
  const idx = new Map(ns.map((nd, i) => [nd.id, i]));
  const springs = m.edges.filter((e) => idx.has(e.s) && idx.has(e.t))
    .map((e) => [idx.get(e.s)!, idx.get(e.t)!, e.kind === 'dep' ? 84 : e.kind === 'child' ? 70 : 56] as const);
  const lone = ns.map((nd) => nd.links.length === 0);
  const iters = n <= 150 ? 450 : Math.max(150, Math.floor((450 * 150) / n));
  for (let it = 0; it < iters; it++) {
    // 반발은 가까운 점끼리만(격자 이웃, REP_CUTOFF) — 그 밖은 힘이 미미하고, 전 쌍 계산은 지점 수백 개에서 수백 ms 걸렸다.
    forNearPairs(P, REP_CUTOFF, (a, b) => {
      const dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 1;
      if (d2 > REP_CUTOFF * REP_CUTOFF) return;
      const d = Math.sqrt(d2), f = Math.min(rep / d2, 5);
      a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
    });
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
  // 외톨이 고리를 '연결된 무리' 바로 바깥으로 당긴다 — 고정 반경이면 외톨이가 경계를 키워 가운데가 작게 보인다.
  let core = 0;
  for (let i = 0; i < n; i++) if (!lone[i]) core = Math.max(core, Math.hypot(P[i].x, P[i].y));
  if (core > 0) for (let i = 0; i < n; i++) {
    if (!lone[i]) continue;
    const p = P[i], r = Math.hypot(p.x, p.y) || 1, [h] = hash2(ns[i].id), want = core + 55 + h * 30;
    p.x *= want / r; p.y *= want / r;
  }
  separate(P, ns, () => true);

  const pos = new Map<string, Pt>();
  ns.forEach((nd, i) => pos.set(nd.id, { x: P[i].x, y: P[i].y }));
  // 날짜로 놓이는 회의: 길 위 자리 → 다른 지점과 겹치면 회의만 비켜선다
  if (onTrail.length) {
    const Q = [...P.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0 })), ...onTrail.map((nd) => ({ ...trailPoint(nd.trail!, pos, nd.id), vx: 0, vy: 0 }))];
    separate(Q, [...ns, ...onTrail], (i) => i >= n);
    onTrail.forEach((nd, i) => pos.set(nd.id, { x: Q[n + i].x, y: Q[n + i].y }));
  }

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [id, p0] of pos) {
    const p = { x: Math.round(p0.x * 10) / 10, y: Math.round(p0.y * 10) / 10 };
    pos.set(id, p);
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  if (!pos.size) { x0 = y0 = -200; x1 = y1 = 200; }
  const pad = 90;
  return { pos, anchors, bounds: { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 } };
}

/** 겹침 해소 — 최소 간격(GAP, 타원 거리)보다 가까운 쌍을 서로 밀어낸다. movable(i) 가 거짓인 점은 고정. */
function separate(P: { x: number; y: number }[], ns: MapNode[], movable: (i: number) => boolean) {
  const cell = GAP.task * GAP.xStretch;
  for (let it = 0; it < 60; it++) {
    let moved = false;
    forNearPairs(P, cell, (a, b, i, j) => {
      const mi = movable(i), mj = movable(j);
      if (!mi && !mj) return;
      const g = gapOf(ns[i], ns[j]);
      let dx = a.x - b.x, dy = a.y - b.y;
      if (Math.abs(dx) > g * GAP.xStretch || Math.abs(dy) > g) return;
      const d = ellDist(dx, dy);
      if (d >= g) return;
      if (d < 0.01) { const [h] = hash2(ns[i].id + ns[j].id); dx = Math.cos(h * 6.283); dy = Math.sin(h * 6.283); }
      const dd = ellDist(dx, dy) || 1, push = (g - d) / dd;
      const wi = mi && mj ? 0.5 : mi ? 1 : 0, wj = mi && mj ? 0.5 : mj ? 1 : 0;
      a.x += dx * push * wi; a.y += dy * push * wi; b.x -= dx * push * wj; b.y -= dy * push * wj;
      moved = true;
    });
    if (!moved) break;
  }
}
