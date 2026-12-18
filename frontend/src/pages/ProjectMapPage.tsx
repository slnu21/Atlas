// 프로젝트 맵(GitHub #4, 4-2) — 관계 탐색(2026-12-03, 시안 docs/mockups/project-map-lenses.html).
// '맵' = 지도가 아니라 매핑·연관: 같은 기록(작업·이슈·회의·변경이력·업무정보)을 렌즈(연결·구조·시간·사람·상태)마다
// 다른 자리에 놓고, 렌즈를 바꾸면 배지가 새 자리로 날아간다. 고른 기록과 관계선은 렌즈를 바꿔도 따라간다.
// 구조 렌즈 = 2026-12-02 의 타일 지도 배치. 색은 전부 앱 테마 토큰(utils/projectMap/palette).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Maximize2, Minus, Network, Plus, Search, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { InfoTip, Spinner } from '../components/ui';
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
import type { ChangeLog, DevInfoItem, Issue, Meeting, WbsItem } from '../types';
import {
  attentionItems, blockedTasks, buildModel, formatDay, meetingsOn, searchNodes, todayDay,
  type AttentionItem, type MapModel, type MapNode, type MapInput,
} from '../utils/projectMap/model';
import {
  badgeState, foldedChanges, LENS_IDS, lensLayout, peopleOf, relations, shortestPath, statusGroup,
  type BadgeState, type LensId, type LensText, type RelKind, type StatusGroup,
} from '../utils/projectMap/lenses';
import { mix, type MapPalette } from '../utils/projectMap/palette';
import { MapNodePanel, type PanelSelection } from './projectMap/MapNodePanel';
import { LensScene } from './projectMap/LensScene';
import { BADGE_ICON } from '../utils/projectMap/badge';
import { MapMinimap } from './projectMap/MapMinimap';
import { useMapZoom } from './projectMap/useMapZoom';
import { useMapPalette } from './projectMap/useMapPalette';

const LENS_KEY = 'atlas.map.lens';
const DRAWER_W = 380;   // MapNodePanel 폭(w-[380px])
type Loaded = { input: Omit<MapInput, 'ungroupedName'>; wbsFlat: WbsItem[]; issues: Issue[]; docs: DevInfoItem[]; changes: ChangeLog[]; meetings: Meeting[] };

