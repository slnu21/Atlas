// 프로젝트 맵 배치 — 타일 지도(2026-12-02 사용자 선택, 시안 docs/mockups/project-map-scale.html 4b).
// 작업 하나 = 육각 칸 하나, 단계 = 맞닿은 칸들의 구역(판). 칸이라 수백 개여도 겹치지 않는다.
// 구역 안은 시작이 이른 작업이 한가운데 — 끝난 일이 속을 채우고 남은 일이 가장자리를 두른다.
// 이슈·업무정보·변경이력·회의는 칸이 없다: 연결된 작업의 칸 자리를 같이 쓰고(표시는 칸 위 작은 표지), 연결이 없으면 자리 없음(바깥 요약 칩).
// 순수·결정적: 같은 데이터면 늘 같은 자리.
import type { MapModel, MapNode } from './model';

export interface Pt { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }
export interface MapLayout {
  /** 자리가 있는 항목 — 작업 = 칸 중심, 그 밖 = 연결된 작업의 칸 중심. 연결이 전혀 없는 항목은 없다. */
  pos: Map<string, Pt>;
  /** 단계 구역의 무게중심 */
  anchors: Map<string, Pt>;
  bounds: Box;
  /** 칸 반지름(배치 단위) */
  hs: number;
  /** 'q,r' → 단계 id */
  cells: Map<string, string>;
  /** 단계 id → 부드럽게 다듬은 판 외곽 고리들 */
  loops: Map<string, Pt[][]>;
  /** 주석 레일을 둘 좌우 여백(배치 단위, 0 이면 레일 없음) */
  rail: number;
}

export const HS = 14;
const SQ3 = Math.sqrt(3);
export const HDIR: readonly [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const cellKey = (q: number, r: number) => `${q},${r}`;
export const hexCenter = (q: number, r: number, hs = HS): Pt => ({ x: hs * SQ3 * (q + r / 2), y: hs * 1.5 * r });

/** 화면 좌표 → 가장 가까운 칸(축 좌표, cube 반올림). */
export function hexRound(x: number, y: number, hs = HS): [number, number] {
  const q = (SQ3 / 3 * x - y / 3) / hs, r = (2 / 3 * y) / hs, s = -q - r;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(s), dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
  return [rq + 0, rr + 0];   // -0 제거
}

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

/** 단계 중심점 — 5개 이하는 좌상→우하 물결 대각선, 그보다 많으면 지그재그 격자. */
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
    const r = Math.floor(i / cols), c0 = i % cols, c = r % 2 === 0 ? c0 : cols - 1 - c0;
    return { x: (c - (cols - 1) / 2) * gx, y: (r - (rows - 1) / 2) * gy + (c % 2 ? 0.18 : -0.18) * gy };
  });
}

/** 구역 기르기 — 단계마다 중심 칸에서 시작해 돌아가며 '중심에 가장 가까운 빈 이웃 칸'을 하나씩 차지. 빈틈 없이 맞닿는다. */
export function growRegions(need: { id: string; n: number; anchor: Pt }[], hs = HS): Map<string, string> {
  const owner = new Map<string, string>(), mine = new Map<string, [number, number][]>();
  for (const p of need) {
    if (p.n <= 0) continue;
    const [q0, r] = hexRound(p.anchor.x, p.anchor.y, hs);
    let q = q0;
    while (owner.has(cellKey(q, r))) q++;
    owner.set(cellKey(q, r), p.id);
    mine.set(p.id, [[q, r]]);
  }
  for (let left = true; left;) {
    left = false;
    for (const p of need) {
      const cs = mine.get(p.id);
      if (!cs || cs.length >= p.n) continue;
      left = true;
      let best: [number, number] | null = null, bd = Infinity;
      for (const [q, r] of cs) for (const [dq, dr] of HDIR) {
        const k = cellKey(q + dq, r + dr);
        if (owner.has(k)) continue;
        const c = hexCenter(q + dq, r + dr, hs), d = Math.hypot(c.x - p.anchor.x, (c.y - p.anchor.y) * 1.1) + hash2(p.id + k)[0] * 3;
        if (d < bd) { bd = d; best = [q + dq, r + dr]; }
      }
      if (!best) best = nearestFree(owner, cs[0]);   // 사방이 막힌 드문 경우 — 가장 가까운 빈 칸(떨어진 섬)
      owner.set(cellKey(best[0], best[1]), p.id);
      cs.push(best);
    }
  }
  return owner;
}

