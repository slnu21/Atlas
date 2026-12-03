// 프로젝트 맵 렌즈(2026-12-03, 시안 docs/mockups/project-map-lenses.html) — '맵'을 지도가 아니라 매핑·연관으로.
// 같은 기록을 축(렌즈)마다 다른 자리에 놓는다. 렌즈를 바꾸면 점이 사라지지 않고 새 자리로 날아간다(그리기 쪽 몫).
//   연결 = 고른 기록을 가운데 두고 직접 연결·한 다리 건넌 것·그 밖을 궤도로
//   구조 = 타일 지도(layout.ts)의 칸 자리 — 단계 판 위에 작업, 곁가지는 붙은 작업 곁에(많으면 +N)
//   시간 = 가로 날짜 × 세로 기록 종류 레인, 작업은 기간 막대
//   사람 = 사람마다 한 무리, 회의는 참석자 무리들 사이에 앉는다
//   상태 = 주의 → 진행 → 예정 → 끝남 → 상태 없음
// 순수·결정적. 글자(i18n)는 LensText 로 받는다.
import { parseAssigneeTokens } from '../assigneeTokens';
import { computeLayout, type Box, type Pt } from './layout';
import { isOpenIssue, trailHost, type MapModel, type MapNode, type NodeType } from './model';

export type LensId = 'link' | 'struct' | 'time' | 'people' | 'status';
export const LENS_IDS: LensId[] = ['link', 'struct', 'time', 'people', 'status'];

/** 렌즈 안의 자리. s = 크기 배율, o = 불투명도, hw = 기간 막대 반폭, lab = 이름표 기본 표시, far = 가장자리(흐린 나머지), sat = 곁가지. */
export interface Pose { x: number; y: number; s?: number; o?: number; hw?: number; lab?: boolean; far?: boolean; sat?: boolean }

export interface LensGroup {
  id: string; label: string; sub?: string; ids: string[];
  hot?: boolean; faint?: boolean;
  /** 구조 렌즈의 단계 판 외곽(타일 지도에서 다듬은 고리). 없으면 점들을 감싸는 윤곽. */
  loops?: Pt[][];
}

export type Guide =
  | { t: 'orbit'; cx: number; cy: number; rx: number; ry: number; faint?: boolean }
  | { t: 'chip'; x: number; y: number; label: string; sub?: string; accent?: boolean; faint?: boolean }
  | { t: 'band'; x: number; y: number; w: number; h: number }
  | { t: 'tick'; x: number; y0: number; y1: number; label: string }
  | { t: 'today'; x: number; y0: number; y1: number }
  | { t: 'tether'; a: Pt; b: Pt }
  | { t: 'hop'; a: string; b: string }
  | { t: 'more'; host: string; x: number; y: number; n: number };

export interface LensLayout { lens: LensId; center: string | null; pos: Map<string, Pose>; groups: LensGroup[]; guides: Guide[]; bounds: Box }

export interface LensText {
  ring: { direct: string; two: string; rest: string };
  loose: string; noOwner: string; noPerson: string; others: string; undated: string; today: string;
  status: Record<StatusGroup, string>;
  type: Record<NodeType, string>;
  month: (day: number) => string;
}

// ───────── 상태 · 크기 ─────────

export type BadgeState = 'done' | 'over' | 'blocked' | 'active' | 'wait' | 'plan' | 'susp' | 'open' | 'closed' | 'soon' | 'none';
export type StatusGroup = 'attn' | 'active' | 'plan' | 'end' | 'none';

/** 배지가 보여줄 상태(오늘 기준). */
export function badgeState(n: MapNode, today: number, blocked: Set<string>): BadgeState {
  if (n.type === 'task') {
    if (n.status === 'Suspended') return 'susp';
    if (n.status === 'Done') return 'done';
    if (n.end != null && n.end < today) return 'over';
    if (blocked.has(n.id)) return 'blocked';
    if (n.status === 'Waiting') return 'wait';
    return n.status === 'InProgress' ? 'active' : 'plan';
  }
  if (n.type === 'issue') return isOpenIssue(n) ? 'open' : 'closed';
  if (n.type === 'meeting') return n.created != null && n.created > today ? 'soon' : 'none';
  return 'none';
}

