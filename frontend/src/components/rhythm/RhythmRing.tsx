// 연륜 시계 — 동심원 하나 = 하루, 각도 = 활동 시각(24시간) 또는 요일, 점 하나 = 한 사람의 10분 활동 칸.
// 음영 = 야간(22~06시) 또는 주말. 순수 계산은 utils/workRhythm.ts. 색은 테마 토큰만.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RHYTHM_KIND_COLOR, type RhythmPoint } from '../../utils/workRhythm';
import { formatDay } from '../../utils/projectMap/model';
import { ZoomButton } from '../ui';

export type RhythmMode = 'hour' | 'dow';
export type RhythmCenter = 'start' | 'end';

interface Props {
  points: RhythmPoint[];
  from: number;
  to: number;
  mode: RhythmMode;
  center: RhythmCenter;
  size?: number;
  centerLabel: string;
  /** 있으면 오른쪽 위 '크게 보기' 버튼 + 그림 클릭으로 연다(점에는 클릭 동작이 없다). */
  onZoom?: () => void;
}

const TAU = Math.PI * 2;
const polar = (r: number, a: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)];
function sector(r0: number, r1: number, a0: number, a1: number): string {
  const L = a1 - a0 > Math.PI ? 1 : 0;
  const [ax, ay] = polar(r1, a0), [bx, by] = polar(r1, a1), [cx, cy] = polar(r0, a1), [dx, dy] = polar(r0, a0);
  return `M${ax},${ay} A${r1},${r1} 0 ${L} 1 ${bx},${by} L${cx},${cy} A${r0},${r0} 0 ${L} 0 ${dx},${dy} Z`;
}
// 같은 칸에 겹치는 점을 조금 흩뜨린다(결정적 — 다시 그려도 같은 자리).
const jitter = (i: number) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;

export function RhythmRing({ points, from, to, mode, center, size = 280, centerLabel, onZoom }: Props) {
  const { t } = useTranslation();
  const [tip, setTip] = useState<{ x: number; y: number; i: number } | null>(null);
  const R0 = 26, R1 = 128, span = Math.max(1, to - from + 1);
  const rOf = (d: number) => (center === 'start' ? R0 + ((d - from) / span) * (R1 - R0) : R0 + ((to + 1 - d) / span) * (R1 - R0));
  const ah = (h: number) => (h / 24) * TAU - Math.PI / 2;
  const ad = (d: number) => (d / 7) * TAU - Math.PI / 2;
  const aOf = (p: RhythmPoint) => (mode === 'hour' ? ah(p.hour) : ad(p.weekday + p.hour / 24));
  const weekdays = t('retrospective:rhythm.weekdays').split(',');

  const dots = useMemo(() => points
    .filter((p) => p.day >= from && p.day <= to)
    .map((p, i) => ({ p, xy: polar(rOf(p.day + 0.15 + jitter(i) * 0.7), aOf(p)) })),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rOf/aOf 는 from·to·mode·center 로만 정해진다
  [points, from, to, mode, center]);

  const rings: number[] = [];
  for (let d = from; d <= to + 1; d += 7) rings.push(d);

  const hovered = tip ? dots[tip.i] : null;
  return (
    <div className="relative" style={{ width: size, maxWidth: '100%' }}>
      <svg viewBox="-160 -160 320 320" className="w-full h-auto block" role="img"
        aria-label={t('retrospective:rhythm.aria', { count: dots.length })}
        style={onZoom ? { cursor: 'zoom-in' } : undefined}
        onClick={onZoom}
        onMouseMove={(e) => {
          const el = (e.target as Element).closest('[data-i]');
          setTip(el ? { x: e.clientX, y: e.clientY, i: Number(el.getAttribute('data-i')) } : null);
        }}
        onMouseLeave={() => setTip(null)}>
        {mode === 'hour'
          ? <path d={sector(R0, R1, ah(22), ah(30))} fill="var(--accent-soft)" opacity={0.7} />
          : <path d={sector(R0, R1, ad(5), ad(7))} fill="var(--accent-soft)" opacity={0.7} />}
        {rings.map((d) => <circle key={d} r={rOf(d)} fill="none" stroke="var(--border-default)" strokeWidth={0.7} />)}
        <circle r={R1} fill="none" stroke="var(--border-strong)" />
        {mode === 'hour'
          ? Array.from({ length: 8 }, (_, k) => k * 3).map((h) => {
            const [x0, y0] = polar(R0, ah(h)), [x1, y1] = polar(R1, ah(h)), [lx, ly] = polar(R1 + 14, ah(h));
            return (
              <g key={h}>
                <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--border-default)" />
                <text x={lx} y={ly + 3.5} textAnchor="middle" fontSize={9.5} fill="var(--text-muted)">{t('retrospective:rhythm.hour', { h })}</text>
              </g>
            );
          })
          : weekdays.map((w, d) => {
            const [x0, y0] = polar(R0, ad(d)), [x1, y1] = polar(R1, ad(d)), [lx, ly] = polar(R1 + 14, ad(d + 0.5));
            return (
              <g key={d}>
                <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--border-default)" />
                <text x={lx} y={ly + 3.5} textAnchor="middle" fontSize={10} fill={d >= 5 ? 'var(--text-muted)' : 'var(--text-secondary)'}>{w}</text>
              </g>
            );
          })}
        {dots.map(({ p, xy }, i) => (
          <circle key={i} data-i={i} cx={xy[0].toFixed(1)} cy={xy[1].toFixed(1)} r={hovered && tip?.i === i ? 3.4 : 2.1}
            fill={RHYTHM_KIND_COLOR[p.kind]} opacity={0.9} />
        ))}
        <text y={3.5} textAnchor="middle" fontSize={9} fill="var(--text-muted)">{centerLabel}</text>
      </svg>
      {onZoom && <ZoomButton label={t('retrospective:rhythm.zoom')} onClick={onZoom} className="absolute top-0 right-0" />}
      {tip && hovered && (
        <div className="fixed z-50 pointer-events-none px-2.5 py-1.5 rounded-md text-xs bg-surface-3 border border-strong shadow-lg text-primary"
          style={{ left: Math.min(tip.x + 14, window.innerWidth - 220), top: tip.y + 14 }}>
          <b>{t(`retrospective:rhythm.kind.${hovered.p.kind}`)}</b>
          <div className="text-muted">
            {hovered.p.actor || t('retrospective:rhythm.unknownActor')} · {formatDay(hovered.p.day)} {String(Math.floor(hovered.p.hour)).padStart(2, '0')}:{String(Math.floor((hovered.p.hour % 1) * 60)).padStart(2, '0')}
          </div>
        </div>
      )}
    </div>
  );
}