function nearestFree(owner: Map<string, string>, from: [number, number]): [number, number] {
  const seen = new Set([cellKey(from[0], from[1])]), queue: [number, number][] = [from];
  for (let i = 0; i < queue.length; i++) {
    for (const [dq, dr] of HDIR) {
      const n: [number, number] = [queue[i][0] + dq, queue[i][1] + dr], k = cellKey(n[0], n[1]);
      if (seen.has(k)) continue;
      if (!owner.has(k)) return n;
      seen.add(k); queue.push(n);
    }
  }
  return [from[0] + 1, from[1]];
}

/** 한 단계 구역의 외곽 — 남과 맞닿거나 바깥에 면한 칸 변을 이어 닫힌 고리들로(회전 방향 일관). */
export function regionLoops(cells: Map<string, string>, pid: string, hs = HS): Pt[][] {
  const segs = new Map<string, [Pt, Pt]>(), k = (p: Pt) => `${Math.round(p.x * 4)}:${Math.round(p.y * 4)}`;
  for (const [key, o] of cells) {
    if (o !== pid) continue;
    const [q, r] = key.split(',').map(Number), c = hexCenter(q, r, hs);
    for (const [dq, dr] of HDIR) {
      if (cells.get(cellKey(q + dq, r + dr)) === pid) continue;
      const v = hexCenter(dq, dr, hs), th = Math.atan2(v.y, v.x);
      const a = { x: c.x + hs * Math.cos(th - Math.PI / 6), y: c.y + hs * Math.sin(th - Math.PI / 6) };
      const b = { x: c.x + hs * Math.cos(th + Math.PI / 6), y: c.y + hs * Math.sin(th + Math.PI / 6) };
      segs.set(k(a), [a, b]);
    }
  }
  const loops: Pt[][] = [];
  while (segs.size) {
    const [k0, s0] = segs.entries().next().value!;
    segs.delete(k0);
    const loop = [s0[0]];
    let cur = s0[1];
    for (let g = 0; g < 100000; g++) {
      const nk = k(cur);
      if (nk === k0) break;
      const s = segs.get(nk);
      if (!s) break;
      segs.delete(nk);
      loop.push(s[0]);
      cur = s[1];
    }
    loops.push(loop);
  }
  return loops;
}

/** Chaikin 모서리 깎기 — 육각 계단을 부드러운 판 가장자리로(한 번에 점 수 2배). */
export function chaikin(pts: Pt[], iterations = 2): Pt[] {
  let p = pts;
  for (let t = 0; t < iterations; t++) {
    const o: Pt[] = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      o.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    p = o;
  }
  return p;
}

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();

/** 둥근 모서리 다각형 경로 — 꼭짓점마다 rr 비율만큼 깎아 2차 곡선으로. */
export function roundPolyPath(pts: Pt[], rr: number): string {
  const n = pts.length, lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  let d = '';
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n], cur = pts[i], next = pts[(i + 1) % n], a = lerp(cur, prev, rr), b = lerp(cur, next, rr);
    d += `${i ? 'L' : 'M'}${f1(a.x)},${f1(a.y)}Q${f1(cur.x)},${f1(cur.y)} ${f1(b.x)},${f1(b.y)}`;
  }
  return d + 'Z';
}

/** 칸(뾰족한 위) 꼭짓점 — i = 0..5, 반지름 s. */
export const hexCorner = (c: Pt, i: number, s: number): Pt => ({ x: c.x + s * Math.cos((Math.PI / 180) * (60 * i - 30)), y: c.y + s * Math.sin((Math.PI / 180) * (60 * i - 30)) });
export const hexCellPath = (c: Pt, s: number, rr = 0.22) => roundPolyPath(Array.from({ length: 6 }, (_, i) => hexCorner(c, i, s)), rr);
export const loopPath = (pts: Pt[]) => 'M' + pts.map((p) => `${f1(p.x)},${f1(p.y)}`).join('L') + 'Z';