export function statusGroup(s: BadgeState): StatusGroup {
  switch (s) {
    case 'over': case 'blocked': case 'open': return 'attn';
    case 'active': case 'wait': return 'active';
    case 'plan': case 'soon': return 'plan';
    case 'done': case 'closed': case 'susp': return 'end';
    default: return 'none';
  }
}

export const isAlarm = (s: BadgeState) => s === 'over' || s === 'blocked' || s === 'open';

/** 작업 진행 정도 0..1 — 완료 1, 시작 전 0, 그 사이는 계획 기간 대비 오늘까지 지난 비율. */
export function progressOf(n: MapNode, s: BadgeState, today: number): number {
  if (n.type !== 'task') return 1;
  if (s === 'done') return 1;
  if (s === 'plan' || s === 'susp') return 0;
  if (n.start == null || n.end == null) return 0.5;
  return Math.max(0.08, Math.min(1, (today - n.start) / Math.max(1, n.end - n.start)));
}

// ───────── 관계(연결 + 날짜로 붙은 '그 무렵') ─────────

export type RelKind = 'link' | 'near';
/** id → (이웃 id → 종류). 링크 간선에 더해, 연결 없는 회의는 회의 날짜에 지나던 작업과 'near' 로 잇는다. */
export function relations(m: MapModel): Map<string, Map<string, RelKind>> {
  const out = new Map<string, Map<string, RelKind>>();
  const add = (a: string, b: string, k: RelKind) => {
    if (a === b) return;
    if (!out.has(a)) out.set(a, new Map());
    if (!out.has(b)) out.set(b, new Map());
    if (!out.get(a)!.has(b)) out.get(a)!.set(b, k);
    if (!out.get(b)!.has(a)) out.get(b)!.set(a, k);
  };
  for (const e of m.edges) add(e.s, e.t, 'link');
  for (const n of m.nodes.values()) {
    if (!out.has(n.id)) out.set(n.id, new Map());
    const h = n.trail ? trailHost(n.trail) : null;
    if (h) add(n.id, h, 'near');
  }
  return out;
}

/** 너비 우선 거리(시작 = 0). */
export function hops(rel: Map<string, Map<string, RelKind>>, from: string): Map<string, number> {
  const d = new Map([[from, 0]]);
  let q = [from];
  while (q.length) {
    const nq: string[] = [];
    for (const id of q) for (const nb of rel.get(id)?.keys() ?? []) if (!d.has(nb)) { d.set(nb, d.get(id)! + 1); nq.push(nb); }
    q = nq;
  }
  return d;
}

/** a → b 최단 경로(양 끝 포함). 닿지 않으면 빈 배열. */
export function shortestPath(rel: Map<string, Map<string, RelKind>>, a: string, b: string): string[] {
  if (a === b) return [a];
  const prev = new Map<string, string | null>([[a, null]]);
  let q = [a];
  while (q.length && !prev.has(b)) {
    const nq: string[] = [];
    for (const id of q) for (const nb of rel.get(id)?.keys() ?? []) if (!prev.has(nb)) { prev.set(nb, id); nq.push(nb); }
    q = nq;
  }
  if (!prev.has(b)) return [];
  const out: string[] = [];
  for (let c: string | null = b; c; c = prev.get(c) ?? null) out.unshift(c);
  return out;
}

/** 연결이 가장 많은 기록 — 연결 렌즈에서 아무것도 안 골랐을 때의 가운데. */
export function hubOf(m: MapModel, rel: Map<string, Map<string, RelKind>>): string | null {
  let best: string | null = null, bn = -1;
  for (const n of m.nodes.values()) {
    const k = rel.get(n.id)?.size ?? 0;
    if (k > bn || (k === bn && best && n.type === 'task' && m.nodes.get(best)!.type !== 'task')) { best = n.id; bn = k; }
  }
  return best;
}

/** 배지 반지름 — 연결이 많을수록 크다. */
export const badgeR = (links: number) => 6.5 + Math.min(4.5, links * 0.9);

// ───────── 배치 도우미 ─────────

