// 프로젝트 맵(GitHub #4, 4-2) — 타일 지도. 작업 = 육각 칸, 단계 = 맞닿은 칸들의 판(2026-12-02 규모 비교 시안에서 사용자 선택).
// 두 번째 모드 '다가오는 것' 은 같은 지도를 기울여 마감이 가까운 일이 떠올라 다가오게 한다.
// 색은 전부 앱 테마 토큰(utils/projectMap/palette), 배치는 결정적 힘 배치(utils/projectMap/layout).
// 시안: docs/mockups/project-map-concepts.html (사용자 결정 2026-12-02).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronLeft, ChevronRight, Maximize2, Minus, Network, Pause, Play, Plus, Search, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Spinner } from '../components/ui';
import { useCurrentProject } from '../hooks/useCurrentProject';
import { wbsApi } from '../api/wbs';
import { wbsDependenciesApi } from '../api/wbsDependencies';
import { issuesApi } from '../api/issues';
import { issueWbsLinksApi } from '../api/issueWbsLinks';
import { devInfoApi } from '../api/devinfo';
import { wbsDevInfoLinksApi } from '../api/wbsDevInfoLinks';
import { changeLogsApi } from '../api/changelogs';
import { meetingsApi } from '../api/meetings';
import { activityApi } from '../api/activity';
import { resourcesApi } from '../api/resources';
import { loadSettings } from '../store/settings';
import { hasAssignee } from '../utils/assigneeTokens';
import type { ChangeLog, DevInfoItem, Issue, Meeting, WbsItem } from '../types';
import {
  attentionItems, blockedTasks, buildModel, formatDay, meetingsOn, neighbors, searchNodes, todayDay,
  type AttentionItem, type MapModel, type MapNode, type MapInput,
} from '../utils/projectMap/model';
import { computeLayout } from '../utils/projectMap/layout';
import { MapNodePanel, type PanelSelection } from './projectMap/MapNodePanel';
import { TileScene, type SceneText } from './projectMap/TileScene';
import { AheadScene, type AheadText } from './projectMap/AheadScene';
import { MapMinimap } from './projectMap/MapMinimap';
import { useMapZoom } from './projectMap/useMapZoom';
import { useMapPalette } from './projectMap/useMapPalette';

type Loaded = { input: Omit<MapInput, 'ungroupedName'>; wbsFlat: WbsItem[]; issues: Issue[]; docs: DevInfoItem[]; changes: ChangeLog[]; meetings: Meeting[]; myName: string | null };
type Mode = 'map' | 'ahead';

const flatten = (items: WbsItem[]): WbsItem[] => items.flatMap((it) => [it, ...flatten(it.children ?? [])]);
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function ProjectMapPage() {
  const { projectId } = useParams();
  const pid = Number(projectId);
  const { t } = useTranslation();
  const project = useCurrentProject();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setData(null); setError(null);
    const myId = loadSettings().myResourceId ?? null;
    Promise.all([
      wbsApi.getByProject(pid), wbsDependenciesApi.byProject(pid), issuesApi.getByProject(pid), issueWbsLinksApi.byProject(pid),
      devInfoApi.getByProject(pid), wbsDevInfoLinksApi.byProject(pid), changeLogsApi.getByProject(pid),
      activityApi.getPulse(pid).catch(() => []),                          // 활동 기록이 없어도 지도는 그린다(fail-soft)
      meetingsApi.getByProject(pid).catch(() => [] as Meeting[]),         // 회의록도 곁가지 — 실패해도 지도는 그린다
      myId != null ? resourcesApi.getById(myId).then((r) => r.name).catch(() => null) : Promise.resolve(null),
    ]).then(([wbs, deps, issues, issueLinks, docs, docLinks, changes, pulse, meetings, myName]) => {
      if (!alive) return;
      setData({ input: { wbs, deps, issues, issueLinks, docs, docLinks, changes, pulse, meetings }, wbsFlat: flatten(wbs), issues, docs, changes, meetings, myName });
    }).catch(() => { if (alive) setError(t('map:loadFailed')); });
    return () => { alive = false; };
  }, [pid, t]);

  if (error) return <div className="p-6 text-sm text-on-danger">{error}</div>;
  if (!data) return <div className="p-6"><Spinner label={t('common:loading')} /></div>;
  return (
    <div className="p-6 h-full flex flex-col gap-3">
      <PageHeader icon={<Network size={18} />} breadcrumb={project?.name} title={t('map:title')} />
      <MapBody key={pid} pid={pid} data={data} />
    </div>
  );
}

