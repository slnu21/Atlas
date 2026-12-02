import { memo, useId, type ReactNode } from 'react';
import { hexCellPath, hexCorner, loopPath, type MapLayout, type Pt } from '../../utils/projectMap/layout';
import { textWidth } from '../../utils/projectMap/labels';
import { doneAt, isOpenIssue, journey, lastActivity, phaseState, type MapModel, type MapNode } from '../../utils/projectMap/model';
import { mix, type MapPalette } from '../../utils/projectMap/palette';

export interface SceneText {
  now: string;                                         // '지금'
  tag: { over: string; blocked: string; milestone: string; wait: string; active: string; now: string };
}

export interface TileSceneProps {
  model: MapModel;
  layout: MapLayout;
  pal: MapPalette;
  c: number;                           // 기준 시점(일 번호, 그날 끝까지 포함)
  sel: string | null;
  focus: Set<string> | null;           // 선택+이웃 또는 검색 결과. 나머지는 흐리게
  attn: Set<string> | null;            // 주의 큐 표시가 켜졌을 때
  blocked: Set<string>;
  k: number;                           // 확대 배율
  upp: number;                         // 화면 1px 당 배치 단위
  text: SceneText;
}

type Cell = 'done' | 'over' | 'active' | 'wait' | 'plan' | 'susp';

/** c 시점의 칸 상태 — 재생(과거로 되감기)에서도 그때 모습으로. */
function cellState(m: MapModel, n: MapNode, c: number): Cell {
  if (n.status === 'Suspended') return 'susp';
  if (doneAt(n, c)) return 'done';
  if (n.end != null && n.end < Math.floor(c)) return 'over';
  if (!Number.isFinite(lastActivity(m, n.id, c))) return 'plan';
  return n.status === 'Waiting' ? 'wait' : 'active';
}

const fx = (v: number) => Math.round(v * 10) / 10;

/**
 * 타일 지도(2026-12-02, 시안 project-map-scale.html 4b) — 작업 = 둥근 육각 칸, 단계 = 그림자 진 판.
 * 선은 셋뿐: 판 사이 흐름 곡선(단계 순서), 선택 시 선후행 곡선, 주석 레일 지시선(판 아래로 지나간다).
 * 이름: 칸이 화면에서 충분히 크면 칸 안에, 아니면 판 바깥 좌우 레일에 '지금 볼 것'만.
 */