/** 작업이 아닌 항목의 자리 — 연결된 작업 칸(없으면 연결된 이슈를 거쳐), 길 위 회의는 그 무렵 작업 칸. */
function satelliteAnchor(m: MapModel, n: MapNode): string | null {
  if (n.trail) return n.trail.t < 0.5 ? n.trail.a ?? n.trail.b : n.trail.b ?? n.trail.a;
  const other = (id: string, e: MapNode['links'][number]) => m.nodes.get(e.s === id ? e.t : e.s)!;
  for (const e of n.links) { const o = other(n.id, e); if (o.type === 'task') return o.id; }
  for (const e of n.links) {
    const o = other(n.id, e);
    if (o.type !== 'task') for (const e2 of o.links) { const o2 = other(o.id, e2); if (o2.type === 'task') return o2.id; }
  }
  return null;
}

/** 작업 칸 배정 순서: 시작(없으면 끝·실제 시작) 이른 순, 날짜 없으면 뒤로. */
const orderKey = (t: MapNode) => t.start ?? t.end ?? t.startedDay ?? Number.POSITIVE_INFINITY;
const cmpOrder = (a: MapNode, b: MapNode) => { const x = orderKey(a), y = orderKey(b); return x === y ? a.refId - b.refId : x < y ? -1 : 1; };

const cache = new Map<string, MapLayout>();
function signature(m: MapModel): string {
  const parts: string[] = [];
  for (const n of m.nodes.values()) parts.push(`${n.id}:${n.phase ?? ''}:${n.start ?? ''}:${n.links.length}:${n.trail ? `${n.trail.a}>${n.trail.b}@${n.trail.t.toFixed(2)}` : ''}`);
  for (const e of m.edges) parts.push(`${e.kind}${e.s}>${e.t}`);
  return m.phases.map((p) => p.id).join(',') + '|' + parts.join(';');
}

/** 같은 데이터로 다시 열 때(페이지 이동 후 복귀·언어 전환) 다시 계산하지 않는다. */
export function computeLayout(m: MapModel): MapLayout {
  const sig = signature(m), hit = cache.get(sig);
  if (hit) return hit;
  const L = computeLayoutFresh(m);
  cache.set(sig, L);
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  return L;
}

export function computeLayoutFresh(m: MapModel, hs = HS): MapLayout {
  const tasks = [...m.nodes.values()].filter((n) => n.type === 'task');
  const byPhase = new Map(m.phases.map((p) => [p.id, tasks.filter((t) => t.phase === p.id)]));
  const live = m.phases.filter((p) => byPhase.get(p.id)!.length > 0);
  const R = hs * Math.sqrt(Math.max(tasks.length, 1)) * 1.05, A = phaseAnchors(live.length, R);
  const cells = growRegions(live.map((p, i) => ({ id: p.id, n: byPhase.get(p.id)!.length, anchor: A[i] })), hs);

  const pos = new Map<string, Pt>(), anchors = new Map<string, Pt>(), loops = new Map<string, Pt[][]>();
  for (const p of live) {
    const cs = [...cells].filter(([, o]) => o === p.id).map(([k]) => { const [q, r] = k.split(',').map(Number); return hexCenter(q, r, hs); });
    const cx = cs.reduce((s, c) => s + c.x, 0) / cs.length, cy = cs.reduce((s, c) => s + c.y, 0) / cs.length;
    anchors.set(p.id, { x: cx, y: cy });
    const order = cs.map((c) => ({ c, d: Math.hypot(c.x - cx, c.y - cy) })).sort((a, b) => a.d - b.d || a.c.y - b.c.y || a.c.x - b.c.x);
    byPhase.get(p.id)!.slice().sort(cmpOrder).forEach((t, i) => pos.set(t.id, order[i].c));
    loops.set(p.id, regionLoops(cells, p.id, hs).map((l) => chaikin(l, 2)));
  }
  for (const n of m.nodes.values()) {
    if (n.type === 'task') continue;
    const a = satelliteAnchor(m, n);
    if (a && pos.has(a)) pos.set(n.id, pos.get(a)!);
  }

  const rail = tasks.length > 60 ? 190 : 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pos.values()) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  if (!pos.size) { x0 = y0 = -150; x1 = y1 = 150; }
  const padX = hs * 3 + rail, padTop = hs * 5, padBottom = hs * 4;
  return { pos, anchors, bounds: { x: x0 - padX, y: y0 - padTop, w: x1 - x0 + padX * 2, h: y1 - y0 + padTop + padBottom }, hs, cells, loops, rail };
}