const GA = Math.PI * (3 - Math.sqrt(5));   // 황금각
const SP = 26;                              // 무리 안 배지 간격

/** 해바라기 배치 — 가운데부터 바깥으로. */
function sunflower(ids: string[], cx: number, cy: number, s: number, out: Map<string, Pose>, extra: Partial<Pose> = {}) {
  ids.forEach((id, i) => { const r = s * Math.sqrt(i + 0.5), a = i * GA; out.set(id, { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), ...extra }); });
}
const sunR = (n: number, s = SP) => s * Math.sqrt(Math.max(1, n) + 0.5);

const TYPE_ORDER: NodeType[] = ['task', 'meeting', 'issue', 'change', 'doc'];
const dateOf = (n: MapNode) => (n.type === 'task' ? n.start ?? n.end : n.created) ?? null;
const byTypeDate = (a: MapNode, b: MapNode) =>
  TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || (dateOf(a) ?? 1e9) - (dateOf(b) ?? 1e9) || a.refId - b.refId;

// 작은 프로젝트를 '전체 보기'로 맞출 때 배지가 지나치게 커지지 않게 경계에 최소 크기를 둔다(가운데 기준으로 넓힘).
const MIN_W = 900, MIN_H = 560;
const grow = (b: Box): Box => {
  const w = Math.max(MIN_W, b.w), h = Math.max(MIN_H, b.h);
  return { x: b.x - (w - b.w) / 2, y: b.y - (h - b.h) / 2, w, h };
};

function boundsOf(pos: Map<string, Pose>, pad: number, extra: Pt[] = []): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const p of pos.values()) if ((p.o ?? 1) > 0) take(p.x, p.y);
  for (const p of extra) take(p.x, p.y);
  if (!Number.isFinite(x0)) return { x: -MIN_W / 2, y: -MIN_H / 2, w: MIN_W, h: MIN_H };
  return grow({ x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 });
}

/** 작업 아닌 기록이 기대는 작업 — 직접 연결 › 이슈 경유 › 회의 날짜의 길. */
export function hostOf(m: MapModel, n: MapNode): string | null {
  if (n.type === 'task') return n.id;
  const other = (e: MapNode['links'][number]) => m.nodes.get(e.s === n.id ? e.t : e.s)!;
  for (const e of n.links) if (other(e).type === 'task') return other(e).id;
  for (const e of n.links) { const o = other(e); if (o.type !== 'task') for (const f of o.links) { const p = m.nodes.get(f.s === o.id ? f.t : f.s)!; if (p.type === 'task') return p.id; } }
  return n.trail ? trailHost(n.trail) : null;
}

// ───────── 렌즈별 배치 ─────────

export interface LensOpts {
  center: string | null; today: number; blocked: Set<string>; rel: Map<string, Map<string, RelKind>>; text: LensText;
  /** 이 렌즈에서 빼고 그릴 기록(접힌 것). 시간 렌즈는 무시 — 언제 있었는지는 늘 보여 준다. */
  fold?: string[];
}

/**
 * 어디에도 연결되지 않은 변경이력 — 커밋 기록처럼 쌓인 것들(실데이터 166건 중 124건). 맵에서는 기본으로 접는다.
 * 변경이력은 '방향 전환'용이고(#5), 결정은 앞으로 결정 기록(#7)으로 간다.
 */
export function foldedChanges(m: MapModel, rel: Map<string, Map<string, RelKind>>): string[] {
  return [...m.nodes.values()].filter((n) => n.type === 'change' && !(rel.get(n.id)?.size)).map((n) => n.id);
}

export function lensLayout(m: MapModel, lens: LensId, o: LensOpts): LensLayout {
  if (o.fold?.length && lens !== 'time') {
    const skip = new Set(o.fold.filter((id) => id !== o.center));   // 고른 기록은 접지 않는다
    m = { ...m, nodes: new Map([...m.nodes].filter(([id]) => !skip.has(id))) };
  }
  switch (lens) {
    case 'link': return layoutLink(m, o);
    case 'struct': return layoutStruct(m, o);
    case 'time': return layoutTime(m, o);
    case 'people': return layoutPeople(m, o);
    case 'status': return layoutStatus(m, o);
  }
}

