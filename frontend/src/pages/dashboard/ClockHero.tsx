// 대시보드 상단 히어로(일정형) — 왼쪽 프로젝트 시계, 오른쪽 KPI 6칸. 시안 docs/mockups/retro-dashboard.html 탭 1.
// 시계 데이터(WBS 트리·회의록·결정·변경이력·이슈)는 여기서 따로 받는다. 실패하거나 그릴 수 없으면 fallback(기존 KPI 줄).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { wbsApi } from '../../api/wbs';
import { meetingsApi } from '../../api/meetings';
import { decisionsApi } from '../../api/decisions';
import { changeLogsApi } from '../../api/changelogs';
import { issuesApi } from '../../api/issues';
import { InfoTip, Modal, Skeleton } from '../../components/ui';
import { buildClockModel, elapsedRatio, scheduleGapPoints, type ClockMarker, type ClockModel } from '../../utils/projectClock';
import { wbsTreeProgress } from '../../utils/wbsProgress';
import { dateDay, todayDay } from '../../utils/projectMap/model';
import type { ChangeLog, Decision, Issue, Meeting, Project, RiskSignals, WbsItem, WeeklyWorkLogProject } from '../../types';
import { ProjectClock, type ClockFocus } from './ProjectClock';

const MARKERS_KEY = 'atlas:dashboardClockMarkers';

interface Loaded { wbs: WbsItem[]; meetings: Meeting[]; decisions: Decision[]; changes: ChangeLog[]; issues: Issue[] | null }

interface Props {
  project: Project;
  riskSignals: RiskSignals;
  thisWeekWorkLog: WeeklyWorkLogProject | null;
  /** 시계를 그릴 수 없을 때(불러오기 실패·날짜 없음) 대신 보여줄 기존 KPI 줄 */
  fallback: ReactNode;
}

