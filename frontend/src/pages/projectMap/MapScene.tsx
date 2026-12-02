import { memo, useId, type ReactNode } from 'react';
import type { MapLayout } from '../../utils/projectMap/layout';
import { Labeler, textWidth } from '../../utils/projectMap/labels';
import {
  doneAt, formatDay, heat, isOpenIssue, journey, lastActivity, phaseState,
  type MapModel, type MapNode, type PhaseState,
} from '../../utils/projectMap/model';
import type { MapPalette } from '../../utils/projectMap/palette';

export interface SceneText {
  start: string;                       // '시작'
  now: string;                         // '지금'
  noLink: string;                      // '연결 없음'
  suspended: string;                   // '중단'
  resolved: string;                    // '해결'
  phaseMeta: (s: PhaseState) => string;
}

export interface MapSceneProps {
  model: MapModel;
  layout: MapLayout;
  pal: MapPalette;
  c: number;                           // 기준 시점(일 번호, 그날 끝까지 포함)
  sel: string | null;
  focus: Set<string> | null;           // 선택+이웃 또는 검색 결과. 나머지는 흐리게
  attn: Set<string> | null;            // 주의 큐 표시가 켜졌을 때
  blocked: Set<string>;
  k: number;                           // 확대 배율(의미 확대 기준)
  upp: number;                         // 화면 1px 당 SVG 단위
  text: SceneText;
}