function layoutLink(m: MapModel, o: LensOpts): LensLayout {
  const pos = new Map<string, Pose>(), guides: Guide[] = [];
  const center = o.center && m.nodes.has(o.center) ? o.center : hubOf(m, o.rel);
  if (!center) return { lens: 'link', center: null, pos, groups: [], guides, bounds: boundsOf(pos, 60) };
  const d = hops(o.rel, center), all = [...m.nodes.values()];
  const r1 = all.filter((n) => d.get(n.id) === 1).sort(byTypeDate);
  const r2 = all.filter((n) => d.get(n.id) === 2).sort(byTypeDate);
  const rest = all.filter((n) => n.id !== center && !(d.get(n.id)! <= 2)).sort(byTypeDate);
  const R1 = Math.max(110, (r1.length * 30) / (2 * Math.PI)), R2 = Math.max(R1 + 95, (r2.length * 26) / (2 * Math.PI)), R3 = R2 + 85;
  pos.set(center, { x: 0, y: 0, s: 1.6, lab: true });
  const ring = (list: MapNode[], R: number, ex: Partial<Pose>) => list.forEach((n, i) => {
    const a = -Math.PI / 2 + (Math.PI * 2 * (i + 0.5)) / list.length;
    pos.set(n.id, { x: R * 1.25 * Math.cos(a), y: R * Math.sin(a), ...ex });
  });
  ring(r1, R1, { lab: true });
  ring(r2, R2, { lab: r2.length <= 30 });
  // 그 밖: 한 바퀴에 다 안 들어가면 바깥으로 줄을 늘린다(띠)
  const perRow = Math.max(12, Math.floor((2 * Math.PI * R3) / 12));
  for (let k = 0; k * perRow < rest.length; k++) ring(rest.slice(k * perRow, (k + 1) * perRow), R3 + k * 13, { s: 0.55, o: 0.22, far: true });
  guides.push({ t: 'orbit', cx: 0, cy: 0, rx: R1 * 1.25, ry: R1 }, { t: 'orbit', cx: 0, cy: 0, rx: R2 * 1.25, ry: R2 });
  if (rest.length) guides.push({ t: 'orbit', cx: 0, cy: 0, rx: R3 * 1.25, ry: R3, faint: true });
  guides.push({ t: 'chip', x: 0, y: -R1, label: o.text.ring.direct, sub: String(r1.length) }, { t: 'chip', x: 0, y: -R2, label: o.text.ring.two, sub: String(r2.length) });
  if (rest.length) guides.push({ t: 'chip', x: 0, y: -R3, label: o.text.ring.rest, sub: String(rest.length), faint: true });
  for (const n of r2) { const via = [...(o.rel.get(n.id)?.keys() ?? [])].find((id) => d.get(id) === 1); if (via) guides.push({ t: 'hop', a: via, b: n.id }); }
  const R = rest.length ? R3 + 10 : R2;
  return { lens: 'link', center, pos, groups: [], guides, bounds: grow({ x: -R * 1.25 - 70, y: -R - 50, w: R * 2.5 + 140, h: R * 2 + 100 }) };
}

