import { memo, useCallback, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import {
  boxAround, boxesOverlap, nodeLabelBox, nodeLabelText, placeGroupChips, textWidth, type Box, type ChipRequest,
} from '../../utils/projectMap/labels';
import { loopPath } from '../../utils/projectMap/layout';
import {
  badgeR, convexHull, isAlarm, progressOf, type BadgeState, type LensLayout, type Pose, type RelKind,
} from '../../utils/projectMap/lenses';
import type { MapModel, MapNode } from '../../utils/projectMap/model';
import { BADGE_ICON as ICON, iconKey } from '../../utils/projectMap/badge';
import { mix, type MapPalette } from '../../utils/projectMap/palette';

export interface LensSceneProps {
  model: MapModel;
  L: LensLayout;
  pal: MapPalette;
  color: Map<string, string>;          // 기록 id → 색(고른 색 기준)
  states: Map<string, BadgeState>;
  rel: Map<string, Map<string, RelKind>>;
  today: number;
  sel: string | null;
  path: string[];                      // Shift+클릭 경로(양 끝 포함)
  focus: Set<string> | null;           // 이 밖은 흐리게
  zoomed: boolean;                     // 충분히 확대 → 이름표를 모두
  upp: number;                         // 화면 1px 당 배치 단위(무리 이름표 자리 계산)
  moreText: (n: number) => string;
}

interface Anim { x: number; y: number; s: number; o: number; hw: number }
interface Refs { g?: SVGGElement | null; inner?: SVGGElement | null; span?: SVGLineElement | null }


type Edge = { a: string; b: string; stroke: string; w: number; dash?: string; op: number; flow?: boolean; bend: number };

/** 한 배지의 자리·크기·투명도·기간 막대를 DOM 에 직접(애니메이션 프레임마다). */
function applyPose(refs: Map<string, Refs>, id: string, a: Anim) {
  const r = refs.get(id);
  if (!r?.g) return;
  r.g.setAttribute('transform', `translate(${f1(a.x)},${f1(a.y)})`);
  r.g.style.opacity = a.o.toFixed(2);
  r.g.style.pointerEvents = a.o < 0.05 ? 'none' : '';
  r.inner?.setAttribute('transform', `scale(${a.s.toFixed(3)})`);
  if (r.span) { r.span.setAttribute('x1', f1(-a.hw)); r.span.setAttribute('x2', f1(a.hw)); }
}

/** 관계선 — 지금 배지 자리로 곡선을 다시 그린다. */
function paintEdges(el: SVGGElement | null, edges: Edge[], cur: Map<string, Anim>) {
  if (!el) return;
  let s = '';
  for (const e of edges) {
    const a = cur.get(e.a), b = cur.get(e.b);
    if (!a || !b || a.o < 0.02 || b.o < 0.02) continue;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
    s += `<path d="M${f1(a.x)},${f1(a.y)}Q${f1(mx - dy * e.bend)},${f1(my + dx * e.bend)} ${f1(b.x)},${f1(b.y)}" fill="none" stroke="${e.stroke}" stroke-width="${e.w}" stroke-linecap="round" opacity="${e.op}"${e.dash ? ` stroke-dasharray="${e.dash}"` : ''}${e.flow ? ' class="map-flow"' : ''}/>`;
  }
  el.innerHTML = s;
}

const DUR = 720;
const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const f1 = (v: number) => (Math.round(v * 10) / 10).toString();



/**
 * 렌즈 장면 — 기록 하나 = 배지 하나(아이콘 = 종류·상태, 테두리 호 = 진행, 빨간 점 = 지연·막힘·열림, 크기 = 연결 수).
 * 렌즈가 바뀌면 배지들이 새 자리로 날아간다: React 는 배지 모양만 그리고, 자리·크기·투명도는 rAF 로 DOM 속성을 직접 바꾼다
 * (수백 개를 매 프레임 다시 렌더하지 않게). 관계선도 같은 프레임에서 다시 그린다.
 */
function LensSceneImpl({ model, L, pal: C, color, states, rel, today, sel, path, focus, zoomed, upp, moreText }: LensSceneProps) {
  const refs = useRef(new Map<string, Refs>());
  const cur = useRef(new Map<string, Anim>());
  const edgeRef = useRef<SVGGElement>(null);
  const raf = useRef(0);
  const nodes = useMemo(() => [...model.nodes.values()], [model]);
  const pathSet = useMemo(() => new Set(path), [path]);

  // 목표 자리 — 자리가 없으면(이 렌즈에 안 나옴) 아래로 사라진다
  const targets = useMemo(() => {
    const B = L.bounds, out = new Map<string, Anim>();
    for (const n of nodes) {
      const p: Pose | undefined = L.pos.get(n.id);
      if (!p) { out.set(n.id, { x: B.x + B.w / 2, y: B.y + B.h + 40, s: 0.3, o: 0, hw: 0 }); continue; }
      let o = p.o ?? 1;
      if (focus && !focus.has(n.id) && !p.far && (L.lens !== 'link' || path.length)) o *= 0.25;
      out.set(n.id, { x: p.x, y: p.y, s: p.s ?? 1, o, hw: p.hw ?? 0 });
    }
    return out;
  }, [L, nodes, focus, path]);

  // 관계선: 고른 기록의 이웃, 연결 렌즈의 '한 다리 건너' 잇기, 경로
  const edges = useMemo(() => {
    const out: Edge[] = [];
    for (const g of L.guides) if (g.t === 'hop') out.push({ a: g.a, b: g.b, stroke: C.edge, w: 0.9, op: 0.55, bend: 0.12 });
    if (sel) for (const [id, k] of rel.get(sel) ?? []) out.push({ a: sel, b: id, stroke: color.get(id) ?? C.accent, w: 1.6, op: 0.75, dash: k === 'near' ? '2 4' : undefined, bend: L.lens === 'link' ? 0.06 : 0.16 });
    for (let i = 1; i < path.length; i++) {
      out.push({ a: path[i - 1], b: path[i], stroke: C.warn, w: 6, op: 0.18, bend: 0.1 });
      out.push({ a: path[i - 1], b: path[i], stroke: C.warn, w: 2.2, op: 1, dash: '6 6', flow: true, bend: 0.1 });
    }
    return out;
  }, [L, sel, rel, path, color, C]);

  // 이름표 — 작업 이름표를 먼저 정하고(고른 것·경로·연결 렌즈 표시·충분히 확대), 무리 이름표는 배지와 그 작업 이름표를 피해 자리를 고른다.
  // 그래도 무리 이름표에 덮이는 작업 이름표는 숨긴다(고른 것·경로는 남긴다).
  const { chips, labeled } = useMemo(() => {
    const wanted = new Set<string>();
    const obstacles: Box[] = [];
    const labelBox = new Map<string, Box>();
    for (const n of nodes) {
      const p = L.pos.get(n.id);
      if (!p || (p.o ?? 1) <= 0) continue;
      const s = p.s ?? 1, r = badgeR(n.links.length);
      obstacles.push(boxAround(p.x, p.y, 2 * r * s + 4, 2 * r * s + 4));
      if (!p.far && (n.id === sel || pathSet.has(n.id) || (L.lens === 'link' ? !!p.lab : false) || (zoomed && !p.sat))) {
        wanted.add(n.id);
        const b = nodeLabelBox(p.x, p.y, r, s, n.name, upp);
        labelBox.set(n.id, b);
        obstacles.push(b);
      }
    }
    const placed = placeGroupChips(groupChipRequests(L, upp), obstacles);
    const chipBoxes = groupChipRequests(L, upp).flatMap((q) => { const at = placed.get(q.id); return at ? [boxAround(at.x, at.y, q.w, q.h)] : []; });
    for (const id of [...wanted]) {
      if (id === sel || pathSet.has(id)) continue;
      const b = labelBox.get(id)!;
      if (chipBoxes.some((c) => boxesOverlap(b, c))) wanted.delete(id);
    }
    return { chips: placed, labeled: wanted };
  }, [L, nodes, sel, pathSet, zoomed, upp]);

  const edgesRef = useRef(edges);

  useLayoutEffect(() => {
    cancelAnimationFrame(raf.current);
    const from = new Map<string, Anim>();
    let first = true;
    for (const [id, t] of targets) { const c = cur.current.get(id); if (c) first = false; from.set(id, c ? { ...c } : t); }
    if (first || reduceMotion()) {
      for (const [id, t] of targets) { cur.current.set(id, { ...t }); applyPose(refs.current, id, t); }
      paintEdges(edgeRef.current, edgesRef.current, cur.current);
      return;
    }
    // 가운데(고른 기록·경계 중심)에서 가까운 배지부터 출발
    const c0 = (L.center && targets.get(L.center)) || { x: L.bounds.x + L.bounds.w / 2, y: L.bounds.y + L.bounds.h / 2 };
    const far = Math.max(1, ...[...targets.values()].map((t) => Math.hypot(t.x - c0.x, t.y - c0.y)));
    const delay = new Map([...targets].map(([id, t]) => [id, 220 * Math.min(1, Math.hypot(t.x - c0.x, t.y - c0.y) / far)]));
    const t0 = performance.now();
    const step = (now: number) => {
      let busy = false;
      for (const [id, t] of targets) {
        const a = from.get(id)!;
        let k = (now - t0 - delay.get(id)!) / DUR;
        if (k < 1) busy = true;
        k = Math.max(0, Math.min(1, k));
        k = 1 - Math.pow(1 - k, 4);
        const c = { x: a.x + (t.x - a.x) * k, y: a.y + (t.y - a.y) * k, s: a.s + (t.s - a.s) * k, o: a.o + (t.o - a.o) * k, hw: a.hw + (t.hw - a.hw) * k };
        cur.current.set(id, c);
        applyPose(refs.current, id, c);
      }
      paintEdges(edgeRef.current, edgesRef.current, cur.current);
      if (busy) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [targets]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { edgesRef.current = edges; paintEdges(edgeRef.current, edges, cur.current); }, [edges]);

  const reg = useCallback((id: string, k: keyof Refs) => (el: SVGGElement | SVGLineElement | null) => {
    let r = refs.current.get(id);
    if (!r) { r = {}; refs.current.set(id, r); }
    (r as Record<string, unknown>)[k] = el;
    if (el && k === 'g') { const a = cur.current.get(id); if (a) applyPose(refs.current, id, a); }
  }, []);

  return (
    <g>
      <Backdrop L={L} pal={C} />
      <g key={`${L.lens}:${L.center ?? ''}`} className="lens-fade">
        <Guides L={L} pal={C} moreText={moreText} chips={chips} />
      </g>
      <g ref={edgeRef} pointerEvents="none" />
      <g>
        {nodes.map((n) => {
          const p = L.pos.get(n.id), st = states.get(n.id) ?? 'none';
          const lab = labeled.has(n.id);
          return (
            <Badge key={n.id} n={n} st={st} col={color.get(n.id) ?? C.inkSoft} pal={C} today={today}
              selected={n.id === sel} inPath={pathSet.has(n.id)} lab={lab} s={p?.s ?? 1} reg={reg} />
          );
        })}
      </g>
    </g>
  );
}

/** 무리 바탕 — 구조 렌즈는 타일 지도의 단계 판, 그 밖은 점들을 둥글게 감싸는 윤곽. */
const Backdrop = memo(function Backdrop({ L, pal: C }: { L: LensLayout; pal: MapPalette }) {
  const line = mix(C.land, C.ink, 0.1);
  return (
    <g key={`${L.lens}:${L.center ?? ''}`} className="lens-fade">
      {L.groups.map((g) => {
        const stroke = g.hot ? mix(C.land, C.danger, 0.5) : line;
        if (g.loops?.length) {
          const d = g.loops.map(loopPath).join('');
          return <path key={g.id} d={d} fill={C.land} stroke={stroke} strokeWidth={1} fillRule="evenodd" strokeLinejoin="round" />;
        }
        const pts = g.ids.map((id) => L.pos.get(id)).filter((p): p is Pose => !!p && (p.o ?? 1) > 0);
        if (!pts.length) return null;
        const h = convexHull(pts), d = 'M' + h.map((p) => `${f1(p.x)},${f1(p.y)}`).join('L') + 'Z', pad = 20;
        return (
          <g key={g.id} opacity={g.faint ? 0.7 : 1}>
            <path d={d} fill={stroke} stroke={stroke} strokeWidth={pad * 2 + 2.5} strokeLinejoin="round" />
            <path d={d} fill={C.land} stroke={C.land} strokeWidth={pad * 2} strokeLinejoin="round" />
          </g>
        );
      })}
    </g>
  );
});

function Chip({ x, y, label, sub, pal: C, accent, faint, hot }: { x: number; y: number; label: string; sub?: string; pal: MapPalette; accent?: boolean; faint?: boolean; hot?: boolean }) {
  const w = textWidth(label, 12) + (sub ? textWidth(sub, 11) + 6 : 0) + 20;
  return (
    <g transform={`translate(${f1(x)},${f1(y)})`} opacity={faint ? 0.7 : 1} pointerEvents="none">
      <g className="lens-chip-i">
        <rect x={-w / 2} y={-10} width={w} height={20} rx={10} fill={accent ? C.accent : C.land} stroke={accent ? 'none' : mix(C.land, C.ink, 0.16)} strokeWidth={0.8} />
        <text y={4} textAnchor="middle" fontSize={12} fontWeight={700} fill={accent ? C.sea : C.ink}>
          {label}{sub && <tspan dx={6} fontSize={11} fontWeight={500} fill={accent ? C.sea : hot ? C.danger : C.inkSoft}>{sub}</tspan>}
        </text>
      </g>
    </g>
  );
}

const Guides = memo(function Guides({ L, pal: C, moreText, chips }: { L: LensLayout; pal: MapPalette; moreText: (n: number) => string; chips: Map<string, { x: number; y: number }> }) {
  const out: ReactElement[] = [];
  L.guides.forEach((g, i) => {
    switch (g.t) {
      case 'band': out.push(<rect key={i} x={g.x} y={g.y} width={g.w} height={g.h} rx={12} fill={C.land} opacity={0.7} />); break;
      case 'tick': out.push(
        <g key={i}><line x1={g.x} x2={g.x} y1={g.y0} y2={g.y1} stroke={C.grid} strokeDasharray="1 5" strokeLinecap="round" />
          <text x={g.x + 5} y={g.y0 - 4} fontSize={11} fill={C.inkSoft}>{g.label}</text></g>); break;
      case 'today': out.push(<line key={i} x1={g.x} x2={g.x} y1={g.y0} y2={g.y1} stroke={C.accent} strokeWidth={1.4} strokeDasharray="3 4" />); break;
      case 'orbit': out.push(<ellipse key={i} cx={g.cx} cy={g.cy} rx={g.rx} ry={g.ry} fill="none" stroke={C.edge} strokeWidth={1.3} strokeDasharray="1 6" strokeLinecap="round" opacity={g.faint ? 0.5 : 1} />); break;
      case 'tether': out.push(<line key={i} x1={g.a.x} y1={g.a.y} x2={g.b.x} y2={g.b.y} stroke={C.gold} strokeWidth={1} opacity={0.3} strokeDasharray="1 4" strokeLinecap="round" />); break;
      case 'chip': out.push(<Chip key={i} x={g.x} y={g.y} label={g.label} sub={g.sub} accent={g.accent} faint={g.faint} pal={C} />); break;
      case 'more': out.push(
        <g key={i} data-id={g.host} transform={`translate(${f1(g.x)},${f1(g.y)})`} style={{ cursor: 'pointer' }}>
          <rect x={-8} y={-5} width={16} height={10} rx={5} fill={C.land} stroke={C.edge} strokeWidth={0.6} />
          <text y={2.6} textAnchor="middle" fontSize={6.5} fontWeight={700} fill={C.ink2}>{moreText(g.n)}</text>
        </g>); break;
    }
  });
  // 무리 이름표 — 자리는 LensSceneImpl 이 배지·작업 이름표까지 피해서 미리 골라 둔다(groupChipLayout).
  for (const g of L.groups) {
    const at = chips.get(g.id);
    if (at) out.push(<Chip key={`g:${g.id}`} x={at.x} y={at.y} label={g.label} sub={g.sub} faint={g.faint} hot={g.hot} pal={C} />);
  }
  return <>{out}</>;
});

/** 무리 이름표 상자 크기·무리 범위 (이름표는 화면 px 크기라 upp 로 환산). */
function groupChipRequests(L: LensLayout, upp: number): ChipRequest[] {
  const reqs: ChipRequest[] = [];
  for (const g of L.groups) {
    const pts = g.loops?.flat() ?? g.ids.map((id) => L.pos.get(id)).filter((p): p is Pose => !!p && (p.o ?? 1) > 0);
    if (!pts.length) continue;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    reqs.push({
      id: g.id,
      w: (textWidth(g.label, 12) + (g.sub ? textWidth(g.sub, 11) + 6 : 0) + 24) * upp,
      h: 24 * upp,
      gap: (g.loops ? 4 : 22) * upp,
      area: { x0, y0, x1, y1 },
    });
  }
  return reqs;
}

interface BadgeProps {
  n: MapNode; st: BadgeState; col: string; pal: MapPalette; today: number;
  selected: boolean; inPath: boolean; lab: boolean; s: number;
  reg: (id: string, k: keyof Refs) => (el: SVGGElement | SVGLineElement | null) => void;
}

const Badge = memo(function Badge({ n, st, col, pal: C, today, selected, inPath, lab, s, reg }: BadgeProps) {
  const r = badgeR(n.links.length), task = n.type === 'task';
  const hollow = st === 'plan' && task, prog = progressOf(n, st, today), circ = 2 * Math.PI * r;
  const fill = hollow ? C.sea : mix(col, C.sea, st === 'done' || st === 'closed' ? 0.9 : 0.8);
  const stroke = task ? mix(col, C.sea, 0.6) : col;
  const icon = ICON[iconKey(n, st)];
  const disc = n.milestone
    ? <path d={`M0,${-r * 1.18}L${r * 1.18},0L0,${r * 1.18}L${-r * 1.18},0Z`} fill={fill} stroke={hollow ? col : stroke} strokeWidth={1} strokeDasharray={hollow ? '2 2.4' : undefined} strokeLinejoin="round" />
    : <circle r={r} fill={fill} stroke={hollow ? col : stroke} strokeWidth={1} strokeDasharray={hollow ? '2 2.4' : undefined} />;
  const label = nodeLabelText(n.name);
  const lw = textWidth(label, 10.5) + 14;
  return (
    <g ref={reg(n.id, 'g')} data-id={n.id} style={{ cursor: 'pointer' }}>
      {task && <line ref={reg(n.id, 'span')} y1={0} y2={0} stroke={col} strokeWidth={4} strokeLinecap="round" opacity={0.3} />}
      <g ref={reg(n.id, 'inner')} opacity={st === 'susp' ? 0.55 : undefined}>
        {selected && <circle r={r + 6} fill={C.accent} opacity={0.22} />}
        {(selected || inPath) && <circle r={r + 3.5} fill="none" stroke={inPath && !selected ? C.warn : C.accent} strokeWidth={1.6} />}
        {disc}
        {task && !n.milestone && prog > 0 && (
          <circle r={r} fill="none" stroke={col} strokeWidth={2.2} strokeLinecap="round" strokeDasharray={`${f1(prog * circ)} ${f1(circ)}`} transform="rotate(-90)" />
        )}
        {icon
          ? <path d={icon} fill="none" stroke={col} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" transform={`scale(${(r / 7.2).toFixed(2)})`} />
          : task && <circle r={Math.max(1.6, r * 0.26)} fill={col} />}
        {isAlarm(st) && <circle cx={r * 0.72} cy={-r * 0.72} r={2.6} fill={C.danger} stroke={C.sea} strokeWidth={1.4} />}
        <circle r={r + 3} fill="transparent" />
      </g>
      {lab && <g transform={`translate(0,${f1(-(r * s + 4) - 9)})`} pointerEvents="none" className="lens-label">
        <g className="lens-chip-i">
          <rect x={-lw / 2} y={-8} width={lw} height={16} rx={7} fill={C.land} stroke={mix(C.land, C.ink, 0.16)} strokeWidth={0.6} />
          <text y={3.5} textAnchor="middle" fontSize={10.5} fontWeight={550} fill={C.ink}>{label}</text>
        </g>
      </g>}
    </g>
  );
});

export const LensScene = memo(LensSceneImpl);
