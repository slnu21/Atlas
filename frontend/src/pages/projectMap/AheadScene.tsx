import { memo, useId, type ReactNode } from 'react';
import type { MapLayout } from '../../utils/projectMap/layout';
import { Labeler, textWidth } from '../../utils/projectMap/labels';
import { isOpenTask, phaseState, type MapModel, type MapNode } from '../../utils/projectMap/model';
import { mix, type MapPalette } from '../../utils/projectMap/palette';

export interface AheadText {
  overdue: (days: number) => string;   // 'N일 지연'
  dday: (days: number) => string;      // 'D-N'
  scale: [string, string, string, string];   // 오늘 마감 / 7일 / 30일 / 90일+
  title: string;
}

export interface AheadSceneProps {
  model: MapModel;
  layout: MapLayout;
  pal: MapPalette;
  now: number;                 // 기준일(오늘 + N일 뒤)
  today: number;
  tilt: number;                // 0 = 지도 그대로, 1 = 완전히 기운 모습(전환 애니메이션)
  sel: string | null;
  focus: Set<string> | null;
  blocked: Set<string>;
  who: (n: MapNode) => boolean;
  upp: number;
  text: AheadText;
}

type Urg = 'over' | 'wk' | 'mo' | 'far';

/**
 * 다가오는 것 — 같은 지도를 비스듬히 내려다보고, 마감이 가까운 열린 작업일수록 땅에서 떠올라 화면 앞으로 다가온다.
 * 좌표는 지도와 같은 공간(배치 좌표)을 쓰므로 tilt 0 이면 지도와 같은 자리 → 전환이 끊기지 않는다.
 */