function layoutStruct(m: MapModel, o: LensOpts): LensLayout {
  // 타일 지도 칸 간격(≈24)을 배지가 들어가게 넓힌다
  const L = computeLayout(m), K = 1.6, pos = new Map<string, Pose>(), groups: LensGroup[] = [], guides: Guide[] = [];
  const tasks = [...m.nodes.values()].filter((n) => n.type === 'task');
  for (const t of tasks) { const p = L.pos.get(t.id); if (p) pos.set(t.id, { x: p.x * K, y: p.y * K }); }
  // 곁가지: 붙은 작업 곁에 셋까지, 넘치면 +N
  const byHost = new Map<string, MapNode[]>(), loose: MapNode[] = [];
  for (const n of m.nodes.values()) {
    if (n.type === 'task') continue;
    const h = hostOf(m, n);
    if (h && pos.has(h)) { if (!byHost.has(h)) byHost.set(h, []); byHost.get(h)!.push(n); } else loose.push(n);
  }
  for (const [h, list] of byHost) {
    const hp = pos.get(h)!;
    list.sort(byTypeDate).forEach((n, i) => {
      if (i < 3) { const a = (-150 + i * 60) * Math.PI / 180, off = badgeR(m.nodes.get(h)!.links.length) + 3; pos.set(n.id, { x: hp.x + off * Math.cos(a), y: hp.y + off * Math.sin(a), s: 0.5, sat: true }); }
      else pos.set(n.id, { x: hp.x, y: hp.y, s: 0.2, o: 0, sat: true });
    });
    if (list.length > 3) guides.push({ t: 'more', host: h, x: hp.x + 14, y: hp.y + 11, n: list.length - 3 });
  }
  for (const ph of m.phases) {
    const ids = tasks.filter((t) => t.phase === ph.id && pos.has(t.id)).map((t) => t.id);
    if (!ids.length) continue;
    const done = ids.filter((id) => m.nodes.get(id)!.status === 'Done').length;
    groups.push({ id: ph.id, label: ph.name, sub: `${done}/${ids.length}`, ids, loops: L.loops.get(ph.id)?.map((lp) => lp.map((q) => ({ x: q.x * K, y: q.y * K }))) });
  }
  const b0 = boundsOf(pos, 0);
  if (loose.length) {
    const r = sunR(loose.length), cx = b0.x + b0.w + r + 70, cy = b0.y + b0.h - r;
    sunflower(loose.sort(byTypeDate).map((n) => n.id), cx, cy, SP, pos);
    groups.push({ id: 'loose', label: o.text.loose, sub: String(loose.length), ids: loose.map((n) => n.id), faint: true });
  }
  return { lens: 'struct', center: null, pos, groups, guides, bounds: boundsOf(pos, 70) };
}