function MapBody({ pid, data }: { pid: number; data: Loaded }) {
  const { t } = useTranslation();
  const model = useMemo(() => buildModel({ ...data.input, ungroupedName: t('map:ungrouped') }), [data, t]);
  const layout = useMemo(() => computeLayout(model), [model]);
  const pal = useMapPalette();
  const today = useMemo(() => todayDay(), []);
  const svgRef = useRef<SVGSVGElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const zoom = useMapZoom(svgRef, layout.bounds);

  const [mode, setMode] = useState<Mode>('map');
  const [tilt, setTilt] = useState(0);
  const [cursor, setCursor] = useState(today);
  const [ahead, setAhead] = useState(0);
  const [playing, setPlaying] = useState<null | 'time' | 'ahead'>(null);
  const [who, setWho] = useState<'all' | 'mine'>('all');
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [attnOn, setAttnOn] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; id: string } | null>(null);

  const minDay = useMemo(() => {
    let m = today;
    for (const n of model.nodes.values()) for (const d of [n.start, n.created, model.pulse.get(n.id)?.[0]]) if (d != null && d < m) m = Math.floor(d);
    return Math.max(m, today - 730);
  }, [model, today]);

  const attn = useMemo(() => attentionItems(model, today), [model, today]);
  const attnSet = useMemo(() => (attnOn ? new Set(attn.map((a) => a.id)) : null), [attnOn, attn]);
  const blocked = useMemo(() => blockedTasks(model), [model]);
  const matches = useMemo(() => (q.trim() ? new Set(searchNodes(model, q)) : null), [model, q]);
  const focus = useMemo(() => (sel ? new Set([sel, ...neighbors(model, sel)]) : matches), [sel, matches, model]);

  // 재생: 지도 = 과거부터 오늘까지, 다가오는 것 = 오늘부터 60일 뒤까지
  useEffect(() => {
    if (!playing) return;
    const span = today - minDay, step = reduceMotion() ? Math.max(7, Math.ceil(span / 12)) : Math.max(1, Math.ceil(span / 120));
    const id = setInterval(() => {
      if (playing === 'time') setCursor((c) => { const n = Math.min(today, c + step); if (n >= today) setPlaying(null); return n; });
      else setAhead((a) => { const n = Math.min(60, a + (reduceMotion() ? 7 : 1)); if (n >= 60) setPlaying(null); return n; });
    }, playing === 'time' ? 90 : 110);
    return () => clearInterval(id);
  }, [playing, today, minDay]);

  const togglePlay = (kind: 'time' | 'ahead') => {
    if (playing === kind) { setPlaying(null); return; }
    if (kind === 'time' && cursor >= today) setCursor(minDay);
    if (kind === 'ahead' && ahead >= 60) setAhead(0);
    setPlaying(kind);
  };

  // 지도 ↔ 다가오는 것: 같은 지도가 기울었다 펴진다
  const tiltAnim = useRef(0);
  const switchMode = useCallback((to: Mode) => {
    if (to === mode) return;
    cancelAnimationFrame(tiltAnim.current);
    setPlaying(null);
    const from = to === 'ahead' ? 0 : 1, target = to === 'ahead' ? 1 : 0;
    if (to === 'ahead') setMode('ahead');
    if (reduceMotion()) { setTilt(target); setMode(to); return; }
    const t0 = performance.now(), dur = 650, ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
    const step = (ts: number) => {
      const u = Math.min(1, (ts - t0) / dur);
      setTilt(from + (target - from) * ease(u));
      if (u < 1) tiltAnim.current = requestAnimationFrame(step); else setMode(to);
    };
    tiltAnim.current = requestAnimationFrame(step);
  }, [mode]);
  useEffect(() => () => cancelAnimationFrame(tiltAnim.current), []);

  const goTo = useCallback((id: string) => {
    setSel(id);
    const p = layout.pos.get(id);
    if (p && mode === 'map') zoom.reveal(p.x, p.y);
  }, [layout, mode, zoom]);

  const stepAttn = useCallback((d: number) => {
    if (!attn.length) return;
    setAttnOn(true);
    const i = attn.findIndex((a) => a.id === sel);
    goTo(attn[i < 0 ? (d > 0 ? 0 : attn.length - 1) : (i + d + attn.length) % attn.length].id);
  }, [attn, sel, goTo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'Escape') { if (sel) setSel(null); else if (q) setQ(''); }
      else if (e.key === '[' || e.key === ']') { e.preventDefault(); stepAttn(e.key === ']' ? 1 : -1); }
      else if (e.key === '+' || e.key === '=') zoom.zoomBy(1.4);
      else if (e.key === '-') zoom.zoomBy(1 / 1.4);
      else if (e.key === '0' || e.key === 'f' || e.key === 'F') zoom.fit();
      else if (e.key === 'v' || e.key === 'V') switchMode(mode === 'map' ? 'ahead' : 'map');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, q, stepAttn, zoom, switchMode, mode]);

  const selection = useMemo<PanelSelection | null>(() => {
    const n = sel ? model.nodes.get(sel) : null;
    if (!n) return null;
    if (n.type === 'task') { const e = data.wbsFlat.find((w) => w.id === n.refId); return e ? { kind: 'wbs', entity: e } : null; }
    if (n.type === 'issue') { const e = data.issues.find((i) => i.id === n.refId); return e ? { kind: 'issue', entity: e } : null; }
    if (n.type === 'doc') { const e = data.docs.find((d) => d.id === n.refId); return e ? { kind: 'dev', entity: e } : null; }
    if (n.type === 'meeting') { const e = data.meetings.find((x) => x.id === n.refId); return e ? { kind: 'meeting', entity: e } : null; }
    const e = data.changes.find((c) => c.id === n.refId);
    return e ? { kind: 'change', entity: e } : null;
  }, [sel, model, data]);

  const reasonText = useCallback((a: AttentionItem) => t(`map:reason.${a.reason}`, { n: a.days }), [t]);

  const sceneText = useMemo<SceneText>(() => ({
    now: t('map:scene.now'),
    tag: { over: t('map:tag.over'), blocked: t('map:tag.blocked'), milestone: t('map:tag.milestone'), wait: t('map:tag.wait'), active: t('map:tag.active'), now: t('map:tag.now') },
  }), [t]);
  const aheadText = useMemo<AheadText>(() => ({
    overdue: (n) => t('map:ahead.overdue', { n }), dday: (n) => t('map:ahead.dday', { n }),
    scale: [t('map:ahead.scale0'), t('map:ahead.scale7'), t('map:ahead.scale30'), t('map:ahead.scale90')],
    title: ahead ? t('map:ahead.titleLater', { date: formatDay(today + ahead), n: ahead }) : t('map:ahead.titleNow'),
  }), [t, ahead, today]);
  const whoFn = useMemo(() => (n: MapNode) => who === 'all' || (!!data.myName && hasAssignee(n.assignee, data.myName)), [who, data.myName]);

  const onSvgClick = (e: React.MouseEvent) => {
    if (zoom.wasDrag()) return;
    const el = (e.target as Element).closest('[data-id]');
    const id = el?.getAttribute('data-id') ?? null;
    setSel((s) => (id && s !== id ? id : null));
  };
  const onSvgMove = (e: React.MouseEvent) => {
    const el = (e.target as Element).closest('[data-id]');
    const id = el?.getAttribute('data-id');
    setTip(id && !zoom.panning ? { x: e.clientX, y: e.clientY, id } : null);
  };

  const showMap = mode === 'map' && tilt === 0;
  // 칸이 없는(어느 작업에도 이어지지 않은) 기록 — 지도 대신 범례 줄에 숫자로
  const lone = useMemo(() => {
    const n = { change: 0, issue: 0, doc: 0, meeting: 0 };
    for (const x of model.nodes.values()) if (x.type !== 'task' && !layout.pos.has(x.id) && (x.created == null || x.created <= cursor + 0.999)) n[x.type === 'issue' ? 'issue' : x.type === 'doc' ? 'doc' : x.type === 'meeting' ? 'meeting' : 'change']++;
    return n.change + n.issue + n.doc + n.meeting ? n : null;
  }, [model, layout, cursor]);
  const tasks = useMemo(() => [...model.nodes.values()].filter((n) => n.type === 'task').length, [model]);

  return (
    <div className="flex-1 relative bg-surface border border-default rounded-lg overflow-hidden min-h-0" style={{ background: pal.sea }}>
      <svg
        ref={svgRef}
        viewBox={zoom.viewBox}
        preserveAspectRatio="xMidYMid meet"
        className="absolute inset-0 w-full h-full select-none"
        style={{ ...zoom.style, cursor: zoom.panning ? 'grabbing' : 'grab', touchAction: 'none' }}
        onPointerDown={zoom.handlers.onPointerDown}
        onDoubleClick={zoom.handlers.onDoubleClick}
        onClick={onSvgClick}
        onMouseMove={onSvgMove}
        onMouseLeave={() => setTip(null)}
        role="img"
        aria-label={t('map:title')}
      >
        {showMap ? (
          <TileScene model={model} layout={layout} pal={pal} c={cursor + 0.999} sel={sel} focus={focus} attn={attnSet} blocked={blocked}
            k={zoom.kSettled} upp={zoom.uppSettled} text={sceneText} />
        ) : (
          <AheadScene model={model} layout={layout} pal={pal} now={today + ahead} today={today} tilt={tilt} sel={sel} focus={focus}
            blocked={blocked} who={whoFn} upp={zoom.uppSettled} text={aheadText} />
        )}
      </svg>

      {tasks === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-sm text-muted">{t('map:empty')}</div>
      )}

      {/* 도구 줄 */}
      <div className="absolute left-3 top-3 right-3 flex flex-wrap items-center gap-2 pointer-events-none z-10">
        <Group label={t('map:modeLabel')}>
          <Chip on={mode === 'map'} onClick={() => switchMode('map')} title={t('map:modeTitle.map')}>{t('map:mode.map')}</Chip>
          <Chip on={mode === 'ahead'} onClick={() => switchMode('ahead')} title={t('map:modeTitle.ahead')}>{t('map:mode.ahead')}</Chip>
        </Group>
        {mode === 'map' ? (
          <Group>
            <Chip on={playing === 'time'} onClick={() => togglePlay('time')} title={t('map:replayTitle')} aria-label={playing === 'time' ? t('map:stop') : t('map:replay')}>
              {playing === 'time' ? <Pause size={12} /> : <Play size={12} />}
            </Chip>
            <input type="range" min={minDay} max={today} value={cursor} onChange={(e) => { setPlaying(null); setCursor(Number(e.target.value)); }}
              aria-label={t('map:cursorAria')} className="w-44 accent-[var(--accent-2)]" />
            <span className="text-xs text-secondary tabular-nums min-w-[64px]">{formatDay(cursor)}{cursor === today ? ` (${t('map:today')})` : ''}</span>
          </Group>
        ) : (
          <>
            <Group>
              <Chip on={playing === 'ahead'} onClick={() => togglePlay('ahead')} title={t('map:playAheadTitle')} aria-label={playing === 'ahead' ? t('map:stop') : t('map:playAhead')}>
                {playing === 'ahead' ? <Pause size={12} /> : <Play size={12} />}
              </Chip>
              <input type="range" min={0} max={60} value={ahead} onChange={(e) => { setPlaying(null); setAhead(Number(e.target.value)); }}
                aria-label={t('map:aheadAria')} className="w-40 accent-[var(--accent-2)]" />
              <span className="text-xs text-secondary tabular-nums min-w-[86px]">{ahead ? t('map:aheadDays', { date: formatDay(today + ahead), n: ahead }) : t('map:today')}</span>
            </Group>
            {data.myName && (
              <Group label={t('map:who')}>
                <Chip on={who === 'all'} onClick={() => setWho('all')}>{t('map:whoAll')}</Chip>
                <Chip on={who === 'mine'} onClick={() => setWho('mine')}>{t('map:whoMine')}</Chip>
              </Group>
            )}
          </>
        )}
        <div className="pointer-events-auto flex items-center gap-1 rounded-full map-glass border border-default pl-2.5 pr-1 h-8">
          <Search size={13} className="text-muted" />
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('map:searchPlaceholder')} aria-label={t('map:searchAria')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { const m = searchNodes(model, q)[0]; if (m) goTo(m); }
              else if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur(); }
            }}
            className="bg-transparent outline-none text-xs text-primary w-36 placeholder:text-muted" />
          {q && <button onClick={() => setQ('')} className="p-1 rounded-full text-muted hover:text-primary" aria-label={t('map:clearSearch')}><X size={12} /></button>}
          {matches && <span className="text-[11px] text-muted tabular-nums pr-1">{matches.size}</span>}
        </div>
        <Group>
          <Chip on={attnOn} danger onClick={() => setAttnOn((v) => !v)} title={t('map:attnTitle')}>
            <AlertTriangle size={12} /> {t('map:attention', { n: attn.length })}
          </Chip>
          <Chip onClick={() => stepAttn(-1)} title={t('map:attnPrev')} aria-label={t('map:attnPrev')} disabled={!attn.length}><ChevronLeft size={13} /></Chip>
          <Chip onClick={() => stepAttn(1)} title={t('map:attnNext')} aria-label={t('map:attnNext')} disabled={!attn.length}><ChevronRight size={13} /></Chip>
        </Group>
      </div>

      {/* 범례 */}
      <div className="absolute left-3 bottom-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted map-glass border border-default rounded-lg px-2.5 py-1.5 max-w-[calc(100%-220px)] pointer-events-none z-10">
        {(showMap ? [
          [pal.ok, t('map:legend.done'), 2], [pal.accent, t('map:legend.active'), 2], [pal.danger, t('map:legend.overdue'), 2], ['transparent', t('map:legend.planned'), -1],
          [pal.warn, t('map:legend.issueDot'), 99], [pal.ink2, t('map:legend.meetingRing'), -2], [pal.gold, t('map:legend.now'), -3],
        ] as const : [
          [pal.danger, t('map:legend.over'), 99], [pal.gold, t('map:legend.week'), 99], [pal.accent, t('map:legend.month'), 99], [pal.done, t('map:legend.later'), 99], [pal.ink2, t('map:legend.meetingAhead'), 3],
        ] as const).map(([c, label, r]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <i className="inline-block w-2.5 h-2.5" style={{ background: r < 0 ? 'transparent' : c, borderRadius: r === 99 || r === -2 ? 999 : r < 0 ? 2 : r,
              border: r === -1 ? `1px solid ${pal.grid}` : r === -2 ? `1.5px solid ${c}` : r === -3 ? `2px solid ${c}` : undefined }} />
            {label}
          </span>
        ))}
        {showMap && lone && <span className="text-secondary">· {t('map:scene.lone', lone)}</span>}
      </div>

      {/* 확대·축소 */}
      <div className="absolute right-3 bottom-3 z-10 flex flex-col items-center gap-0.5 rounded-lg border border-default bg-surface shadow-lg p-0.5">
        <ZoomBtn onClick={() => zoom.zoomBy(1.4)} label={t('map:zoomIn')}><Plus size={15} /></ZoomBtn>
        <span className="text-[10px] text-muted tabular-nums py-0.5">{Math.round(zoom.k * 100)}%</span>
        <ZoomBtn onClick={() => zoom.zoomBy(1 / 1.4)} label={t('map:zoomOut')}><Minus size={15} /></ZoomBtn>
        <ZoomBtn onClick={zoom.fit} label={t('map:fitTitle')}><Maximize2 size={13} /></ZoomBtn>
      </div>
      {zoom.k > 1.05 && showMap && (
        <MapMinimap model={model} layout={layout} pal={pal} view={zoom.box} sel={sel} label={t('map:minimap')} onJump={(x, y) => zoom.flyTo(x, y, zoom.k)} />
      )}

      {tip && !selection && <Tip tip={tip} model={model} today={today} attn={attn} reasonText={reasonText} t={t} />}

      <MapNodePanel selection={selection} projectId={pid} onClose={() => setSel(null)}
        extra={sel ? <LinksBlock model={model} id={sel} attn={attn.find((a) => a.id === sel)} reasonText={reasonText} onGo={goTo} /> : null} />
    </div>
  );
}

