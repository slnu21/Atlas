// 프로젝트 시계 — 대시보드 상단 히어로의 왼쪽. 데이터 모델은 utils/projectClock.ts(순수 함수).
// 한 바퀴 = 프로젝트 기간(12시 = 시작), 금색 바늘 = 오늘, 동심 트랙 = 단계, 호 = 작업,
// 가운데 = 진척(금 링)·일정 경과(회색 링), 바깥 테두리 = 회의록(●)·결정(▲)·방향 전환(△).
// 색은 전부 테마 토큰(var(--…)) — 프리셋·사용자 테마를 그대로 따른다.
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { WbsStatus } from '../../types';
import { clockAngle, type ClockMarker, type ClockModel, type ClockTask } from '../../utils/projectClock';
import { formatDay } from '../../utils/projectMap/model';
import { wbsStatusBadge } from '../../utils/statusMaps';
import { ZoomButton } from '../../components/ui';

export type ClockFocus = 'overdue' | 'soon' | 'progress' | null;

interface Props {
  model: ClockModel;
  today: number;
  progress: number | null;   // 0..1
  elapsed: number | null;    // 0..1
  dday: number | null;
  overdueIds: Set<number>;
  dueSoonIds: Set<number>;
  focus: ClockFocus;
  showMarkers: boolean;
  onOpenTask: (id: number) => void;
  onOpenMarker: (m: ClockMarker) => void;
  /** 그림 최대 너비(CSS). 기본 360px — 크게 보기 모달에서 키운다. SVG 라 글자도 함께 커진다. */
  maxWidth?: string;
  /** 있으면 오른쪽 위 '크게 보기' 버튼 + 작업·표식이 아닌 빈 곳 클릭으로 연다. */
  onZoom?: () => void;
}

const TAU = Math.PI * 2;
// SVG 좌표: 12시 = -90°. clockAngle 은 12시 = 0 이므로 여기서 돌린다.
const polar = (r: number, a: number): [number, number] => [r * Math.cos(a - Math.PI / 2), r * Math.sin(a - Math.PI / 2)];
const pt = (p: [number, number]) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
function arc(r: number, a0: number, a1: number): string {
  if (a1 - a0 >= TAU - 1e-6) a1 = a0 + TAU - 1e-4; // 한 바퀴 전체는 끝점이 겹쳐 사라진다
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${pt(polar(r, a0))} A${r},${r} 0 ${large} 1 ${pt(polar(r, a1))}`;
}
function sector(r0: number, r1: number, a0: number, a1: number): string {
  if (a1 - a0 >= TAU - 1e-6) a1 = a0 + TAU - 1e-4;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${pt(polar(r1, a0))} A${r1},${r1} 0 ${large} 1 ${pt(polar(r1, a1))} L${pt(polar(r0, a1))} A${r0},${r0} 0 ${large} 0 ${pt(polar(r0, a0))} Z`;
}

const STATUS_STROKE: Record<WbsStatus, string> = {
  Done: 'var(--success)', InProgress: 'var(--accent)', Waiting: 'var(--text-muted)', Planned: 'var(--text-muted)', Suspended: 'var(--text-done)',
};

const R_IN = 92, TW = 6, GAP = 1.5, PG = 6;