function AheadSceneImpl({ model, layout, pal: C, now, today, tilt, sel, focus, blocked, who, upp, text }: AheadSceneProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const B = layout.bounds, cx0 = B.x + B.w / 2, cy0 = B.y + B.h / 2, u = Math.max(B.w, B.h) / 800;
  const th = (62 * tilt * Math.PI) / 180, ct = Math.cos(th), sn = Math.sin(th), D = 1050;
  // 정규 공간(±400)에서 원근 투영 → 배치 좌표로 되돌림
  const proj = (x: number, y: number, z: number): [number, number, number] => {
    const X = (x - cx0) / u, Y = (y - cy0) / u;
    const yc = Y * ct - z * sn, zc = Y * sn + z * ct, s = D / (D - zc);
    return [cx0 + X * s * (1 + 0.12 * tilt) * u, cy0 + (yc * s + 95 * tilt) * u, s];
  };
  const P = layout.pos, ZMAX = 250 * tilt, nodes = [...model.nodes.values()];
  const OC: Record<Urg, string> = { over: C.danger, wk: C.gold, mo: C.accent, far: C.done };
  const pad = Math.max(B.w, B.h) * 2;

  const [, hy] = proj(cx0, cy0 - 420 * u, 0);
  const corners = [proj(cx0 - 520 * u, cy0 - 420 * u, 0), proj(cx0 + 520 * u, cy0 - 420 * u, 0), proj(cx0 + 520 * u, cy0 + 420 * u, 0), proj(cx0 - 520 * u, cy0 + 420 * u, 0)];
  const grid: ReactNode[] = [];
  for (let v = -500; v <= 500; v += 100) { const a = proj(cx0 + v * u, cy0 - 420 * u, 0), b = proj(cx0 + v * u, cy0 + 420 * u, 0); grid.push(<line key={`v${v}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={C.grid} strokeWidth={upp} />); }
  for (let v = -400; v <= 400; v += 100) { const a = proj(cx0 - 520 * u, cy0 + v * u, 0), b = proj(cx0 + 520 * u, cy0 + v * u, 0); grid.push(<line key={`h${v}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={C.grid} strokeWidth={upp} />); }

  const landOf = (pid: string) => { const s = phaseState(model, pid, today + 0.999).state; return s === 'done' ? C.landDone : s === 'active' ? C.landActive : C.landPlain; };

  // 열린 작업 + 앞으로의 회의(오늘 이후 날짜). 지난 회의는 떠오르지 않는다.
  const items = nodes.filter((n) => P.has(n.id) && (isOpenTask(n) || (n.type === 'meeting' && n.end != null && n.end >= Math.floor(now))) && who(n)).map((n) => {
    const q = P.get(n.id)!;
    const dl = n.end != null ? n.end - now : null;
    const uu = dl == null ? 0 : dl < 0 ? 1 : Math.max(0, 1 - Math.sqrt(Math.min(dl, 90) / 90));
    const z = uu * ZMAX;
    const yOff = (z * 0.75) * u;
    const urg: Urg = dl == null ? 'far' : dl < 0 && n.type !== 'meeting' ? 'over' : dl <= 7 ? 'wk' : dl <= 30 ? 'mo' : 'far';
    return { n, dl, uu, z, top: proj(q.x, q.y + yOff, z), base: proj(q.x, q.y, 0), urg };
  }).sort((a, b) => a.top[2] - b.top[2]);

  const L = new Labeler(2 * upp), labels: ReactNode[] = [];
  for (const it of [...items].sort((a, b) => Number(b.n.id === sel) - Number(a.n.id === sel) || b.uu - a.uu)) {
    if (!(it.dl != null && it.dl <= 45) && it.n.id !== sel) continue;
    const fs = Math.max(10, Math.min(16, 10 + it.uu * 7)) * upp, tag = it.dl! < 0 ? text.overdue(-it.dl!) : text.dday(it.dl!);
    const R = (it.n.milestone ? 6 : 4 + Math.sqrt(it.n.weight) * 1.4) * it.top[2] * (1 + it.uu * 1.3) * u;
    const w = textWidth(`${it.n.name}  ${tag}`, fs), y = it.top[1] + fs * 0.35;
    const x = L.placeBeside(it.top[0] + R + 6 * upp, it.top[0] - R - 6 * upp, y, w, fs, it.n.id === sel);
    if (x == null) continue;
    const dim = !!focus && !focus.has(it.n.id);
    labels.push(
      <g key={it.n.id} className={it.uu > 0.3 ? 'map-bob' : undefined} style={{ animationDelay: `${(it.n.refId % 7) * 0.3}s` }} opacity={dim ? 0.15 : 1}>
        <text x={x} y={y} fontSize={fs} fontWeight={it.uu > 0.6 ? 700 : 500} fill={C.ink} stroke={C.sea} strokeWidth={3 * upp} paintOrder="stroke" strokeLinejoin="round" className="pointer-events-none">
          {it.n.name}{'  '}<tspan fill={it.dl! < 0 ? C.danger : OC[it.urg]} fontWeight={800}>{tag}</tspan>
        </text>
      </g>,
    );
  }

  const ax = cx0 - 470 * u, zOf = (d: number) => (1 - Math.sqrt(Math.min(d, 90) / 90)) * ZMAX;
  const a0 = proj(ax, cy0 + 380 * u, 0), a1 = proj(ax, cy0 + 380 * u + ZMAX * 0.75 * u, ZMAX);

  return (
    <g>
      <defs>
        <linearGradient id={`sky${uid}`} x1={0} y1={0} x2={0} y2={1}><stop offset="0" stopColor={C.sky} /><stop offset="1" stopColor={C.sea} /></linearGradient>
        <radialGradient id={`hz${uid}`}><stop offset="0" stopColor={C.accent} stopOpacity={(C.light ? 0.16 : 0.22) * tilt} /><stop offset="1" stopColor={C.accent} stopOpacity={0} /></radialGradient>
        <filter id={`land${uid}`} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation={10 * u} result="b" />
          <feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 30 -13" result="s" />
          <feMorphology in="s" operator="erode" radius={1.2 * u} result="i" /><feComposite in="s" in2="i" operator="out" result="e" />
          <feFlood floodColor={C.edge} /><feComposite in2="e" operator="in" result="ec" />
          <feMerge><feMergeNode in="s" /><feMergeNode in="ec" /></feMerge>
        </filter>
        <filter id={`glow${uid}`} x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation={6 * u} result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        {(Object.keys(OC) as Urg[]).map((k) => (
          <radialGradient key={k} id={`orb${k}${uid}`} cx="50%" cy="50%" fx="35%" fy="32%" r="60%">
            <stop offset="0" stopColor={mix(OC[k], '#ffffff', 0.62)} /><stop offset=".45" stopColor={OC[k]} /><stop offset="1" stopColor={OC[k]} stopOpacity={0.85} />
          </radialGradient>
        ))}
      </defs>
      <rect x={B.x - pad} y={B.y - pad} width={B.w + pad * 2} height={B.h + pad * 2} fill={`url(#sky${uid})`} />
      <ellipse cx={cx0} cy={hy} rx={900 * u} ry={120 * u} fill={`url(#hz${uid})`} />
      <path d={`M${corners.map((p) => `${p[0]},${p[1]}`).join(' L')} Z`} fill={C.sea} />
      <g className="pointer-events-none">{grid}</g>
      {model.phases.map((ph) => (
        <g key={ph.id} filter={`url(#land${uid})`}>
          {nodes.filter((n) => n.phase === ph.id && n.type === 'task' && P.has(n.id)).map((n) => {
            const q = P.get(n.id)!, [x, y, s] = proj(q.x, q.y, 0), R = 22 * s;   // 타일 간격(≈24)에 맞춘 땅 반지름
            return <ellipse key={n.id} cx={x} cy={y} rx={R * (1 + 0.12 * tilt)} ry={R * ct * (1 + 0.1 * tilt)} fill={landOf(ph.id)} />;
          })}
        </g>
      ))}
      {model.phases.map((ph) => {
        const ts = nodes.filter((n) => n.type === 'task' && n.phase === ph.id);
        if (!ts.length) return null;
        const mx = ts.reduce((s, n) => s + P.get(n.id)!.x, 0) / ts.length, my = Math.min(...ts.map((n) => P.get(n.id)!.y));
        const [lx, ly, s] = proj(mx, my - 30 * u, 0);
        return <text key={ph.id} x={lx} y={ly} textAnchor="middle" fontSize={14 * s * upp} fontWeight={800} letterSpacing="0.05em" fill={C.ink2} opacity={0.85}
          stroke={C.sea} strokeWidth={3 * upp} paintOrder="stroke" className="pointer-events-none">{ph.name}</text>;
      })}
      {model.edges.filter((e) => e.kind === 'dep' && P.has(e.s) && P.has(e.t)).map((e) => {
        const a = P.get(e.s)!, b = P.get(e.t)!, [x1, y1] = proj(a.x, a.y, 0), [x2, y2] = proj(b.x, b.y, 0);
        return <line key={`${e.s}>${e.t}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={C.road} strokeWidth={upp} strokeDasharray={`${4 * upp} ${3 * upp}`} opacity={0.5} className="pointer-events-none" />;
      })}
      {nodes.filter((n) => n.type === 'task' && !isOpenTask(n) && P.has(n.id)).map((n) => {
        const q = P.get(n.id)!, [x, y, s] = proj(q.x, q.y, 0);
        return <rect key={n.id} data-id={n.id} x={x - 2.5 * s * u} y={y - 1.6 * s * u} width={5 * s * u} height={3.2 * s * u} fill={C.ok} opacity={0.55} />;
      })}
      {items.map(({ n, uu, z, top, base, urg }) => {
        const [bx, by, bs] = base, [tx, ty, ts] = top, col = OC[urg], dim = !!focus && !focus.has(n.id);
        const R = (n.milestone ? 6 : 4 + Math.sqrt(n.weight) * 1.4) * ts * (1 + uu * 1.3) * u;
        let trail: ReactNode = null;
        if (uu > 0.15) {
          const q = P.get(n.id)!, back = proj(q.x, q.y + (z * 0.75 - 90) * u, z + 70 * tilt);
          const r0 = (4 + uu * 9) * ts * u, ang = Math.atan2(back[1] - ty, back[0] - tx), px = Math.cos(ang + Math.PI / 2) * r0 * 0.8, py = Math.sin(ang + Math.PI / 2) * r0 * 0.8;
          trail = (
            <>
              <defs><linearGradient id={`tr${n.refId}${uid}`} gradientUnits="userSpaceOnUse" x1={tx} y1={ty} x2={back[0]} y2={back[1]}><stop offset="0" stopColor={col} stopOpacity={0.55} /><stop offset="1" stopColor={col} stopOpacity={0} /></linearGradient></defs>
              <path d={`M${tx + px},${ty + py} L${back[0]},${back[1]} L${tx - px},${ty - py} Z`} fill={`url(#tr${n.refId}${uid})`} />
            </>
          );
        }
        return (
          <g key={n.id} opacity={dim ? 0.12 : 1}>
            <ellipse cx={bx} cy={by} rx={(8 + uu * 10) * bs * u} ry={(8 + uu * 10) * bs * u * ct} fill={C.light ? C.ink : '#000'} opacity={(C.light ? 0.08 : 0.14) + uu * 0.22} />
            <line x1={bx} y1={by} x2={tx} y2={ty} stroke={col} strokeWidth={upp} strokeDasharray={`${2 * upp} ${3 * upp}`} opacity={0.55} />
            {trail}
            <g data-id={n.id} style={{ cursor: 'pointer' }}>
              <g className={uu > 0.3 ? 'map-bob' : undefined} style={{ animationDelay: `${(n.refId % 7) * 0.3}s` }}>
                {urg === 'over' && <circle cx={tx} cy={ty} r={R + 4 * upp} fill="none" stroke={C.danger} strokeWidth={1.5 * upp} className="map-pulse" />}
                {n.type === 'meeting'
                  ? <rect x={tx - R * 1.15} y={ty - R * 0.85} width={R * 2.3} height={R * 1.7} rx={R * 0.5} fill={C.sea} stroke={`url(#orb${urg}${uid})`} strokeWidth={Math.max(1.5 * upp, R * 0.32)} />
                  : n.milestone
                  ? <path d={`M${tx},${ty - R * 1.3} L${tx + R * 1.3},${ty} L${tx},${ty + R * 1.3} L${tx - R * 1.3},${ty} Z`} fill={`url(#orb${urg}${uid})`} filter={uu > 0.3 ? `url(#glow${uid})` : undefined} />
                  : <circle cx={tx} cy={ty} r={R} fill={`url(#orb${urg}${uid})`} filter={uu > 0.3 ? `url(#glow${uid})` : undefined} stroke={sel === n.id ? C.ink : 'none'} strokeWidth={1.5 * upp} />}
                {blocked.has(n.id) && <path d={`M${tx + R * 0.7},${ty - R - 9 * upp} l${6 * upp},${10 * upp} l${-12 * upp},0 Z`} fill={C.danger} stroke={C.sea} strokeWidth={0.8 * upp} />}
                <circle cx={tx} cy={ty} r={Math.max(R + 4 * upp, 9 * upp)} fill="transparent" />
              </g>
            </g>
          </g>
        );
      })}
      {labels}
      <g opacity={tilt} className="pointer-events-none">
        <line x1={a0[0]} y1={a0[1]} x2={a1[0]} y2={a1[1]} stroke={C.inkSoft} strokeWidth={upp} />
        {([0, 7, 30, 90] as const).map((d, i) => {
          const z = zOf(d), p = proj(ax, cy0 + 380 * u + z * 0.75 * u, z);
          return <g key={d}><line x1={p[0] - 4 * upp} y1={p[1]} x2={p[0] + 4 * upp} y2={p[1]} stroke={C.inkSoft} strokeWidth={upp} />
            <text x={p[0] + 8 * upp} y={p[1] + 4 * upp} fontSize={11 * upp} fontWeight={600} fill={C.inkSoft}>{text.scale[i]}</text></g>;
        })}
        <text x={cx0} y={B.y + 95 * upp} textAnchor="middle" fontSize={17 * upp} fontWeight={700} letterSpacing="0.12em" fill={C.ink}>{text.title}</text>
      </g>
    </g>
  );
}

export const AheadScene = memo(AheadSceneImpl);