function Group({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="pointer-events-auto flex items-center gap-1 rounded-full map-glass border border-default p-0.5 h-8">
      {label && <span className="text-[11px] text-muted px-1.5">{label}</span>}
      {children}
    </div>
  );
}

function Chip({ on, danger, children, ...rest }: { on?: boolean; danger?: boolean; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={`inline-flex items-center gap-1 h-6 px-2.5 rounded-full text-xs border transition-colors disabled:opacity-40
        ${on ? 'bg-surface-3 text-primary border-strong font-semibold' : 'border-transparent text-secondary hover:text-primary hover:bg-surface-2'}
        ${danger ? 'text-on-danger' : ''}`}
      aria-pressed={on}
    >
      {children}
    </button>
  );
}

function ZoomBtn({ onClick, label, children }: { onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} className="w-8 h-7 flex items-center justify-center rounded-md text-secondary hover:text-primary hover:bg-surface-2">
      {children}
    </button>
  );
}

function Tip({ tip, model, today, attn, reasonText, t }: {
  tip: { x: number; y: number; id: string }; model: MapModel; today: number; attn: AttentionItem[];
  reasonText: (a: AttentionItem) => string; t: (k: string, o?: Record<string, unknown>) => string;
}) {
  const n = model.nodes.get(tip.id);
  if (!n) return null;
  const a = attn.find((x) => x.id === n.id);
  const meta: string[] = [t(`map:type.${n.type}`)];
  if (n.type === 'task') {
    meta.push(t(`status:wbs.${n.status}`, { defaultValue: n.status }));
    if (n.start != null && n.end != null) meta.push(n.milestone ? formatDay(n.end) : `${formatDay(n.start)}–${formatDay(n.end)}`);
    else meta.push(t('map:undated'));
    if (n.end != null && n.status !== 'Done' && n.status !== 'Suspended' && n.end >= today) meta.push(t('map:ahead.dday', { n: n.end - today }));
    if (n.assignee) meta.push(n.assignee);
  } else if (n.type === 'issue') meta.push(t(`status:issue.${n.issueStatus}`, { defaultValue: n.issueStatus }));
  else if (n.type === 'meeting') {
    if (n.created != null) meta.push(formatDay(n.created));
    if (n.created != null && n.created > today) meta.push(t('map:ahead.dday', { n: n.created - today }));
    if (n.assignee) meta.push(n.assignee);
  }
  else if (n.created != null) meta.push(formatDay(n.created));
  const left = Math.min(tip.x + 14, window.innerWidth - 320);
  return (
    <div className="fixed z-50 pointer-events-none max-w-[300px] rounded-lg border border-default bg-surface shadow-lg px-2.5 py-1.5 text-xs" style={{ left, top: tip.y + 14 }}>
      <div className="font-semibold text-primary">{n.name}</div>
      <div className="text-muted">{meta.join(' · ')}</div>
      {a && <div className="text-on-danger mt-0.5">{reasonText(a)}</div>}
    </div>
  );
}