const flatten = (items: WbsItem[]): WbsItem[] => items.flatMap((it) => [it, ...flatten(it.children ?? [])]);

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
    Promise.all([
      wbsApi.getByProject(pid), wbsDependenciesApi.byProject(pid), issuesApi.getByProject(pid), issueWbsLinksApi.byProject(pid),
      devInfoApi.getByProject(pid), wbsDevInfoLinksApi.byProject(pid), changeLogsApi.getByProject(pid),
      activityApi.getPulse(pid).catch(() => []),                          // 활동 기록이 없어도 지도는 그린다(fail-soft)
      meetingsApi.getByProject(pid).catch(() => [] as Meeting[]),         // 회의록도 곁가지 — 실패해도 지도는 그린다
    ]).then(([wbs, deps, issues, issueLinks, docs, docLinks, changes, pulse, meetings]) => {
      if (!alive) return;
      setData({ input: { wbs, deps, issues, issueLinks, docs, docLinks, changes, pulse, meetings }, wbsFlat: flatten(wbs), issues, docs, changes, meetings });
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
  const { t, i18n } = useTranslation();
  const model = useMemo(() => buildModel({ ...data.input, ungroupedName: t('map:ungrouped') }), [data, t]);
  const pal = useMapPalette();
  const today = useMemo(() => todayDay(), []);
  const svgRef = useRef<SVGSVGElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [lens, setLensState] = useState<LensId>(() => {
    try { const v = localStorage.getItem(LENS_KEY) as LensId | null; return v && LENS_IDS.includes(v) ? v : 'link'; } catch { return 'link'; }
  });
  const setLens = useCallback((l: LensId) => { setLensState(l); try { localStorage.setItem(LENS_KEY, l); } catch { /* 저장 못 해도 동작 */ } }, []);
  const [colorBy, setColorBy] = useState<ColorBy>('type');
  const [sel, setSel] = useState<string | null>(null);
  const [pathTo, setPathTo] = useState<string | null>(null);
  const [hist, setHist] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [attnOn, setAttnOn] = useState(false);
  const [showLoose, setShowLoose] = useState(false);   // 연결 없는 변경이력(커밋 기록처럼 쌓인 것) — 기본은 접어 둔다
  const [tip, setTip] = useState<{ x: number; y: number; id: string } | null>(null);

  const rel = useMemo(() => relations(model), [model]);
  const blocked = useMemo(() => blockedTasks(model), [model]);
  const states = useMemo(() => new Map([...model.nodes.values()].map((n) => [n.id, badgeState(n, today, blocked)])), [model, today, blocked]);
  const attn = useMemo(() => attentionItems(model, today), [model, today]);
  const matches = useMemo(() => (q.trim() ? new Set(searchNodes(model, q)) : null), [model, q]);
  const path = useMemo(() => (sel && pathTo ? shortestPath(rel, sel, pathTo) : []), [rel, sel, pathTo]);

  const lensText = useMemo<LensText>(() => {
    const fmt = new Intl.DateTimeFormat(i18n.language, { month: 'short', timeZone: 'UTC' });
    return {
      ring: { direct: t('map:ring.direct'), two: t('map:ring.two'), rest: t('map:ring.rest') },
      loose: t('map:group.loose'), noOwner: t('map:group.noOwner'), noPerson: t('map:group.noPerson'), others: t('map:group.others'),
      undated: t('map:undated'), today: t('map:today'),
      status: { attn: t('map:sgroup.attn'), active: t('map:sgroup.active'), plan: t('map:sgroup.plan'), end: t('map:sgroup.end'), none: t('map:sgroup.none') },
      type: { task: t('map:type.task'), issue: t('map:type.issue'), doc: t('map:type.doc'), change: t('map:type.change'), meeting: t('map:type.meeting') },
      month: (d) => fmt.format(new Date(d * 86_400_000)),
    };
  }, [t, i18n.language]);

  const center = lens === 'link' ? sel : null;
  const folded = useMemo(() => (showLoose ? [] : foldedChanges(model, rel)), [model, rel, showLoose]);
  const L = useMemo(() => lensLayout(model, lens, { center, today, blocked, rel, text: lensText, fold: folded }), [model, lens, center, today, blocked, rel, lensText, folded]);
  const looseCount = useMemo(() => foldedChanges(model, rel).length, [model, rel]);
  // 서랍(380px)이 열리면 그만큼을 가려진 영역으로 보고 맞춘다
  const inset = sel && model.nodes.has(sel) ? DRAWER_W : 0;
  const zoom = useMapZoom(svgRef, L.bounds, inset);
  // 배치 단위가 화면에서 1.7배 넘게 커 보이면 이름표를 모두. 이름표·무리 이름은 화면 px 크기 그대로(--map-inv = 화면 1px 당 단위).
  const zoomed = zoom.uppSettled <= 1 / 1.7;

  const focus = useMemo(() => {
    if (path.length) return new Set(path);
    if (sel) return new Set([sel, ...(rel.get(sel)?.keys() ?? [])]);
    if (matches) return matches;
    if (attnOn) return new Set(attn.map((a) => a.id));
    return null;
  }, [path, sel, rel, matches, attnOn, attn]);

  const { color, legend } = useMemo(() => colorScheme(model, colorBy, states, pal, t), [model, colorBy, states, pal, t]);

  const select = useCallback((id: string | null) => {
    setSel(id); setPathTo(null);
    if (id) setHist((h) => (h[h.length - 1] === id ? h : [...h.filter((x) => x !== id), id].slice(-12)));
  }, []);
  const back = useCallback(() => {
    setHist((h) => { if (h.length < 2) return h; const nh = h.slice(0, -1); setSel(nh[nh.length - 1]); setPathTo(null); return nh; });
  }, []);
  // 고른 기록이 서랍 밑이나 화면 밖이면 보이는 영역으로 — 서랍이 열리며 중심이 옮겨진 뒤(다음 프레임)에 잰다.
  // 목록·검색에서 고른 것(goTo)은 확대까지, 그림에서 누른 것은 옮기기만.
  const zoomInNext = useRef(false);
  const zoomRef = useRef(zoom);
  useLayoutEffect(() => { zoomRef.current = zoom; });
  useEffect(() => {
    if (!sel || lens === 'link') return;
    const p = L.pos.get(sel);
    if (!p) return;
    const zin = zoomInNext.current;
    zoomInNext.current = false;
    const id = requestAnimationFrame(() => { if (zin) zoomRef.current.reveal(p.x, p.y); else zoomRef.current.ensureVisible(p.x, p.y); });
    return () => cancelAnimationFrame(id);
  }, [sel, lens, L]);
  const goTo = useCallback((id: string) => { zoomInNext.current = true; select(id); }, [select]);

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
      const li = Number(e.key) - 1;
      if (li >= 0 && li < LENS_IDS.length) setLens(LENS_IDS[li]);
      else if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'Escape') { if (pathTo) setPathTo(null); else if (sel) setSel(null); else if (q) setQ(''); }
      else if (e.key === 'Backspace') { e.preventDefault(); back(); }
      else if (e.key === '[' || e.key === ']') { e.preventDefault(); stepAttn(e.key === ']' ? 1 : -1); }
      else if (e.key === '+' || e.key === '=') zoom.zoomBy(1.4);
      else if (e.key === '-') zoom.zoomBy(1 / 1.4);
      else if (e.key === '0' || e.key === 'f' || e.key === 'F') zoom.fit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, pathTo, q, stepAttn, zoom, back, setLens]);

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
  const moreText = useCallback((n: number) => t('map:more', { n }), [t]);

  const onSvgClick = (e: React.MouseEvent) => {
    if (zoom.wasDrag()) return;
    const el = (e.target as Element).closest('[data-id]');
    const id = el?.getAttribute('data-id') ?? null;
    if (id && e.shiftKey && sel && id !== sel) { setPathTo(id); return; }
    select(id && sel !== id ? id : null);
  };
  const onSvgMove = (e: React.MouseEvent) => {
    const el = (e.target as Element).closest('[data-id]');
    const id = el?.getAttribute('data-id');
    setTip(id && !zoom.panning ? { x: e.clientX, y: e.clientY, id } : null);
  };

  const tasks = useMemo(() => [...model.nodes.values()].filter((n) => n.type === 'task').length, [model]);
  const shownCenter = L.center && !sel ? L.center : null;

  return (
    <div className="flex-1 relative border border-default rounded-lg overflow-hidden min-h-0" style={{ background: pal.sea }}>
      <svg
        ref={svgRef}
        viewBox={zoom.viewBox}
        preserveAspectRatio="xMidYMid meet"
        className="absolute inset-0 w-full h-full select-none"
        style={{ ...zoom.style, cursor: zoom.panning ? 'grabbing' : 'grab', touchAction: 'none', ['--map-inv' as string]: zoom.uppSettled.toFixed(3) }}
        onPointerDown={zoom.handlers.onPointerDown}
        onDoubleClick={zoom.handlers.onDoubleClick}
        onClick={onSvgClick}
        onMouseMove={onSvgMove}
        onMouseLeave={() => setTip(null)}
        onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}
        role="img"
        aria-label={t('map:title')}
      >
        <LensScene model={model} L={L} pal={pal} color={color} states={states} rel={rel} today={today}
          sel={sel} path={path} focus={focus} zoomed={zoomed} upp={zoom.uppSettled} moreText={moreText} />
      </svg>

      {tasks === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-sm text-muted">{t('map:empty')}</div>
      )}

      {/* 도구 줄 */}
      <div className="absolute left-3 top-3 flex flex-col items-start gap-2 pointer-events-none z-10 transition-[right] duration-200" style={{ right: 12 + inset }}>
      <div className="flex flex-wrap items-center gap-2">
        <Group label={t('map:lensLabel')}>
          {LENS_IDS.map((l, i) => (
            <Chip key={l} on={lens === l} onClick={() => setLens(l)} title={`${t(`map:lens.${l}.q`)} (${i + 1})`}>
              {t(`map:lens.${l}.name`)}<kbd className="text-[10px] text-muted ml-0.5">{i + 1}</kbd>
            </Chip>
          ))}
        </Group>
        <Group label={t('map:colorBy.label')}>
          {(['type', 'status', 'person', 'phase'] as const).map((c) => (
            <Chip key={c} on={colorBy === c} onClick={() => setColorBy(c)}>{t(`map:colorBy.${c}`)}</Chip>
          ))}
        </Group>
        <div className="pointer-events-auto flex items-center gap-1 rounded-full map-glass border border-default pl-2.5 pr-1 h-8">
          <Search size={13} className="text-muted" />
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('map:searchPlaceholder')} aria-label={t('map:searchAria')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { const m = searchNodes(model, q)[0]; if (m) { goTo(m); (e.target as HTMLInputElement).blur(); } }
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
      {/* 이 렌즈가 답하는 질문 — 도구 줄 아래(줄이 두 줄로 접혀도 겹치지 않게 같은 세로 묶음) */}
      <div className="max-w-[340px] rounded-xl map-glass border border-default px-3 py-2">
        <div className="text-sm font-semibold text-primary flex items-center gap-1.5">
          {t(`map:lens.${lens}.q`)}
          {lens !== 'link' && !sel && <InfoTip content={t('map:pickHint')} className="pointer-events-auto" />}
        </div>
        <div className="text-xs text-secondary mt-0.5">{t(`map:lens.${lens}.desc`)}</div>
        {shownCenter && <div className="text-xs text-muted mt-1">{t('map:hub')}</div>}
        {looseCount > 0 && lens !== 'time' && (
          <button onClick={() => setShowLoose((v) => !v)} className="pointer-events-auto mt-1.5 inline-flex items-center gap-1 text-xs text-accent hover:underline">
            {t(showLoose ? 'map:loose.hide' : 'map:loose.show', { n: looseCount })}
          </button>
        )}
      </div>
      </div>

      {/* 탐색 경로 */}
      {hist.length > 0 && (
        <div className="absolute -translate-x-1/2 bottom-14 z-10 flex items-center gap-0.5 rounded-full map-glass border border-default p-1 overflow-hidden transition-[left,max-width] duration-200"
          style={{ left: `calc((100% - ${inset}px) / 2)`, maxWidth: `calc(100% - ${inset}px - 48px)` }}>
          <button onClick={back} disabled={hist.length < 2} title={t('map:trail.back')} aria-label={t('map:trail.back')}
            className="w-7 h-7 rounded-full flex items-center justify-center text-secondary hover:text-primary hover:bg-surface-2 disabled:opacity-30"><ArrowLeft size={14} /></button>
          {hist.slice(inset ? -4 : -6).map((id, i, arr) => {
            const n = model.nodes.get(id);
            if (!n) return null;
            return (
              <span key={id} className="flex items-center gap-0.5 min-w-0">
                {i > 0 && <ChevronRight size={11} className="text-muted shrink-0" />}
                <button onClick={() => goTo(id)} className={`px-2.5 h-7 rounded-full text-xs truncate max-w-[160px] ${i === arr.length - 1 ? 'bg-surface-3 text-primary font-semibold' : 'text-secondary hover:text-primary'}`}>{n.name}</button>
              </span>
            );
          })}
        </div>
      )}

      {/* 범례 */}
      <div className={`absolute left-3 bottom-3 flex ${inset ? 'flex-nowrap overflow-hidden whitespace-nowrap' : 'flex-wrap'} items-center gap-x-3 gap-y-1 text-[11px] text-muted map-glass border border-default rounded-lg px-2.5 py-1.5 pointer-events-none z-10`} style={{ maxWidth: `calc(100% - ${inset}px - 120px)` }}>
        {(['task', 'meeting', 'issue', 'change', 'doc'] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-1"><MiniBadge kind={k} col={pal.ink2} pal={pal} />{t(`map:type.${k}`)}</span>
        ))}
        <span className="text-secondary">· {t('map:legend2.arc')} · {t('map:legend2.alarm')} · {t('map:legend2.size')}</span>
        <span className="w-px self-stretch bg-[var(--border-default)]" />
        {legend.map(([c, label]) => (
          <span key={label} className="inline-flex items-center gap-1"><i className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: c }} />{label}</span>
        ))}
      </div>

      {/* 확대·축소 */}
      <div className="absolute bottom-3 z-10 flex flex-col items-center gap-0.5 rounded-lg border border-default bg-surface shadow-lg p-0.5 transition-[right] duration-200" style={{ right: 12 + inset }}>
        <ZoomBtn onClick={() => zoom.zoomBy(1.4)} label={t('map:zoomIn')}><Plus size={15} /></ZoomBtn>
        <span className="text-[10px] text-muted tabular-nums py-0.5">{Math.round(zoom.k * 100)}%</span>
        <ZoomBtn onClick={() => zoom.zoomBy(1 / 1.4)} label={t('map:zoomOut')}><Minus size={15} /></ZoomBtn>
        <ZoomBtn onClick={zoom.fit} label={t('map:fitTitle')}><Maximize2 size={13} /></ZoomBtn>
      </div>
      {zoom.k > 1.05 && (
        <MapMinimap model={model} layout={L} pal={pal} view={zoom.box} sel={sel} label={t('map:minimap')} offsetRight={inset} onJump={(x, y) => zoom.flyTo(x, y, zoom.k)} />
      )}

      {tip && !selection && <Tip tip={tip} model={model} today={today} attn={attn} reasonText={reasonText} t={t} rel={sel ? rel.get(sel) : undefined} />}

      <MapNodePanel selection={selection} projectId={pid} onClose={() => select(null)}
        extra={sel ? (
          <>
            {pathTo && <PathBlock model={model} rel={rel} path={path} to={pathTo} onGo={goTo} onClear={() => setPathTo(null)} />}
            <LinksBlock model={model} id={sel} attn={attn.find((a) => a.id === sel)} reasonText={reasonText} onGo={goTo} />
          </>
        ) : null} />
    </div>
  );
}