function layoutTime(m: MapModel, o: LensOpts): LensLayout {
  const pos = new Map<string, Pose>(), guides: Guide[] = [], groups: LensGroup[] = [];
  const all = [...m.nodes.values()];
  const dated = all.filter((n) => dateOf(n) != null);
  const undated = all.filter((n) => dateOf(n) == null);
  let d0 = Infinity, d1 = -Infinity;
  for (const n of dated) { d0 = Math.min(d0, dateOf(n)!); d1 = Math.max(d1, n.type === 'task' ? n.end ?? dateOf(n)! : dateOf(n)!); }
  if (!Number.isFinite(d0)) { d0 = o.today - 30; d1 = o.today + 30; }
  d0 = Math.floor(Math.min(d0, o.today)) - 4; d1 = Math.ceil(Math.max(d1, o.today)) + 4;
  // 가로 축척: 기본은 기간을 1100 단위에 맞추고, 같은 날짜에 몰려 세로로 너무 길어지면(높이 > 폭 × 0.6) 가로를 늘려 줄을 줄인다.
  const lanes = (ppd: number) => {
    const X = (d: number) => (d - d0) * ppd;
    const p = new Map<string, Pose>(), g: Guide[] = [];
    let y = 0;
    for (const type of TYPE_ORDER) {
      const list = dated.filter((n) => n.type === type).sort(byTypeDate);
      if (!list.length) continue;
      // 줄 수 상한 — 같은 날 몰린 기록(한꺼번에 적은 변경이력 등)은 줄을 늘리지 않고 그 줄 끝 바로 오른쪽에 이어 붙인다
      const s = type === 'task' ? 0.7 : 0.8, rowH = type === 'task' ? 18 : 22, maxRows = type === 'task' ? 16 : 6, rows: number[] = [];
      for (const n of list) {
        const r0 = badgeR(n.links.length) * s;
        const span = type === 'task' && n.start != null && n.end != null;
        const hw = span ? Math.max(0, (X(n.end!) - X(n.start!)) / 2) : 0;
        let x = span ? (X(n.start!) + X(n.end!)) / 2 : X(dateOf(n)!);
        const half = Math.max(hw, r0), lo = x - half - 3;
        let r = rows.findIndex((e) => e < lo);
        if (r < 0 && rows.length < maxRows) { r = rows.length; rows.push(-Infinity); }
        if (r < 0) { r = rows.indexOf(Math.min(...rows)); x = rows[r] + half + 3; }
        rows[r] = x + half + 3;
        p.set(n.id, { x, y: y + r * rowH, s, hw });
      }
      const h = Math.max(1, rows.length) * rowH;
      g.push({ t: 'band', x: -16, y: y - rowH / 2 - 6, w: X(d1) + 32, h: h + 12 }, { t: 'chip', x: -70, y, label: o.text.type[type], sub: String(list.length) });
      y += h + 30;
    }
    return { p, g, y, X, W: X(d1) };
  };
  let ppd = Math.max(2.2, Math.min(16, 1100 / (d1 - d0)));
  let run = lanes(ppd);
  for (let i = 0; i < 6 && run.y > run.W * 0.6 && ppd < 60; i++) {
    const next = lanes(ppd * 1.6);
    if (next.y > run.y * 0.9) break;          // 넓혀도 줄지 않으면(같은 날 몰림) 그만
    ppd *= 1.6; run = next;
  }
  const { X } = run;
  // 줄 끝에 이어 붙인 기록이 기간 끝을 넘으면 띠·경계를 그만큼 넓힌다
  let W = run.W;
  for (const v of run.p.values()) W = Math.max(W, v.x + (v.hw ?? 0) + 12);
  for (const g of run.g) if (g.t === 'band') g.w = W + 32;
  const y = run.y;
  for (const [k, v] of run.p) pos.set(k, v);
  guides.push(...run.g);
  const top = -40;
  for (let d = d0; d <= d1; d++) {
    const dt = new Date(d * 86_400_000);
    if (dt.getUTCDate() === 1) guides.push({ t: 'tick', x: X(d), y0: top, y1: y - 20, label: o.text.month(d) });
  }
  guides.push({ t: 'today', x: X(o.today), y0: top - 14, y1: y - 20 }, { t: 'chip', x: X(o.today), y: top - 22, label: o.text.today, accent: true });
  if (undated.length) {
    const r = sunR(undated.length), cx = W + 90 + r, cy = r + 10;
    sunflower(undated.sort(byTypeDate).map((n) => n.id), cx, cy, SP, pos);
    groups.push({ id: 'undated', label: o.text.undated, sub: String(undated.length), ids: undated.map((n) => n.id), faint: true });
  }
  return { lens: 'time', center: null, pos, groups, guides, bounds: boundsOf(pos, 60, [{ x: -130, y: top - 40 }, { x: W + 20, y: y }]) };
}

/** 기록의 사람들 — 작업·이슈 = 담당, 회의 = 참석자. */
export function peopleOf(n: MapNode): string[] {
  return n.type === 'task' || n.type === 'issue' || n.type === 'meeting' ? parseAssigneeTokens(n.assignee) : [];
}