/** 'smooth' — 점들을 지나는 Catmull-Rom 곡선. */
function smooth(pts: [number, number][]): string {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/** 부드러운 땅 모양 — 원들을 흐리게 한 뒤 알파를 세워 하나로 녹이고(goo), 가장자리에 선을 두른다. */
function Goo({ id, blur, edge, ew }: { id: string; blur: number; edge?: string; ew?: number }) {
  return (
    <filter id={id} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="b" />
      <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 30 -13" result="s" />
      {edge && <>
        <feMorphology in="s" operator="erode" radius={ew} result="i" />
        <feComposite in="s" in2="i" operator="out" result="e" />
        <feFlood floodColor={edge} />
        <feComposite in2="e" operator="in" result="ec" />
        <feMerge><feMergeNode in="s" /><feMergeNode in="ec" /></feMerge>
      </>}
    </filter>
  );
}

function MapSceneImpl({ model, layout, pal: C, c, sel, focus, attn, blocked, k, upp, text }: MapSceneProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const P = layout.pos;
  const gs = upp * Math.pow(k, 0.28);              // 기호 크기(화면 기준, 확대하면 조금만 커진다)
  const ls = upp * Math.pow(k, 0.15);              // 선 굵기
  const fs = 11 * upp * Math.pow(k, 0.2);          // 라벨 글자 크기
  const detail = k >= 2.2;                         // 크게 확대하면 날짜·담당까지
  const nodes = [...model.nodes.values()];
  const tasks = nodes.filter((n) => n.type === 'task');
  const born = (n: MapNode) => n.type === 'task' || n.created == null || n.created <= c;
  const dim = (id: string) => !!focus && !focus.has(id);
  const B = layout.bounds, pad = Math.max(B.w, B.h) * 2;

  const landOf = (pid: string) => { const s = phaseState(model, pid, c).state; return s === 'done' ? C.landDone : s === 'active' ? C.landActive : C.landPlain; };
  const members = (pid: string) => nodes.filter((n) => n.phase === pid && (n.type === 'task' || (born(n) && n.links.length > 0)));

  // 지나온 길
  const { done: doneOrder, current } = journey(model, c);
  const routePts: [number, number][] = doneOrder.map((t) => { const p = P.get(t.id)!; return [p.x, p.y]; });
  if (current) { const p = P.get(current.id)!; routePts.push([p.x, p.y]); }
  const routeD = smooth(routePts);

  const L = new Labeler(2 * upp);
  const phaseLabels: ReactNode[] = [];
  for (const ph of model.phases) {
    const ps = tasks.filter((t) => t.phase === ph.id).map((t) => P.get(t.id)!);
    if (!ps.length) continue;
    const st = phaseState(model, ph.id, c);
    const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, pf = 15 * upp * Math.pow(k, 0.25);
    const top = Math.min(...ps.map((p) => p.y)) - 30 * upp * Math.pow(k, 0.25);
    const meta = text.phaseMeta(st);
    const w = Math.max(textWidth(ph.name, pf) * 1.25, textWidth(meta, pf * 0.72)) + 8 * upp;
    L.place(cx - w / 2, top + pf * 0.95, w, pf * 2.1, true);
    phaseLabels.push(
      <g key={ph.id} className="pointer-events-none">
        <text x={cx} y={top - pf * 0.2} textAnchor="middle" fontSize={pf} fontWeight={800} letterSpacing="0.05em"
          fill={C.ink2} stroke={C.sea} strokeWidth={4 * upp} paintOrder="stroke" strokeLinejoin="round">{ph.name}</text>
        <text x={cx} y={top + pf * 0.85} textAnchor="middle" fontSize={pf * 0.72} fontWeight={600}
          fill={st.state === 'done' ? C.ok : st.state === 'active' ? C.accent : C.inkSoft}
          stroke={C.sea} strokeWidth={3 * upp} paintOrder="stroke" strokeLinejoin="round" style={{ fontVariantNumeric: 'tabular-nums' }}>{meta}</text>
      </g>,
    );
  }
  if (current) { const p = P.get(current.id)!, w = textWidth(`${text.now} · ${formatDay(c)}`, 11.5 * gs); L.place(p.x - w / 2, p.y - 32 * gs, w, 26 * gs, true); }

  // 지점(기호)과 라벨 후보
  type Lbl = { id: string; x: number; xl: number; y: number; text: string; sub: string; pri: number; fill: string; soft: boolean };
  const lbls: Lbl[] = [];
  const glyphs = nodes.filter(born).map((n) => {
    const p = P.get(n.id)!, last = lastActivity(model, n.id, c), d = dim(n.id);
    let body: ReactNode, lbl: string | null = null, lcol = C.ink, soft = false, sub: string, lr = 7;
    if (n.type === 'task') {
      const s = 1 + Math.sqrt(n.weight) / 5, done = doneAt(n, c), started = done || Number.isFinite(last);
      if (n.milestone) {
        body = <><path d="M0,4 L0,-13" stroke={C.ink2} strokeWidth={1.4} /><path d="M0,-13 L11,-9 L0,-5 Z" fill={done ? C.gold : 'none'} stroke={C.gold} strokeWidth={1.3} /></>;
        lr = 12;
      } else if (n.status === 'Suspended') {
        const q = 3.2 * s;
        body = <path d={`M${-q},${-q} L${q},${q} M${q},${-q} L${-q},${q}`} stroke={C.done} strokeWidth={1.6} />;
        soft = true; lcol = C.inkSoft;
      } else if (done) {
        body = <rect x={-3.6 * s} y={-3.6 * s} width={7.2 * s} height={7.2 * s} rx={1.5} fill={C.ok} stroke={C.sea} strokeWidth={1} />;
        lcol = C.ink2;
      } else if (started) {
        const col = n.status === 'Waiting' ? C.warn : C.accent;
        body = <><circle r={6 * s} fill={C.sea} stroke={col} strokeWidth={2} /><circle r={2.6 * s} fill={col} /></>;
      } else {
        body = <circle r={4 * s} fill={C.sea} stroke={C.inkSoft} strokeWidth={1.1} strokeDasharray="2 1.5" />;
        soft = true; lcol = C.inkSoft;
      }
      if (blocked.has(n.id) && !done) body = <>{body}<path d={`M${5 * s},${-5 * s - 7} l4.5,7.5 l-9,0 Z`} fill={C.danger} stroke={C.sea} strokeWidth={0.8} /></>;
      lbl = n.name + (n.status === 'Suspended' ? ` (${text.suspended})` : '');
      lr = Math.max(lr, 7 * s);
      sub = [n.milestone ? (n.start != null ? formatDay(n.start) : '') : n.start != null && n.end != null ? `${formatDay(n.start)}–${formatDay(n.end)}` : '', n.assignee].filter(Boolean).join(' · ');
    } else if (n.type === 'issue') {
      const open = isOpenIssue(n), bl = n.links.some((e) => e.kind === 'blocks');
      if (!n.links.length) {
        body = <path d="M0,-7 L6.5,4.5 L-6.5,4.5 Z" fill="none" stroke={C.warn} strokeWidth={1.3} strokeDasharray="2.5 1.5" />;
        lbl = `${n.name} · ${text.noLink}`; lcol = C.warn; soft = true; lr = 9;
      } else if (open) {
        body = <><path d="M0,-8 L7.5,5 L-7.5,5 Z" fill={bl ? C.danger : C.warn} stroke={C.sea} strokeWidth={1} /><text y={3.5} textAnchor="middle" fontSize={9} fontWeight={800} fill={C.sea}>!</text></>;
        if (bl || k >= 1.6) lbl = n.name;
        lcol = bl ? C.danger : C.warn;
      } else {
        body = <path d="M0,-5 L4.5,3 L-4.5,3 Z" fill="none" stroke={C.done} strokeWidth={1} />;
        if (k >= 2.2) { lbl = `${n.name} (${text.resolved})`; lcol = C.inkSoft; soft = true; }
      }
      sub = n.created != null ? formatDay(n.created) : '';
    } else if (n.type === 'doc') {
      body = <><path d="M-4.5,-6 L2,-6 L5,-3 L5,6 L-4.5,6 Z" fill={C.doc} stroke={C.sea} strokeWidth={0.9} /><path d="M2,-6 L2,-3 L5,-3" fill="none" stroke={C.sea} strokeWidth={0.8} /></>;
      if (!n.links.length || k >= 1.6 || focus?.has(n.id)) { lbl = n.name + (!n.links.length ? ` · ${text.noLink}` : ''); lcol = C.doc; }
      sub = n.created != null ? formatDay(n.created) : '';
    } else if (n.type === 'meeting') {
      // 말풍선 — 연결 있는 회의는 채움, 날짜로 길 위에 놓인 회의는 테두리만
      const linked = n.links.length > 0;
      body = <><path d="M-7,-6 Q-7,-9 -4,-9 L4,-9 Q7,-9 7,-6 L7,1 Q7,4 4,4 L-1,4 L-4.5,7.5 L-4,4 Q-7,4 -7,1 Z"
        fill={linked ? C.ink2 : C.sea} stroke={C.ink2} strokeWidth={1.2} />
        {[-3, 0, 3].map((x) => <circle key={x} cx={x} cy={-2.5} r={0.95} fill={linked ? C.sea : C.ink2} />)}</>;
      if (k >= 1.6 || focus?.has(n.id) || linked) { lbl = n.name; lcol = C.ink2; soft = !linked; }
      lr = 9; sub = n.created != null ? formatDay(n.created) : '';
    } else {
      body = <><path d="M0,6 L0,-12" stroke={C.ink2} strokeWidth={1.3} /><path d="M0,-11 L10,-11 L13,-8.5 L10,-6 L0,-6 Z M0,-4 L-10,-4 L-13,-1.5 L-10,1 L0,1 Z" fill={C.gold} stroke={C.sea} strokeWidth={0.8} /></>;
      if (k >= 1.6 || focus?.has(n.id)) { lbl = n.name; lcol = C.gold; }
      lr = 14; sub = n.created != null ? formatDay(n.created) : '';
    }
    if (lbl) {
      const pri = sel === n.id ? 20 : focus?.has(n.id) ? 15 : attn?.has(n.id) ? 14
        : n.type === 'task' ? (doneAt(n, c) ? 3 : Number.isFinite(last) ? 8 : n.milestone ? 6 : 2) : n.type === 'issue' ? 7 : n.type === 'meeting' ? 5 : 4;
      lbls.push({ id: n.id, x: p.x + (lr + 3) * gs, xl: p.x - (lr + 3) * gs, y: p.y + fs * 0.35, text: lbl, sub, pri, fill: lcol, soft });
    }
    return (
      <g key={n.id} data-id={n.id} transform={`translate(${p.x},${p.y}) scale(${gs.toFixed(4)})`} opacity={d ? 0.28 : 1} style={{ cursor: 'pointer' }}>
        {attn?.has(n.id) && <circle r={15} fill="none" stroke={C.danger} strokeWidth={1.6} className="map-pulse" />}
        {sel === n.id && <circle r={14} fill="none" stroke={C.accent} strokeWidth={2} />}
        {body}
        <circle r={11} fill="transparent" />
      </g>
    );
  });

  // 기호 자리도 먼저 잡아 둔다 — 라벨이 남의 기호(특히 길 위 회의 말풍선)를 덮지 않게
  for (const n of nodes) if (born(n)) { const p = P.get(n.id)!, r = 4.5 * gs; L.place(p.x - r, p.y + r, 2 * r, 2 * r, true); }
  const lh = fs * (detail ? 2.15 : 1), dy = detail ? fs * 1.15 : 0;
  const labelEls: ReactNode[] = [];
  for (const l of lbls.sort((a, b) => b.pri - a.pri)) {
    const w = Math.max(textWidth(l.text, fs), detail ? textWidth(l.sub, fs * 0.82) : 0);
    const x = L.placeBeside(l.x, l.xl, l.y + dy, w, lh, l.pri >= 15);
    if (x == null) continue;
    labelEls.push(
      <text key={l.id} x={x} y={l.y} fontSize={fs} fill={l.fill} opacity={(dim(l.id) ? 0.3 : 1) * (l.soft ? 0.82 : 1)}
        stroke={C.sea} strokeWidth={3 * upp} paintOrder="stroke" strokeLinejoin="round" className="pointer-events-none">
        {l.text}
        {detail && l.sub && <tspan x={x} dy={fs * 1.15} fontSize={fs * 0.82} fill={C.inkSoft}>{l.sub}</tspan>}
      </text>,
    );
  }

  const nf = 10.5 * upp * Math.pow(k, 0.2);
  const every = k >= 2 ? 1 : 4;
  return (
    <g>
      <defs>
        <Goo id={`shoal${uid}`} blur={16} />
        <Goo id={`land${uid}`} blur={14} edge={C.edge} ew={1.2} />
        <Goo id={`hill${uid}`} blur={8} edge={C.hillTop} ew={0.8} />
        <filter id={`fog${uid}`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={13} /></filter>
        <pattern id={`dots${uid}`} width={24} height={24} patternUnits="userSpaceOnUse"><circle cx={12} cy={12} r={0.9} fill={C.grid} /></pattern>
      </defs>
      <rect x={B.x - pad} y={B.y - pad} width={B.w + pad * 2} height={B.h + pad * 2} fill={C.sea} />
      <rect x={B.x - pad} y={B.y - pad} width={B.w + pad * 2} height={B.h + pad * 2} fill={`url(#dots${uid})`} />
      {model.phases.map((ph) => (
        <g key={ph.id} filter={`url(#shoal${uid})`} opacity={0.7}>
          {members(ph.id).map((n) => { const p = P.get(n.id)!; return <circle key={n.id} cx={p.x} cy={p.y} r={n.type === 'task' ? 70 : 42} fill={C.shoal} />; })}
        </g>
      ))}
      {model.phases.map((ph) => (
        <g key={ph.id} filter={`url(#land${uid})`}>
          {members(ph.id).map((n) => { const p = P.get(n.id)!; return <circle key={n.id} cx={p.x} cy={p.y} r={n.type === 'task' ? 46 : 28} fill={landOf(ph.id)} />; })}
        </g>
      ))}
      <g filter={`url(#land${uid})`}>
        {nodes.filter((n) => born(n) && !n.links.length && n.type !== 'task' && n.type !== 'meeting').map((n) => { const p = P.get(n.id)!; return <circle key={n.id} cx={p.x} cy={p.y} r={20} fill={C.landPlain} />; })}
      </g>
      {([[0.2, C.hill, 14, 24], [0.5, C.hill2, 7, 16]] as const).map(([min, col, base, kk]) => (
        <g key={min} filter={`url(#hill${uid})`}>
          {tasks.map((t) => { const h = heat(model, t.id, c); if (h <= min) return null; const p = P.get(t.id)!; return <circle key={t.id} cx={p.x} cy={p.y} r={base + kk * h} fill={col} />; })}
        </g>
      ))}
      <g filter={`url(#fog${uid})`} opacity={C.light ? 0.72 : 0.62}>
        {tasks.filter((t) => !doneAt(t, c) && !Number.isFinite(lastActivity(model, t.id, c))).map((t) => { const p = P.get(t.id)!; return <circle key={t.id} cx={p.x} cy={p.y} r={34} fill={C.fog} />; })}
      </g>
      {phaseLabels}
      {model.edges.filter((e) => e.kind === 'dep').map((e) => {
        const p = P.get(e.s)!, q = P.get(e.t)!, mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, dx = q.x - p.x, dy2 = q.y - p.y;
        const d = `M${p.x},${p.y} Q${mx - dy2 * 0.14},${my + dx * 0.14} ${q.x},${q.y}`;
        const hl = !!sel && (e.s === sel || e.t === sel);
        const walked = doneAt(model.nodes.get(e.s)!, c) && doneAt(model.nodes.get(e.t)!, c);
        const o = sel ? (hl ? 1 : 0.15) : 1;
        return (
          <g key={`${e.s}>${e.t}`} className="pointer-events-none">
            <path d={d} fill="none" stroke={C.sea} strokeWidth={(hl ? 5 : 3.4) * ls} opacity={0.55 * o} />
            <path d={d} fill="none" stroke={hl ? C.accent : walked ? C.roadWalked : C.road} strokeWidth={(hl ? 2 : 1.1) * ls}
              strokeDasharray={walked || hl ? undefined : `${4 * ls} ${3 * ls}`} opacity={(walked ? 0.75 : 0.55) * o} />
          </g>
        );
      })}
      {/* 길 위 회의 → 그날 지나던 길 지점과 가는 점선(선택했을 때만) */}
      {sel && model.nodes.get(sel)!.trail && (() => {
        const tr = model.nodes.get(sel)!.trail!, p = P.get(sel)!;
        return [tr.a, tr.b].filter((x): x is string => !!x).map((o) => { const q = P.get(o)!; return (
          <line key={o} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={C.route} strokeWidth={1.2 * ls} strokeDasharray={`${2 * ls} ${3 * ls}`} opacity={0.8} className="pointer-events-none" />); });
      })()}
      {sel && model.nodes.get(sel)!.links.filter((e) => e.kind !== 'dep').map((e) => {
        const p = P.get(e.s)!, q = P.get(e.t)!;
        return <line key={`${e.kind}${e.s}${e.t}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={e.kind === 'blocks' ? C.danger : C.accent}
          strokeWidth={1.4 * ls} strokeDasharray={`${3 * ls} ${3 * ls}`} opacity={0.85} className="pointer-events-none" />;
      })}
      {routePts.length > 1 && <g className="pointer-events-none">
        <path d={routeD} fill="none" stroke={C.sea} strokeWidth={6 * ls} strokeLinecap="round" opacity={sel ? 0.2 : 0.5} />
        <path d={routeD} fill="none" stroke={C.route} strokeWidth={2.4 * ls} strokeDasharray={`${0.5 * ls} ${6 * ls}`} strokeLinecap="round" opacity={sel ? 0.35 : 0.95} />
      </g>}
      {doneOrder.length > 0 && (() => { const p = P.get(doneOrder[0].id)!; return (
        <text x={p.x - 10 * upp} y={p.y + 22 * gs} textAnchor="middle" fontSize={nf} fontWeight={600} fill={C.route} stroke={C.sea} strokeWidth={3 * upp} paintOrder="stroke" className="pointer-events-none">
          {`${text.start} ${formatDay(doneOrder[0].doneDay!)}`}
        </text>); })()}
      {doneOrder.map((t, i) => {
        if (i === 0 || i % every !== every - 1) return null;
        const p = P.get(t.id)!;
        return <text key={t.id} x={p.x - 8 * gs} y={p.y - 9 * gs} textAnchor="end" fontSize={nf} fontWeight={600} fill={C.route}
          stroke={C.sea} strokeWidth={3 * upp} paintOrder="stroke" className="pointer-events-none">{formatDay(t.doneDay!)}</text>;
      })}
      {glyphs}
      {labelEls}
      {current && (() => { const p = P.get(current.id)!; return (
        <g transform={`translate(${p.x},${p.y - 9 * gs}) scale(${gs.toFixed(4)})`} className="pointer-events-none">
          <path d="M0,0 C-7,-9 -8,-18 0,-20 C8,-18 7,-9 0,0 Z" fill={C.route} stroke={C.sea} strokeWidth={1.2} />
          <circle cy={-13} r={3} fill={C.sea} />
          <text y={-25} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={C.route} stroke={C.sea} strokeWidth={3} paintOrder="stroke">{`${text.now} · ${formatDay(c)}`}</text>
        </g>); })()}
    </g>
  );
}

export const MapScene = memo(MapSceneImpl);