type ColorBy = 'type' | 'status' | 'person' | 'phase';

/** 고른 색 기준에 따른 기록별 색과 범례. 색은 전부 테마 토큰에서 섞는다. */
function colorScheme(model: MapModel, by: ColorBy, states: Map<string, BadgeState>, C: MapPalette, t: (k: string) => string): { color: Map<string, string>; legend: [string, string][] } {
  const color = new Map<string, string>();
  const cycle = [C.accent, C.gold, C.ok, C.warn, mix(C.accent, C.ok, 0.5), mix(C.gold, C.danger, 0.45), mix(C.accent, C.danger, 0.5), C.ink2];
  const nodes = [...model.nodes.values()];
  if (by === 'type') {
    const m: Record<MapNode['type'], string> = { task: C.accent, meeting: C.gold, issue: C.warn, change: C.ink2, doc: C.ok };
    for (const n of nodes) color.set(n.id, m[n.type]);
    return { color, legend: (['task', 'meeting', 'issue', 'change', 'doc'] as const).map((k) => [m[k], t(`map:type.${k}`)]) };
  }
  if (by === 'status') {
    const m: Record<StatusGroup, string> = { attn: C.danger, active: C.accent, plan: C.inkSoft, end: C.ok, none: C.edge };
    for (const n of nodes) color.set(n.id, m[statusGroup(states.get(n.id) ?? 'none')]);
    return { color, legend: (['attn', 'active', 'plan', 'end', 'none'] as const).map((k) => [m[k], t(`map:sgroup.${k}`)]) };
  }
  if (by === 'person') {
    const count = new Map<string, number>();
    for (const n of nodes) for (const p of peopleOf(n)) count.set(p, (count.get(p) ?? 0) + 1);
    const top = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, cycle.length - 1).map(([p]) => p);
    const of = new Map(top.map((p, i) => [p, cycle[i]]));
    for (const n of nodes) { const ps = peopleOf(n); color.set(n.id, ps.length ? of.get(ps[0]) ?? C.inkSoft : C.edge); }
    return { color, legend: [...top.map((p) => [of.get(p)!, p] as [string, string]), [C.inkSoft, t('map:group.others')], [C.edge, t('map:group.noPerson')]] };
  }
  const of = new Map(model.phases.map((p, i) => [p.id, cycle[i % cycle.length]]));
  for (const n of nodes) color.set(n.id, n.phase ? of.get(n.phase) ?? C.edge : C.edge);
  return { color, legend: [...model.phases.slice(0, 8).map((p) => [of.get(p.id)!, p.name] as [string, string]), [C.edge, t('map:group.loose')]] };
}