function TileSceneImpl({ model, layout: L, pal: C, c, sel, focus, attn, blocked, k, upp, text }: TileSceneProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const P = L.pos, hs = L.hs, nodes = [...model.nodes.values()];
  const tasks = nodes.filter((n) => n.type === 'task');
  const surf = C.light ? C.land : mix(C.land, C.sea, 0.15);
  const dim = (id: string) => !!focus && !focus.has(id);
  const born = (n: MapNode) => n.created == null || n.created <= c;
  const st = new Map(tasks.map((t) => [t.id, cellState(model, t, c)]));
  const { current } = journey(model, c);
  const B = L.bounds, pad = Math.max(B.w, B.h) * 2;
  const fs = 11 * upp * Math.pow(k, 0.2);
  // 칸 안 이름: 글자가 화면에서 7.5px 이상일 때만(칸이 충분히 클 때)
  const fIn = Math.min(fs, hs * 0.3), perLine = Math.floor((hs * 1.45) / (fIn * 0.98)), inCell = fIn / upp >= 7.5 && perLine >= 2;

  // 곁가지 표지: 칸 위 작은 점(열린 이슈)·말풍선(회의) — 따로 눌러 선택할 수 있다(data-id)
  const issueAt = new Map<string, { id: string; danger: boolean }>(), meetAt = new Map<string, string[]>(), satAt = new Map<string, string[]>();
  for (const n of nodes) {
    if (n.type === 'task' || !born(n) || !P.has(n.id)) continue;
    const host = tasks.find((t) => P.get(t.id) === P.get(n.id));
    if (!host) continue;
    satAt.set(host.id, [...(satAt.get(host.id) ?? []), n.id]);
    if (isOpenIssue(n)) { const danger = n.links.some((e) => e.kind === 'blocks' && e.t === host.id); if (!issueAt.get(host.id)?.danger) issueAt.set(host.id, { id: n.id, danger }); }
    if (n.type === 'meeting') meetAt.set(host.id, [...(meetAt.get(host.id) ?? []), n.id]);
  }

  const els: ReactNode[] = [], under: ReactNode[] = [], top: ReactNode[] = [], marks: ReactNode[] = [];
  const hit = Math.max(3.6, 7 * upp);   // 표지 누르는 영역(화면 7px 이상)

  // 판: 부드러운 외곽 + 그림자, 판 사이 바다색 틈, 머리카락 선
  const plates = model.phases.filter((ph) => L.loops.has(ph.id)).map((ph) => ({ ph, d: L.loops.get(ph.id)!.map(loopPath).join('') }));
  for (const p of plates) els.push(<path key={`pf${p.ph.id}`} d={p.d} fill={surf} fillRule="evenodd" filter={`url(#plate${uid})`} />);
  for (const p of plates) els.push(<path key={`pg${p.ph.id}`} d={p.d} fill="none" stroke={C.sea} strokeWidth={7} strokeLinejoin="round" />);
  for (const p of plates) els.push(<path key={`pl${p.ph.id}`} d={p.d} fill="none" stroke={C.edge} strokeWidth={0.9 * upp} opacity={0.8} />);

  // 단계 흐름: 판 가운데를 잇는 가는 곡선 + 꺾쇠 배지
  const live = model.phases.filter((ph) => L.anchors.has(ph.id) && ph.refId != null);
  for (let i = 0; i < live.length - 1; i++) {
    const a = L.anchors.get(live[i].id)!, b = L.anchors.get(live[i + 1].id)!, dx = b.x - a.x, dy = b.y - a.y;
    const q = { x: (a.x + b.x) / 2 - dy * 0.18, y: (a.y + b.y) / 2 + dx * 0.18 }, done = phaseState(model, live[i].id, c).state === 'done';
    const mx = 0.25 * a.x + 0.5 * q.x + 0.25 * b.x, my = 0.25 * a.y + 0.5 * q.y + 0.25 * b.y, ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    els.push(<path key={`fl${i}`} d={`M${fx(a.x)},${fx(a.y)} Q${fx(q.x)},${fx(q.y)} ${fx(b.x)},${fx(b.y)}`} fill="none" stroke={done ? C.ink2 : C.inkSoft}
      strokeWidth={1.3 * upp} strokeDasharray={done ? undefined : `${2 * upp} ${4 * upp}`} opacity={0.55} className="pointer-events-none" />);
    top.push(<g key={`fc${i}`} transform={`translate(${fx(mx)},${fx(my)}) rotate(${fx(ang)}) scale(${upp.toFixed(4)})`} opacity={0.85} className="pointer-events-none">
      <circle r={7} fill={C.sea} stroke={C.grid} /><path d="M-2,-3.5 L2.5,0 L-2,3.5" fill="none" stroke={C.ink2} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </g>);
  }

  // 칸
  for (const t of tasks) {
    const p = P.get(t.id);
    if (!p) continue;
    const s0 = st.get(t.id)!, d = dim(t.id);
    let fill: string, stroke = 'none', sw = 0, r = hs * 0.84;
    if (s0 === 'done') { const h = Math.exp(-(c - (t.doneDay ?? c)) / 14); fill = mix(surf, C.ok, (C.light ? 0.2 : 0.16) + 0.3 * h); }
    else if (s0 === 'over') fill = `url(#gd${uid})`;
    else if (s0 === 'active') fill = `url(#ga${uid})`;
    else if (s0 === 'wait') fill = `url(#gw${uid})`;
    else if (s0 === 'susp') { fill = mix(surf, C.sea, 0.6); stroke = C.done; sw = 0.8; r = hs * 0.78; }
    else { fill = C.light ? mix(surf, C.sea, 0.5) : mix(surf, C.sea, 0.35); stroke = C.grid; sw = 0.8; r = hs * 0.8; }
    els.push(
      <g key={t.id} data-id={t.id} opacity={d ? 0.3 : 1} style={{ cursor: 'pointer' }}>
        <path d={hexCellPath(p, r)} fill={fill} stroke={stroke} strokeWidth={sw} />
        {s0 === 'susp' && <path d={`M${p.x - 4},${p.y - 4} L${p.x + 4},${p.y + 4} M${p.x + 4},${p.y - 4} L${p.x - 4},${p.y + 4}`} stroke={C.done} strokeWidth={1.2} />}
        {t.milestone && <path d={star(p, 5.5)} fill={s0 === 'done' ? C.sea : C.gold} opacity={s0 === 'done' ? 0.55 : 1} />}
      </g>,
    );
    const iss = issueAt.get(t.id);
    if (iss && s0 !== 'done') {
      const q = hexCorner(p, 0, r * 0.82), danger = iss.danger || blocked.has(t.id);
      marks.push(
        <g key={`mi${t.id}`} data-id={iss.id} opacity={dim(t.id) && dim(iss.id) ? 0.3 : 1} style={{ cursor: 'pointer' }}>
          <circle cx={q.x} cy={q.y} r={hit} fill="transparent" />
          <circle cx={q.x} cy={q.y} r={danger ? 2.9 : 2.6} fill={danger ? C.danger : C.warn} stroke={surf} strokeWidth={1.2} />
        </g>,
      );
    }
    const ms = meetAt.get(t.id);
    if (ms) {
      const q = hexCorner(p, 3, r * 0.74), b = 3.6;   // 말풍선(칸 왼쪽 꼭짓점)
      marks.push(
        <g key={`mm${t.id}`} data-id={ms[0]} opacity={dim(t.id) && ms.every(dim) ? 0.3 : 1} style={{ cursor: 'pointer' }}>
          <circle cx={q.x} cy={q.y} r={hit} fill="transparent" />
          <path d={`M${fx(q.x - b * 0.3)},${fx(q.y + b * 0.6)} l${fx(-b * 0.55)},${fx(b * 0.65)} l${fx(b * 1.05)},${fx(-b * 0.65)}Z`} fill={sel && ms.includes(sel) ? C.accent : surf} stroke={C.ink2} strokeWidth={0.9} strokeLinejoin="round" />
          <rect x={q.x - b} y={q.y - b * 0.75} width={b * 2} height={b * 1.5} rx={b * 0.45} fill={sel && ms.includes(sel) ? C.accent : surf} stroke={C.ink2} strokeWidth={0.9} />
          {ms.length > 1
            ? <text x={q.x} y={q.y + b * 0.42} textAnchor="middle" fontSize={b * 1.15} fontWeight={800} fill={sel && ms.includes(sel) ? C.sea : C.ink2}>{ms.length}</text>
            : [-0.5, 0, 0.5].map((o) => <circle key={o} cx={q.x + o * b} cy={q.y} r={b * 0.16} fill={sel && ms.includes(sel) ? C.sea : C.ink2} />)}
        </g>,
      );
    }
    if (attn?.has(t.id) || (satAt.get(t.id) ?? []).some((id) => attn?.has(id)))
      top.push(<path key={`at${t.id}`} d={hexCellPath(p, hs * 1.05)} fill="none" stroke={C.danger} strokeWidth={1.6 * upp} className="map-pulse pointer-events-none" />);
  }

  // 선택: 테두리 + 선후행 곡선(꺾쇠), 곁가지면 연결 작업까지 점선
  const selN = sel ? model.nodes.get(sel) : null, selP = sel ? P.get(sel) : undefined;
  if (selN && selP) {
    top.push(<path key="sel" d={hexCellPath(selP, hs * 1.02)} fill="none" stroke={C.accent} strokeWidth={2 * upp} className="pointer-events-none" />);
    for (const e of selN.links) {
      const a = P.get(e.s), b = P.get(e.t);
      if (!a || !b || (a.x === b.x && a.y === b.y)) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
      top.push(<path key={`sl${e.kind}${e.s}${e.t}`} d={`M${fx(a.x)},${fx(a.y)} Q${fx(mx - dy * 0.25)},${fx(my + dx * 0.25)} ${fx(b.x)},${fx(b.y)}`} fill="none"
        stroke={e.kind === 'blocks' ? C.danger : e.kind === 'dep' ? C.ink : C.accent} strokeWidth={1.4 * upp} opacity={0.85} strokeLinecap="round"
        strokeDasharray={e.kind === 'dep' ? undefined : `${3 * upp} ${3 * upp}`} markerEnd={e.kind === 'dep' ? `url(#chev${uid})` : undefined} className="pointer-events-none" />);
    }
  }

  // 지금: 금색 이중 테두리(바깥은 맥동)
  const curP = current ? P.get(current.id) : undefined;
  if (curP) {
    top.push(<path key="now1" d={hexCellPath(curP, hs * 1.04)} fill="none" stroke={C.gold} strokeWidth={1.6} className="map-breathe pointer-events-none" />);
    top.push(<path key="now2" d={hexCellPath(curP, hs * 0.97)} fill="none" stroke={C.gold} strokeWidth={1.6} className="pointer-events-none" />);
  }

  // 단계 표지: 알약 + 진척 링
  const pills: ReactNode[] = [], pillBoxes: [number, number, number, number][] = [];
  const cellBoxes = tasks.filter((t) => P.has(t.id)).map((t) => { const p = P.get(t.id)!; return [p.x - hs * 0.87, p.y - hs, p.x + hs * 0.87, p.y + hs] as [number, number, number, number]; });
  for (const ph of live.concat(model.phases.filter((p) => p.refId == null && L.anchors.has(p.id)))) {
    const s = phaseState(model, ph.id, c), mine = tasks.filter((t) => t.phase === ph.id && P.has(t.id)).map((t) => P.get(t.id)!);
    if (!mine.length) continue;
    const a = L.anchors.get(ph.id)!, pf = 12 * upp * Math.pow(k, 0.2), w = textWidth(ph.name, pf) * 1.12 + 62 * upp, h = 22 * upp;
    // 자리 후보: 구역 위 → 아래 → 왼쪽 → 오른쪽, 칸·다른 표지와 안 겹치는 첫 자리(없으면 위로 계속 올림)
    const yTop = Math.min(...mine.map((p) => p.y)) - hs - h - 4 * upp, yBot = Math.max(...mine.map((p) => p.y)) + hs + 4 * upp;
    const hits = (x: number, y: number) => cellBoxes.some((o) => !(x + w < o[0] || x > o[2] || y + h < o[1] || y > o[3])) || pillBoxes.some((o) => !(x + w < o[0] || x > o[2] || y + h < o[1] || y > o[3]));
    // 위가 막히면 구역 한가운데에 얹는다(멀리 밀려나 어느 구역 표지인지 헷갈리지 않게) — 이때는 다른 표지만 피한다
    const pillHit = (x: number, y: number) => pillBoxes.some((o) => !(x + w < o[0] || x > o[2] || y + h < o[1] || y > o[3]));
    const x = a.x - w / 2;
    let y = !hits(x, yTop) ? yTop : !hits(x, yBot) ? yBot : a.y - h / 2;
    for (let tries = 0; tries < 8 && pillHit(x, y); tries++) y += h + 4 * upp;
    pillBoxes.push([x, y, x + w, y + h]);
    const rr = 6.5 * upp, cx = x + 14 * upp, cy = y + h / 2, circ = 2 * Math.PI * rr, col = s.state === 'done' ? C.ok : s.state === 'active' ? C.accent : C.inkSoft;
    pills.push(
      <g key={`pill${ph.id}`} className="pointer-events-none">
        <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={C.light ? C.land : mix(C.land, C.sea, 0.1)} stroke={C.grid} strokeWidth={upp} />
        <circle cx={cx} cy={cy} r={rr} fill="none" stroke={C.grid} strokeWidth={2.2 * upp} />
        <circle cx={cx} cy={cy} r={rr} fill="none" stroke={col} strokeWidth={2.2 * upp} strokeDasharray={`${(circ * s.pct) / 100} ${circ}`} transform={`rotate(-90 ${cx} ${cy})`} strokeLinecap="round" />
        <text x={x + 26 * upp} y={cy + pf * 0.36} fontSize={pf} fontWeight={700} fill={C.ink}>{ph.name}</text>
        <text x={x + w - 9 * upp} y={cy + pf * 0.34} textAnchor="end" fontSize={pf * 0.82} fill={col} style={{ fontVariantNumeric: 'tabular-nums' }}>{`${s.pct}%`}</text>
      </g>,
    );
  }

  // 이름
  const labels: ReactNode[] = [];
  const tagOf = (t: MapNode) => {
    const s0 = st.get(t.id)!;
    if (t.id === current?.id) return [text.tag.now, C.gold] as const;
    if (s0 === 'over') return [text.tag.over, C.danger] as const;
    if (blocked.has(t.id) && s0 !== 'done') return [text.tag.blocked, C.danger] as const;
    if (t.milestone && s0 !== 'done') return [text.tag.milestone, C.gold] as const;   // 끝난 마일스톤은 '지금 볼 것'이 아니다
    if (s0 === 'wait') return [text.tag.wait, C.warn] as const;
    if (s0 === 'active') return [text.tag.active, C.accent] as const;
    return null;
  };
  if (inCell) {
    for (const t of tasks) {
      const p = P.get(t.id);
      if (!p) continue;
      const s0 = st.get(t.id)!, nm = t.name, l1 = nm.slice(0, perLine), rest = nm.slice(perLine);
      const l2 = rest ? (rest.length > perLine ? rest.slice(0, Math.max(1, perLine - 1)) + '…' : rest) : '';
      const onFill = s0 === 'over' || s0 === 'active' || s0 === 'wait';
      labels.push(
        <text key={`l${t.id}`} x={p.x} y={p.y + (l2 ? -fIn * 0.2 : fIn * 0.36)} textAnchor="middle" fontSize={fIn} fontWeight={onFill ? 700 : 500}
          fill={onFill ? (C.light ? '#fff' : C.sea) : s0 === 'plan' || s0 === 'susp' ? C.inkSoft : C.ink} opacity={dim(t.id) ? 0.35 : 1} className="pointer-events-none">
          {l1}{l2 && <tspan x={p.x} dy={fIn * 1.15}>{l2}</tspan>}
        </text>,
      );
    }
  } else {
    // 주석 레일 — 지금 볼 것만(지연·막힘·진행·대기·마일스톤·지금 + 선택·검색·주의), 판 바깥 좌우로. 지시선은 판 아래로.
    const want = tasks.filter((t) => P.has(t.id) && (tagOf(t) || sel === t.id || focus?.has(t.id) || attn?.has(t.id)));
    const rank = (t: MapNode) => (sel === t.id ? 0 : focus?.has(t.id) ? 1 : attn?.has(t.id) ? 2 : st.get(t.id) === 'over' ? 3 : blocked.has(t.id) ? 4 : t.id === current?.id ? 5 : t.milestone ? 7 : 6);
    const xs = tasks.filter((t) => P.has(t.id)).map((t) => P.get(t.id)!.x), minX = Math.min(...xs), maxX = Math.max(...xs), midX = (minX + maxX) / 2;
    const gap = fs * 1.55, maxRows = Math.max(4, Math.floor(B.h / gap) - 2);
    for (const side of ['L', 'R'] as const) {
      const items = want.filter((t) => (P.get(t.id)!.x < midX) === (side === 'L')).sort((a, b) => rank(a) - rank(b)).slice(0, maxRows)
        .sort((a, b) => P.get(a.id)!.y - P.get(b.id)!.y);
      const railX = side === 'L' ? minX - hs * 3.2 : maxX + hs * 3.2;
      let lastY = -Infinity;
      for (const t of items) {
        const p = P.get(t.id)!, y = Math.max(p.y, lastY + gap), tg = tagOf(t), col = tg?.[1] ?? C.ink2;
        lastY = y;
        const elbow = side === 'L' ? railX + 10 * upp : railX - 10 * upp, nm = t.name.length > 24 ? t.name.slice(0, 23) + '…' : t.name;
        under.push(<path key={`ld${t.id}`} d={`M${fx(p.x)},${fx(p.y)} L${fx(elbow)},${fx(y)} L${fx(railX)},${fx(y)}`} fill="none" stroke={col} strokeWidth={0.9 * upp} opacity={0.5} />);
        labels.push(<circle key={`ld${t.id}`} cx={p.x} cy={p.y} r={2.4 * upp} fill="none" stroke={col} strokeWidth={1.1 * upp} className="pointer-events-none" />);
        labels.push(
          <text key={`lt${t.id}`} x={side === 'L' ? railX - 4 * upp : railX + 4 * upp} y={y + fs * 0.35} textAnchor={side === 'L' ? 'end' : 'start'} fontSize={fs}
            fill={sel === t.id ? C.accent : C.ink} fontWeight={sel === t.id ? 700 : 400} data-id={t.id} style={{ cursor: 'pointer' }}>
            {nm}{tg && <tspan fill={col} fontSize={fs * 0.82} dx={5 * upp}>{tg[0]}</tspan>}
          </text>,
        );
      }
    }
  }


  return (
    <g>
      <defs>
        <filter id={`plate${uid}`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx={0} dy={3 * upp} stdDeviation={5 * upp} floodColor="#000" floodOpacity={C.light ? 0.1 : 0.45} />
        </filter>
        {([['a', C.accent], ['d', C.danger], ['w', C.warn]] as const).map(([id, col]) => (
          <linearGradient key={id} id={`g${id}${uid}`} x1={0} y1={0} x2={0} y2={1}>
            <stop offset={0} stopColor={mix(col, C.ink, C.light ? 0 : 0.18)} /><stop offset={1} stopColor={mix(col, C.sea, C.light ? 0.1 : 0.28)} />
          </linearGradient>
        ))}
        <marker id={`chev${uid}`} viewBox="0 0 10 10" refX={5} refY={5} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
          <path d="M2,1.5 L7,5 L2,8.5" fill="none" stroke={C.ink} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>
      <rect x={B.x - pad} y={B.y - pad} width={B.w + pad * 2} height={B.h + pad * 2} fill={C.sea} />
      <g className="pointer-events-none">{under}</g>
      {els}
      {marks}
      {top}
      {pills}
      {labels}
    </g>
  );
}

/** 다섯 갈래 별 */
function star(c: Pt, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; pts.push(`${fx(c.x + rr * Math.cos(a))},${fx(c.y + rr * Math.sin(a))}`); }
  return 'M' + pts.join('L') + 'Z';
}

export const TileScene = memo(TileSceneImpl);