export function ProjectClock({ model, today, progress, elapsed, dday, overdueIds, dueSoonIds, focus, showMarkers, onOpenTask, onOpenMarker, maxWidth = '360px', onZoom }: Props) {
  const { t, i18n } = useTranslation();
  // 월 글자: ko '1월', en 'Jan' — 일 번호는 UTC 자정이라 UTC 로 포맷한다.
  const monthFmt = useMemo(() => new Intl.DateTimeFormat(i18n.language, { month: 'short', timeZone: 'UTC' }), [i18n.language]);
  const [hoverLinks, setHoverLinks] = useState<number[] | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);

  const A = (d: number) => clockAngle(d, model.start, model.end);
  const lw = model.rolledUp ? TW + 4 : TW;

  // 트랙 반지름
  const layout = useMemo(() => {
    const bands: { a: number; b: number }[] = [];
    let r = R_IN;
    for (const ph of model.phases) {
      const b = r + ph.lanes * (lw + GAP);
      bands.push({ a: r, b });
      r = b + PG;
    }
    return { bands, rOut: r };
  }, [model.phases, lw]);
  const RB = layout.rOut + 12;            // 테두리 안쪽 경계(눈금 바깥 끝)
  const V = RB + 34;                       // viewBox 반폭 — 표식 3층 + 월 글자

  const taskDim = (task: ClockTask) => {
    if (hoverLinks) return !hoverLinks.includes(task.id);
    if (focus === 'overdue') return !overdueIds.has(task.id);
    if (focus === 'soon') return !dueSoonIds.has(task.id);
    if (focus === 'progress') return task.status !== 'Done';
    return false;
  };

  const showTip = (e: React.MouseEvent, body: ReactNode) => setTip({ x: e.clientX, y: e.clientY, body });
  const hideTip = () => setTip(null);
  const statusLabel = (s: WbsStatus) => t(wbsStatusBadge[s].labelKey);

  // 눈금: 월 첫날(굵게+글자), 월요일(가늘게). 기간이 길면 월요일 눈금은 생략, 월 글자는 건너뛴다.
  const span = model.end - model.start + 1;
  const ticks: ReactNode[] = [];
  const months: number[] = [];
  for (let d = model.start; d <= model.end; d++) {
    const dt = new Date(d * 86_400_000);
    const first = dt.getUTCDate() === 1, mon = dt.getUTCDay() === 1;
    if (first) months.push(d);
    if (!first && !(mon && span <= 400)) continue;
    const a = A(d);
    ticks.push(<line key={`t${d}`} x1={polar(RB - (first ? 7 : 3), a)[0]} y1={polar(RB - (first ? 7 : 3), a)[1]} x2={polar(RB, a)[0]} y2={polar(RB, a)[1]}
      stroke={first ? 'var(--text-secondary)' : 'var(--border-strong)'} strokeWidth={first ? 1.4 : 0.8} />);
  }
  const monthStep = Math.max(1, Math.ceil(months.length / 12));

  const pct = progress == null ? null : Math.round(progress * 100);
  const el = elapsed == null ? null : Math.round(Math.min(1, Math.max(0, elapsed)) * 100);
  const todayA = A(Math.min(Math.max(today, model.start), model.end + 1));
  const r1 = R_IN - 16, r2 = R_IN - 23;

  const markerColor = (k: ClockMarker['kind']) => (k === 'meeting' ? 'var(--info)' : k === 'decision' ? 'var(--accent-2)' : 'var(--warning)');
  const markerKind = (k: ClockMarker['kind']) => t(`dashboard:clock.marker.${k}`);

  return (
    <div className="relative w-full mx-auto" style={{ maxWidth }}>
      <svg viewBox={`${-V} ${-V} ${V * 2} ${V * 2}`} className="w-full h-auto block" role="img"
        aria-label={t('dashboard:clock.aria', { progress: pct ?? '-', elapsed: el ?? '-' })}
        style={onZoom ? { cursor: 'zoom-in' } : undefined}
        onClick={onZoom}
        onMouseLeave={() => { hideTip(); setHoverLinks(null); }}>
        <circle r={RB + 14} fill="var(--bg-surface-2)" stroke="var(--border-strong)" />
        {/* 지나간 시간 음영 */}
        {today > model.start && (
          <path d={sector(R_IN - 3, layout.rOut - PG + 3, 0, todayA)} fill="var(--accent-soft)" opacity={0.55} />
        )}
        {ticks}
        {months.filter((_, i) => i % monthStep === 0).map((d) => {
          const [x, y] = polar(RB + 24, A(d + 3));
          return <text key={`m${d}`} x={x} y={y + 3} textAnchor="middle" fontSize={9} fill="var(--text-secondary)">{monthFmt.format(new Date(d * 86_400_000))}</text>;
        })}

        {/* 단계 트랙 */}
        {model.phases.map((ph, pi) => {
          const { a, b } = layout.bands[pi];
          return (
            <g key={ph.key}>
              <text x={-10} y={-(a + b) / 2 + 3} textAnchor="end" fontSize={8.5} fill="var(--text-muted)">
                <title>{ph.name}</title>{ph.name.length > 8 ? ph.name.slice(0, 7) + '…' : ph.name}
              </text>
              {ph.rollup && (() => {
                const R = a + lw / 2, ro = ph.rollup;
                const doneFrac = ro.total > 0 ? ro.done / ro.total : 0;
                const a0 = A(ro.start), a1 = A(ro.end + 1);
                return (
                  <g onMouseMove={(e) => showTip(e, <><b>{ph.name}</b><div className="text-muted">{formatDay(ro.start)} – {formatDay(ro.end)} · {t('dashboard:clock.rollupDone', { pct: Math.round(doneFrac * 100) })}</div></>)} onMouseLeave={hideTip}>
                    <path d={arc(R, a0, a1)} fill="none" stroke="var(--text-muted)" strokeWidth={lw} strokeLinecap="round" opacity={0.45} />
                    {doneFrac > 0 && <path d={arc(R, a0, a0 + (a1 - a0) * doneFrac)} fill="none" stroke="var(--success)" strokeWidth={lw} strokeLinecap="round" />}
                  </g>
                );
              })()}
              {ph.tasks.map((task) => {
                const R = a + task.lane * (lw + GAP) + lw / 2;
                const over = overdueIds.has(task.id);
                const dim = taskDim(task);
                const tipBody = (
                  <>
                    <b>{task.name}</b>
                    <div className="text-muted">
                      {task.milestone ? formatDay(task.start) : `${formatDay(task.start)} – ${formatDay(task.end)}`} · {statusLabel(task.status)}
                      {task.assignee ? ` · ${task.assignee}` : ''}
                      {over && <span className="text-on-danger"> · {t('dashboard:clock.late', { count: Math.max(1, today - task.end) })}</span>}
                      {!over && dueSoonIds.has(task.id) && <span className="text-on-warning"> · {t('dashboard:clock.soon')}</span>}
                    </div>
                  </>
                );
                const common = {
                  style: { cursor: 'pointer', transition: 'opacity .15s' },
                  opacity: dim ? 0.15 : undefined,
                  onClick: (e: React.MouseEvent) => { e.stopPropagation(); onOpenTask(task.id); },
                  onMouseMove: (e: React.MouseEvent) => showTip(e, tipBody),
                  onMouseLeave: hideTip,
                };
                if (task.milestone) {
                  const [x, y] = polar(R, A(task.start + 0.5));
                  return <path key={task.id} {...common} d={`M${x},${y - 5} L${x + 5},${y} L${x},${y + 5} L${x - 5},${y} Z`}
                    fill={task.status === 'Done' ? 'var(--accent-2)' : 'var(--bg-surface)'} stroke="var(--accent-2)" strokeWidth={1.4} />;
                }
                return (
                  <g key={task.id} {...common}>
                    {over && today > task.end + 1 && (
                      <path d={arc(R, A(task.end + 1), A(Math.min(today, model.end + 1)))} fill="none" stroke="var(--danger)" strokeWidth={lw - 2} strokeDasharray="2 2" />
                    )}
                    <path d={arc(R, A(task.start), A(task.end + 1))} fill="none" stroke={over ? 'var(--danger)' : STATUS_STROKE[task.status]} strokeWidth={lw}
                      strokeLinecap="round" opacity={task.status === 'Done' ? 0.5 : 1} strokeDasharray={task.status === 'Suspended' ? '2 3' : undefined} />
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* 바깥 테두리 표식 */}
        {showMarkers && model.markers.map((m) => {
          const a = A(m.day + 0.5);
          const isMeeting = m.kind === 'meeting';
          const base = isMeeting ? RB + 4 + m.stack * 7 : RB + 12 + m.stack * 7;
          const label = `${markerKind(m.kind)} · ${m.title}`;
          const enter = (e: React.MouseEvent) => { setHoverLinks(m.wbsIds); showTip(e, (
            <><b>{label}</b><div className="text-muted">{formatDay(m.day)} · {t('dashboard:clock.openHint')}</div>
              <div className="text-muted">{m.wbsIds.length ? t('dashboard:clock.linked', { count: m.wbsIds.length }) : t('dashboard:clock.noLinks')}</div></>
          )); };
          const leave = () => { setHoverLinks(null); hideTip(); };
          const props = {
            role: 'button', tabIndex: 0, 'aria-label': label, style: { cursor: 'pointer' },
            onMouseMove: enter, onMouseLeave: leave, onFocus: () => setHoverLinks(m.wbsIds), onBlur: () => setHoverLinks(null),
            onClick: (e: React.MouseEvent) => { e.stopPropagation(); onOpenMarker(m); },
            onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenMarker(m); } },
          };
          if (isMeeting) {
            const [x, y] = polar(base, a);
            return <circle key={`${m.kind}-${m.refId}`} {...props} cx={x} cy={y} r={3} fill={markerColor(m.kind)} stroke="var(--bg-surface-2)" strokeWidth={1} />;
          }
          // ▲ 꼭짓점이 안쪽(작업 쪽)을 가리킨다. 방향 전환은 속이 빈 삼각형.
          const p0 = polar(base - 3.5, a), p1 = polar(base + 3.5, a - 0.035), p2 = polar(base + 3.5, a + 0.035);
          return <path key={`${m.kind}-${m.refId}`} {...props} d={`M${pt(p0)} L${pt(p1)} L${pt(p2)} Z`}
            fill={m.kind === 'change' ? 'var(--bg-surface-2)' : markerColor(m.kind)} stroke={markerColor(m.kind)} strokeWidth={m.kind === 'change' ? 1.3 : 0.6} />;
        })}

        {/* 가운데 판: 진척(금)·경과(회색) 링 + 숫자 */}
        <circle r={R_IN - 8} fill="var(--bg-surface)" stroke="var(--border-default)" />
        <circle r={r1} fill="none" stroke="var(--bg-surface-3)" strokeWidth={5} />
        <circle r={r2} fill="none" stroke="var(--bg-surface-3)" strokeWidth={3} />
        {pct != null && pct > 0 && <path d={arc(r1, 0, (pct / 100) * TAU)} fill="none" stroke="var(--accent-2)" strokeWidth={5} strokeLinecap="round" opacity={focus && focus !== 'progress' ? 0.3 : 1} />}
        {el != null && el > 0 && <path d={arc(r2, 0, (el / 100) * TAU)} fill="none" stroke="var(--text-muted)" strokeWidth={3} strokeLinecap="round" opacity={focus && focus !== 'progress' ? 0.3 : 1} />}
        <text y={-4} textAnchor="middle" fontSize={28} fontWeight={650} fill="var(--text-primary)">{pct == null ? '-' : `${pct}%`}</text>
        <text y={12} textAnchor="middle" fontSize={9} fill="var(--text-muted)">{t('dashboard:clock.center', { elapsed: el ?? '-' })}</text>
        {dday != null && (
          <text y={30} textAnchor="middle" fontSize={11} fontWeight={600} fill={dday < 0 ? 'var(--text-on-danger)' : dday < 7 ? 'var(--text-on-warning)' : 'var(--text-on-success)'}>
            {dday < 0 ? `D+${-dday}` : `D-${dday}`}
          </text>
        )}

        {/* 오늘 바늘 */}
        <line x1={polar(R_IN - 8, todayA)[0]} y1={polar(R_IN - 8, todayA)[1]} x2={polar(RB + 6, todayA)[0]} y2={polar(RB + 6, todayA)[1]}
          stroke="var(--accent-2)" strokeWidth={2} strokeLinecap="round" pointerEvents="none" />
        <circle cx={polar(RB + 6, todayA)[0]} cy={polar(RB + 6, todayA)[1]} r={3} fill="var(--accent-2)"
          onMouseMove={(e) => showTip(e, <b>{t('dashboard:clock.today', { date: formatDay(today) })}</b>)} onMouseLeave={hideTip} />
      </svg>
      {onZoom && <ZoomButton label={t('dashboard:clock.zoom')} onClick={onZoom} className="absolute top-0 right-0" />}
      {tip && (
        <div className="fixed z-50 pointer-events-none px-2.5 py-1.5 rounded-md text-xs bg-surface-3 border border-strong shadow-lg max-w-[260px] text-primary"
          style={{ left: Math.min(tip.x + 14, window.innerWidth - 270), top: tip.y + 14 }}>
          {tip.body}
        </div>
      )}
    </div>
  );
}