function MiniBadge({ kind, col, pal: C }: { kind: MapNode['type']; col: string; pal: MapPalette }) {
  const icon = BADGE_ICON[kind];
  return (
    <svg viewBox="-8 -8 16 16" className="w-3 h-3">
      <circle r={6.6} fill={mix(col, C.sea, 0.8)} stroke={col} strokeWidth={1.2} />
      {icon ? <path d={icon} fill="none" stroke={col} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" transform="scale(.9)" /> : <circle r={1.8} fill={col} />}
    </svg>
  );
}

function PathBlock({ model, rel, path, to, onGo, onClear }: {
  model: MapModel; rel: Map<string, Map<string, RelKind>>; path: string[]; to: string; onGo: (id: string) => void; onClear: () => void;
}) {
  const { t } = useTranslation();
  const target = model.nodes.get(to);
  return (
    <div className="mt-1 rounded-lg border border-[color-mix(in_srgb,var(--warning)_45%,transparent)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] px-3 py-2 space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-primary">{path.length ? t('map:path.title', { n: path.length - 1 }) : t('map:path.none')}</span>
        <button onClick={onClear} className="text-muted hover:text-primary inline-flex items-center gap-0.5">{t('map:path.clear')} <X size={11} /></button>
      </div>
      {path.length ? (
        <ol className="space-y-1">
          {path.map((id, i) => {
            const n = model.nodes.get(id)!;
            const k = i ? rel.get(path[i - 1])?.get(id) : null;
            return (
              <li key={id} className="text-xs flex items-baseline gap-1.5">
                <span className="text-muted shrink-0 w-14">{i === 0 ? t('map:path.start') : k === 'near' ? t('map:links.trailNear') : t('map:path.link')}</span>
                <button onClick={() => onGo(id)} className="text-accent hover:underline text-left truncate">{n.name}</button>
                <span className="text-muted shrink-0">· {t(`map:type.${n.type}`)}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-xs text-muted">{t('map:path.noneDesc', { name: target?.name ?? '' })}</p>
      )}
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

function Tip({ tip, model, today, attn, reasonText, t, rel }: {
  tip: { x: number; y: number; id: string }; model: MapModel; today: number; attn: AttentionItem[];
  reasonText: (a: AttentionItem) => string; t: (k: string, o?: Record<string, unknown>) => string; rel?: Map<string, RelKind>;
}) {
  const n = model.nodes.get(tip.id);
  if (!n) return null;
  const a = attn.find((x) => x.id === n.id);
  const meta: string[] = [t(`map:type.${n.type}`)];
  if (n.type === 'task') {
    meta.push(t(`status:wbs.${n.status}`, { defaultValue: n.status }));
    if (n.start != null && n.end != null) meta.push(n.milestone ? formatDay(n.end) : `${formatDay(n.start)}–${formatDay(n.end)}`);
    else meta.push(t('map:undated'));
    if (n.end != null && n.status !== 'Done' && n.status !== 'Suspended' && n.end >= today) meta.push(t('map:dday', { n: n.end - today }));
    if (n.assignee) meta.push(n.assignee);
  } else if (n.type === 'issue') meta.push(t(`status:issue.${n.issueStatus}`, { defaultValue: n.issueStatus }));
  else if (n.type === 'meeting') {
    if (n.created != null) meta.push(formatDay(n.created));
    if (n.created != null && n.created > today) meta.push(t('map:dday', { n: n.created - today }));
    if (n.assignee) meta.push(n.assignee);
  }
  else if (n.created != null) meta.push(formatDay(n.created));
  const left = Math.min(tip.x + 14, window.innerWidth - 320);
  return (
    <div className="fixed z-50 pointer-events-none max-w-[300px] rounded-lg border border-default bg-surface shadow-lg px-2.5 py-1.5 text-xs" style={{ left, top: tip.y + 14 }}>
      <div className="font-semibold text-primary">{n.name}</div>
      <div className="text-muted">{meta.join(' · ')}</div>
      {a && <div className="text-on-danger mt-0.5">{reasonText(a)}</div>}
      {rel?.has(n.id) && <div className="text-accent mt-0.5">{t(rel.get(n.id) === 'near' ? 'map:tipNear' : 'map:tipLinked')}</div>}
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
