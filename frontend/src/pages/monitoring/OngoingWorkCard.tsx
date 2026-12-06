import { useNavigate } from 'react-router-dom';
import { Repeat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Card } from '../../components/ui';
import { ThroughputSpark } from '../../components/ThroughputSpark';
import type { ProjectThroughput } from '../../types';

// 상시 업무(#6-5) — 상시형 프로젝트만 모아 최근 8주 처리 건수. 상시형이 없으면 부모가 렌더하지 않는다.
export function OngoingWorkCard({ data }: { data: ProjectThroughput[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Card padding="normal" className="border-[color-mix(in_srgb,var(--info)_45%,transparent)]">
      <h3 className="h-card flex items-center gap-2 mb-1">
        <Repeat size={16} className="text-muted" />
        {t('monitoring:ongoing.title')}
        <span className="text-xs font-normal text-muted">{t('monitoring:ongoing.desc')}</span>
      </h3>
      <ul className="grid grid-cols-1 lg:grid-cols-2 gap-x-8">
        {data.map((p) => (
          <li key={p.projectId}>
            <button
              type="button"
              onClick={() => navigate(`/projects/${p.projectId}/dashboard`)}
              className="w-full text-left flex items-center gap-3 py-2 px-2 -mx-2 rounded border-b border-default hover:bg-surface-2 transition-colors"
            >
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-primary truncate">{p.projectName}</span>
                <span className="block text-xs text-muted">
                  {t('monitoring:ongoing.openLine', { open: p.open })}
                  {p.agedOpen > 0 && <span className="text-on-warning"> · {t('dashboard:ongoing.aged', { count: p.agedOpen })}</span>}
                  {p.stalled && <span className="text-on-danger"> · {t('monitoring:ongoing.stalled')}</span>}
                </span>
              </span>
              <ThroughputSpark weekly={p.weekly} height={28} />
              <span className="w-12 text-right shrink-0">
                <span className="block text-base font-semibold text-primary tabular-nums">{p.thisWeek}</span>
                <span className="block text-[10px] text-muted">{t('monitoring:ongoing.thisWeek')}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
