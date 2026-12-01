import { Gauge, FolderKanban, Loader, CheckCircle2, TrendingUp, AlertCircle, Diamond } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Card, Skeleton } from '../../components/ui';
import type { MonitoringCharts, OpenIssuesByProject } from '../../types';

const BODY_H = 280;

// 개요 요약 KPI — 이미 로드된 charts/openIssues 로 클라이언트 계산(추가 API 없음).
// Risk Radar(지연/임박 항목 리스트)와 중복되지 않는 총괄 숫자만.
export function OverviewKpiCard({
  charts, openIssues, loading,
}: {
  charts: MonitoringCharts | null;
  openIssues: OpenIssuesByProject[];
  loading: boolean;
}) {
  const { t } = useTranslation();
  const ps = charts?.projectStatus;
  // maintenance 를 빼먹으면 '총 프로젝트' 가 실제보다 적게 나온다 — ProjectStatusBreakdown 은 5개 상태를 모두 싣는다.
  const total = ps ? ps.planned + ps.waiting + ps.inProgress + ps.done + ps.maintenance : 0;
  // 진행 중(완료 아닌) 프로젝트 전체의 가중 진척 — 예전엔 프로젝트별 % 를 단순 평균해 프로젝트 크기를 무시했고
  // 완료 프로젝트(100%)까지 섞여 부풀었다(#6-2). 가중치 합이 없으면(구 서버) 단순 평균으로 폴백.
  const wbsProg = (charts?.wbsProgress ?? []).filter((w) => w.projectStatus !== 'Done');
  const wTotal = wbsProg.reduce((s, w) => s + (w.weightTotal ?? 0), 0);
  const wDone = wbsProg.reduce((s, w) => s + (w.weightDone ?? 0), 0);
  const avgProgress = wTotal > 0
    ? Math.round((wDone / wTotal) * 100)
    : wbsProg.length ? Math.round(wbsProg.reduce((s, w) => s + w.progressPercent, 0) / wbsProg.length) : 0;
  const openIssueCount = openIssues.reduce((n, p) => n + p.issues.length, 0);

  const tiles: { icon: React.ReactNode; label: string; value: string; tone?: string }[] = [
    { icon: <FolderKanban size={15} />, label: t('monitoring:kpi.totalProjects'), value: String(total) },
    { icon: <Loader size={15} />, label: t('monitoring:kpi.inProgress'), value: String(ps?.inProgress ?? 0), tone: 'text-accent' },
    { icon: <CheckCircle2 size={15} />, label: t('monitoring:kpi.done'), value: String(ps?.done ?? 0) },
    { icon: <TrendingUp size={15} />, label: t('monitoring:kpi.avgWbsProgress'), value: `${avgProgress}%` },
    { icon: <AlertCircle size={15} />, label: t('monitoring:kpi.openIssues'), value: String(openIssueCount), tone: openIssueCount > 0 ? 'text-on-warning' : undefined },
    { icon: <Diamond size={15} />, label: t('monitoring:kpi.upcomingMilestones'), value: String(charts?.upcomingMilestones.length ?? 0) },
  ];

  return (
    <Card padding="normal">
      <h3 className="h-card flex items-center gap-2 mb-1">
        <Gauge size={16} className="text-muted" />
        {t('monitoring:kpi.title')}
      </h3>
      <div style={{ height: BODY_H }}>
        {loading || !charts ? (
          <Skeleton height={BODY_H} />
        ) : (
          <div className="grid grid-cols-2 gap-2 h-full">
            {tiles.map((tile) => (
              <div
                key={tile.label}
                className="flex flex-col justify-center rounded-md bg-surface-2 border border-default px-3 py-2"
              >
                <span className="text-[11px] text-muted flex items-center gap-1.5">
                  <span className="text-muted">{tile.icon}</span>
                  {tile.label}
                </span>
                <span className={`text-2xl font-bold tabular-nums leading-tight mt-0.5 ${tile.tone ?? 'text-primary'}`}>
                  {tile.value}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