export function ClockHero({ project, riskSignals, thisWeekWorkLog, fallback }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pid = project.id;
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState<ClockFocus>(null);
  const [zoom, setZoom] = useState(false);
  const zoomFocusRef = useRef<HTMLDivElement>(null);
  const [showMarkers, setShowMarkers] = useState<boolean>(() => {
    try { return localStorage.getItem(MARKERS_KEY) !== '0'; } catch { return true; }
  });
  const toggleMarkers = (on: boolean) => {
    setShowMarkers(on);
    try { localStorage.setItem(MARKERS_KEY, on ? '1' : '0'); } catch { /* 저장 못 해도 동작 */ }
  };

  useEffect(() => {
    let alive = true;
    setData(null); setFailed(false);
    Promise.all([
      wbsApi.getByProject(pid),
      meetingsApi.getByProject(pid).catch(() => [] as Meeting[]),        // 표식은 곁가지 — 실패해도 시계는 그린다
      decisionsApi.getByProject(pid).catch(() => [] as Decision[]),
      changeLogsApi.getByProject(pid).catch(() => [] as ChangeLog[]),
      issuesApi.getByProject(pid).catch(() => null),
    ])
      .then(([wbs, meetings, decisions, changes, issues]) => { if (alive) setData({ wbs, meetings, decisions, changes, issues }); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [pid]);

  const today = todayDay();
  const model: ClockModel | null = useMemo(() => data && buildClockModel({
    wbs: data.wbs, meetings: data.meetings, decisions: data.decisions, changes: data.changes,
    projectStart: project.startDate, projectEnd: project.endDate, ungroupedName: t('dashboard:clock.ungrouped'),
  }), [data, project.startDate, project.endDate, t]);
  const progress = useMemo(() => (data ? wbsTreeProgress(data.wbs) : null), [data]);

  const pStart = dateDay(project.startDate) ?? model?.start ?? null;
  const pEnd = dateDay(project.endDate) ?? model?.end ?? null;
  const elapsed = pStart != null && pEnd != null && pEnd >= pStart ? elapsedRatio(today, pStart, pEnd) : null;
  const dday = project.endDate ? (dateDay(project.endDate)! - today) : null;

  const overdueIds = useMemo(() => new Set(riskSignals.overdueWbs.map((w) => w.id)), [riskSignals]);
  const dueSoonIds = useMemo(() => new Set(riskSignals.dueSoonWbs.map((w) => w.id)), [riskSignals]);

  const openMarker = useCallback((m: ClockMarker) => {
    const page = m.kind === 'meeting' ? 'meetings' : m.kind === 'decision' ? 'decisions' : 'changelogs';
    navigate(`/projects/${pid}/${page}?highlight=${m.refId}`);
  }, [navigate, pid]);

  if (failed || (data && !model)) return <>{fallback}</>;
  if (!data || !model) {
    return (
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,360px)_1fr] gap-5 items-center">
        <Skeleton height={300} />
        <div className="grid grid-cols-2 gap-2.5">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={84} />)}</div>
      </div>
    );
  }

  const pct = progress == null ? null : Math.round(progress * 100);
  const gap = progress != null && elapsed != null ? scheduleGapPoints(progress, elapsed) : null;
  const overdue = riskSignals.overdueWbs, soon = riskSignals.dueSoonWbs;
  const openIssues = data.issues?.filter((i) => i.status === 'Open' || i.status === 'InProgress') ?? null;
  const highOpen = openIssues?.filter((i) => i.priority === 'High').length ?? riskSignals.highPriorityOpenIssues.length;
  const wlDays = thisWeekWorkLog?.days ?? [];
  const wlFilled = wlDays.filter((d) => d.done || d.plan || d.issues).length;
  const names = (xs: WbsItem[]) => xs.length === 0 ? t('dashboard:clock.none')
    : xs.slice(0, 2).map((x) => x.name).join(', ') + (xs.length > 2 ? ` ${t('dashboard:clock.more', { count: xs.length - 2 })}` : '');

  const cell = (key: ClockFocus | 'other', body: ReactNode, extra = '') => (
    <div
      className={`rounded-lg border bg-surface-2 px-3 py-2.5 min-w-0 transition-colors ${focus && focus === key ? 'border-[var(--accent-2)]' : 'border-default'} ${extra}`}
      onMouseEnter={key !== 'other' ? () => setFocus(key) : undefined}
      onMouseLeave={key !== 'other' ? () => setFocus(null) : undefined}
    >
      {body}
    </div>
  );

  const clockProps = {
    model, today, progress, elapsed, dday, overdueIds, dueSoonIds, showMarkers,
    onOpenTask: (id: number) => navigate(`/projects/${pid}/wbs?highlight=${id}`),
    onOpenMarker: openMarker,
  };
  const legend = <ClockLegend model={model} showMarkers={showMarkers} onToggleMarkers={toggleMarkers} />;

  return (
    <div>
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,360px)_1fr] gap-5 items-center">
        <ProjectClock {...clockProps} focus={focus} onZoom={() => setZoom(true)} />
        <div className="min-w-0">
          <div className="grid grid-cols-2 gap-2.5">
            {cell('progress', <>
              <p className="text-xs text-muted flex items-center gap-1">{t('dashboard:kpi.progress')}<InfoTip content={t('dashboard:kpi.progressHelp')} /></p>
              <p className="kpi-value mt-0.5 text-primary">{pct == null ? '-' : `${pct}%`}</p>
              <div className="relative h-2 rounded bg-surface-3 my-1.5 overflow-hidden" aria-hidden>
                {elapsed != null && <div className="absolute inset-y-0 left-0 rounded bg-[var(--border-strong)]" style={{ width: `${Math.round(elapsed * 100)}%` }} />}
                {pct != null && <div className="absolute left-0 top-0.5 bottom-0.5 rounded bg-[var(--accent-2)]" style={{ width: `${pct}%` }} />}
              </div>
              <p className="text-xs text-muted truncate">
                {elapsed == null ? ' ' : t('dashboard:kpi.elapsed', { pct: Math.round(elapsed * 100) })}
                {gap != null && gap !== 0 && (
                  <span className={gap < 0 ? 'text-on-warning' : 'text-on-success'}> · {gap < 0 ? t('dashboard:kpi.behind', { pt: -gap }) : t('dashboard:kpi.ahead', { pt: gap })}</span>
                )}
              </p>
            </>)}
            {cell('other', <>
              <p className="text-xs text-muted">{t('dashboard:kpi.dday')}</p>
              <p className={`kpi-value mt-0.5 ${dday == null ? 'text-muted' : dday < 0 ? 'text-on-danger' : dday < 7 ? 'text-on-warning' : 'text-on-success'}`}>
                {dday == null ? '-' : dday < 0 ? `D+${-dday}` : `D-${dday}`}
              </p>
              <p className="text-xs text-muted">{dday == null ? t('dashboard:kpi.noEndDate') : dday < 0 ? t('dashboard:kpi.over') : t('dashboard:kpi.left')}</p>
            </>)}
            {cell('overdue', <>
              <p className="text-xs text-muted">{t('dashboard:kpi.overdueWbs')}</p>
              <p className={`kpi-value mt-0.5 ${overdue.length > 0 ? 'text-on-danger' : 'text-muted'}`}>{overdue.length}</p>
              <p className="text-xs text-muted truncate" title={overdue.map((x) => x.name).join(', ')}>{names(overdue)}</p>
            </>)}
            {cell('soon', <>
              <p className="text-xs text-muted">{t('dashboard:kpi.dueSoon')}</p>
              <p className={`kpi-value mt-0.5 ${soon.length > 0 ? 'text-on-warning' : 'text-muted'}`}>{soon.length}</p>
              <p className="text-xs text-muted truncate" title={soon.map((x) => x.name).join(', ')}>{soon.length ? names(soon) : t('dashboard:kpi.within7days')}</p>
            </>)}
            {cell('other', <>
              <p className="text-xs text-muted">{t('dashboard:kpi.thisWeekWorklog')}</p>
              <p className="kpi-value mt-0.5 text-primary">{wlFilled}<span className="text-sm text-muted">/{wlDays.length || 5}</span></p>
              <div className="flex gap-1 mt-1.5" aria-hidden>
                {(wlDays.length ? wlDays : Array.from({ length: 5 }, () => null)).map((d, i) => (
                  <span key={i} className={`flex-1 h-2 rounded-sm ${d && (d.done || d.plan || d.issues) ? 'bg-[var(--success)]' : 'bg-surface-3'}`} />
                ))}
              </div>
            </>)}
            {cell('other', <>
              <p className="text-xs text-muted">{t('dashboard:kpi.openIssues')}</p>
              <p className="kpi-value mt-0.5 text-primary">{openIssues ? openIssues.length : '-'}</p>
              <p className="text-xs text-muted">{highOpen > 0 ? <span className="text-on-danger">{t('dashboard:kpi.highOpen', { count: highOpen })}</span> : t('dashboard:kpi.noHigh')}</p>
            </>)}
          </div>

          {legend}
        </div>
      </div>
      {/* 크게 보기 — 같은 시계를 화면 높이에 맞춰 키운다(SVG 라 글자·표식도 함께 커진다). */}
      {/* 첫 포커스는 표식이 아니라 그림 전체 — 모달 기본값(첫 포커스 가능 요소)이면 테두리 표식이 포커스를 받아
          연결 작업만 밝고 나머지가 흐려진 채로 열린다. Tab 으로 표식에 가면 그때 강조된다. */}
      <Modal open={zoom} onClose={() => setZoom(false)} title={project.name} size="xxl" initialFocusRef={zoomFocusRef}>
        <div ref={zoomFocusRef} tabIndex={-1} className="outline-none">
          <ProjectClock {...clockProps} focus={null} maxWidth="min(68vh, 860px)" />
        </div>
        <div className="max-w-[860px] mx-auto">{legend}</div>
      </Modal>
    </div>
  );
}