function LinksBlock({ model, id, attn, reasonText, onGo }: {
  model: MapModel; id: string; attn?: AttentionItem; reasonText: (a: AttentionItem) => string; onGo: (id: string) => void;
}) {
  const { t } = useTranslation();
  const n = model.nodes.get(id);
  if (!n) return null;
  const near = n.type === 'task' ? meetingsOn(model, id) : [];
  const rel = (e: MapNode['links'][number]): string => {
    switch (e.kind) {
      case 'dep': return t(e.s === id ? 'map:links.succ' : 'map:links.pred');
      case 'child': return t(e.s === id ? 'map:links.child' : 'map:links.parent');
      case 'blocks': return t(n.type === 'issue' ? 'map:links.blocks' : 'map:links.blockedBy');
      case 'relates': return t('map:links.relates');
      case 'doc': return t('map:links.doc');
      case 'source': return t(e.t === id ? 'map:links.source' : 'map:links.sourceOf');
      case 'meeting': return t(e.s === id ? 'map:links.produced' : 'map:links.fromMeeting');
    }
  };
  return (
    <div className="pt-3 mt-1 border-t border-default space-y-2">
      {attn && (
        <div className="flex items-center gap-1.5 text-xs text-on-danger"><AlertTriangle size={12} /> {reasonText(attn)}</div>
      )}
      <div className="text-[11px] uppercase tracking-wider text-muted">{t('map:links.title')} {n.links.length}</div>
      {n.trail ? (
        <div className="space-y-1">
          <p className="text-xs text-muted">{t('map:links.trail', { date: n.created != null ? formatDay(n.created) : '' })}</p>
          <ul className="space-y-1">
            {[n.trail.a, n.trail.b].filter((x): x is string => !!x).map((o) => (
              <li key={o} className="text-xs flex items-baseline gap-1.5">
                <span className="text-muted shrink-0 w-14">{t('map:links.trailNear')}</span>
                <button onClick={() => onGo(o)} className="text-accent hover:underline text-left truncate">{model.nodes.get(o)!.name}</button>
              </li>
            ))}
          </ul>
        </div>
      ) : n.links.length === 0 ? (
        <p className="text-xs text-muted">{t('map:links.none')}</p>
      ) : (
        <ul className="space-y-1">
          {n.links.map((e) => {
            const o = model.nodes.get(e.s === id ? e.t : e.s)!;
            return (
              <li key={`${e.kind}${e.s}${e.t}`} className="text-xs flex items-baseline gap-1.5">
                <span className="text-muted shrink-0 w-14">{rel(e)}</span>
                <button onClick={() => onGo(o.id)} className="text-accent hover:underline text-left truncate">{o.name}</button>
                <span className="text-muted shrink-0">· {t(`map:type.${o.type}`)}</span>
              </li>
            );
          })}
        </ul>
      )}
      {near.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-wider text-muted">{t('map:links.nearMeetings')} {near.length}</div>
          <ul className="space-y-1">
            {near.map((m) => (
              <li key={m.id} className="text-xs flex items-baseline gap-1.5">
                <span className="text-muted shrink-0 w-14 tabular-nums">{m.created != null ? formatDay(m.created) : ''}</span>
                <button onClick={() => onGo(m.id)} className="text-accent hover:underline text-left truncate">{m.name}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