function layoutPeople(m: MapModel, o: LensOpts): LensLayout {
  const pos = new Map<string, Pose>(), groups: LensGroup[] = [], guides: Guide[] = [];
  const all = [...m.nodes.values()];
  const owned = all.filter((n) => n.type === 'task' || n.type === 'issue');
  const count = new Map<string, number>();
  for (const n of owned) { const p = peopleOf(n)[0]; if (p) count.set(p, (count.get(p) ?? 0) + 1); }
  const ranked = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([p]) => p);
  const top = ranked.slice(0, 10), topSet = new Set(top), OTHERS = '\u0000others';
  const bucket = new Map<string, MapNode[]>();
  const noOwner: MapNode[] = [], noPerson: MapNode[] = [];
  for (const n of owned) {
    const p = peopleOf(n)[0];
    if (!p) { noOwner.push(n); continue; }
    const k = topSet.has(p) ? p : OTHERS;
    if (!bucket.has(k)) bucket.set(k, []);
    bucket.get(k)!.push(n);
  }
  const keys = [...top.filter((p) => bucket.has(p)), ...(bucket.has(OTHERS) ? [OTHERS] : [])];
  const maxR = Math.max(60, ...keys.map((k) => sunR(bucket.get(k)!.length)));
  const R = Math.max(240, (keys.length * (2 * maxR + 60)) / (2 * Math.PI));
  const C = new Map<string, Pt>();
  keys.forEach((k, i) => {
    const a = -Math.PI / 2 + (Math.PI * 2 * i) / keys.length, c = keys.length === 1 ? { x: 0, y: 0 } : { x: R * 1.3 * Math.cos(a), y: R * Math.sin(a) };
    C.set(k, c);
    const list = bucket.get(k)!.sort((x, y) => statusRank(x, o) - statusRank(y, o) || byTypeDate(x, y));
    sunflower(list.map((n) => n.id), c.x, c.y, SP, pos);
    const attn = list.filter((n) => statusGroup(badgeState(n, o.today, o.blocked)) === 'attn').length;
    groups.push({ id: `p:${k}`, label: k === OTHERS ? o.text.others : k, sub: attn ? `${o.text.status.attn} ${attn}` : String(list.length), ids: list.map((n) => n.id), hot: attn >= 3 });
  });
  // 회의: 참석자 무리들의 가운데로 끌려간다
  const used: Pt[] = [];
  for (const n of all.filter((x) => x.type === 'meeting').sort(byTypeDate)) {
    const cs = peopleOf(n).map((p) => C.get(topSet.has(p) ? p : OTHERS)).filter((c): c is Pt => !!c);
    if (!cs.length) { noPerson.push(n); continue; }
    let x = cs.reduce((s, c) => s + c.x, 0) / cs.length, y = cs.reduce((s, c) => s + c.y, 0) / cs.length;
    for (let i = 0; i < 400 && used.some((u) => Math.hypot(u.x - x, u.y - y) < 22); i++) { const a = i * GA, r = 6 + i * 1.5; x += r * Math.cos(a) * 0.15; y += r * Math.sin(a) * 0.15 + 2; }
    used.push({ x, y });
    pos.set(n.id, { x, y });
    for (const c of new Set(cs)) guides.push({ t: 'tether', a: { x, y }, b: c });
  }
  for (const n of all) if (n.type === 'change' || n.type === 'doc') noPerson.push(n);
  const b0 = boundsOf(pos, 0);
  let cy = b0.y;
  for (const [id, label, list] of [['noOwner', o.text.noOwner, noOwner], ['noPerson', o.text.noPerson, noPerson]] as const) {
    if (!list.length) continue;
    const r = sunR(list.length), cx = b0.x + b0.w + r + 90;
    cy += r + 40;
    sunflower([...list].sort(byTypeDate).map((n) => n.id), cx, cy, SP, pos);
    groups.push({ id, label, sub: String(list.length), ids: list.map((n) => n.id), faint: true });
    cy += r + 40;
  }
  return { lens: 'people', center: null, pos, groups, guides, bounds: boundsOf(pos, 70) };
}

const GROUP_ORDER: StatusGroup[] = ['attn', 'active', 'plan', 'end', 'none'];
const statusRank = (n: MapNode, o: LensOpts) => GROUP_ORDER.indexOf(statusGroup(badgeState(n, o.today, o.blocked)));

function layoutStatus(m: MapModel, o: LensOpts): LensLayout {
  const pos = new Map<string, Pose>(), groups: LensGroup[] = [];
  const all = [...m.nodes.values()];
  let x = 0, prevR = 0;
  for (const g of GROUP_ORDER) {
    const list = all.filter((n) => statusGroup(badgeState(n, o.today, o.blocked)) === g).sort(byTypeDate);
    if (!list.length) continue;
    const r = sunR(list.length);
    x += prevR ? prevR + r + 80 : 0;
    sunflower(list.map((n) => n.id), x, 0, SP, pos);
    groups.push({ id: g, label: o.text.status[g], sub: String(list.length), ids: list.map((n) => n.id), hot: g === 'attn', faint: g === 'none' });
    prevR = r;
  }
  return { lens: 'status', center: null, pos, groups, guides: [], bounds: boundsOf(pos, 80) };
}

/** 점들을 감싸는 볼록 껍질(윤곽 그리기용). 점이 셋 미만이면 그대로. */
export function convexHull(pts: Pt[]): Pt[] {
  if (pts.length < 3) return pts.slice();
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cr = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