/** 범례 + 테두리 표식 켜기 + 날짜 없음·묶음 안내 — 대시보드와 크게 보기 모달이 함께 쓴다. */
function ClockLegend({ model, showMarkers, onToggleMarkers }: { model: ClockModel; showMarkers: boolean; onToggleMarkers: (on: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-3 text-xs text-muted">
        <Legend color="var(--success)" dim>{t('dashboard:clock.legend.done')}</Legend>
        <Legend color="var(--accent)">{t('dashboard:clock.legend.inProgress')}</Legend>
        <Legend color="var(--text-muted)">{t('dashboard:clock.legend.planned')}</Legend>
        <Legend color="var(--danger)">{t('dashboard:clock.legend.late')}</Legend>
        <span className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 rotate-45 bg-[var(--accent-2)]" />{t('dashboard:clock.legend.milestone')}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-muted">
        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
          <input type="checkbox" checked={showMarkers} onChange={(e) => onToggleMarkers(e.target.checked)} />
          {t('dashboard:clock.legend.markers')}
        </label>
        <Legend color="var(--info)">{t('dashboard:clock.marker.meeting')}</Legend>
        <span className="inline-flex items-center gap-1"><Tri fill="var(--accent-2)" />{t('dashboard:clock.marker.decision')}</span>
        <span className="inline-flex items-center gap-1"><Tri hollow fill="var(--warning)" />{t('dashboard:clock.marker.change')}</span>
        <InfoTip content={t('dashboard:clock.markersHelp')} />
      </div>
      {(model.undated > 0 || model.rolledUp) && (
        <p className="text-xs text-muted mt-2">
          {model.undated > 0 && t('dashboard:clock.undated', { count: model.undated })}
          {model.undated > 0 && model.rolledUp && ' · '}
          {model.rolledUp && t('dashboard:clock.rolledUp')}
        </p>
      )}
    </>
  );
}

function Legend({ color, dim, children }: { color: string; dim?: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="inline-block w-2 h-2 rounded-full" style={{ background: color, opacity: dim ? 0.6 : 1 }} />{children}
    </span>
  );
}

function Tri({ fill, hollow }: { fill: string; hollow?: boolean }) {
  return (
    <svg width="9" height="8" viewBox="0 0 9 8" aria-hidden>
      <path d="M4.5 7.2 L0.6 0.6 L8.4 0.6 Z" fill={hollow ? 'none' : fill} stroke={fill} strokeWidth={hollow ? 1.2 : 0.5} />
    </svg>
  );
}
