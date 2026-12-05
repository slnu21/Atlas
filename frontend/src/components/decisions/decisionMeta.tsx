import { useTranslation } from 'react-i18next';
import { DECISION_TYPE_ICON } from './decisionIcons';
import type { DecisionStatus, DecisionType, ImpactLevel } from '../../types';

// 결정 기록의 작은 표식들 — 유형(아이콘+이름) · 상태 알약 · 영향도 점. 색은 테마 토큰만.

const STATUS_CLS: Record<DecisionStatus, string> = {
  Proposed: 'bg-warning-soft text-on-warning',
  Accepted: 'bg-success-soft text-on-success',
  Superseded: 'bg-surface-2 text-muted',
  Withdrawn: 'border border-dashed border-default text-muted',
};

const IMPACT_COLOR: Record<ImpactLevel, string> = {
  Critical: 'var(--danger)',
  High: 'var(--warning)',
  Medium: 'var(--accent)',
  Low: 'var(--text-muted)',
};

export function DecisionStatusPill({ status }: { status: DecisionStatus }) {
  const { t } = useTranslation();
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-px text-[11px] font-semibold whitespace-nowrap ${STATUS_CLS[status]}`}>
      {t(`decisions:status.${status}`)}
    </span>
  );
}

export function DecisionTypeTag({ type, size = 12 }: { type: DecisionType; size?: number }) {
  const { t } = useTranslation();
  const Icon = DECISION_TYPE_ICON[type];
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-secondary whitespace-nowrap">
      <Icon size={size} aria-hidden />{t(`decisions:type.${type}`)}
    </span>
  );
}

export function ImpactDot({ impact }: { impact: ImpactLevel }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-secondary whitespace-nowrap">
      <i className="block w-1.5 h-1.5 rounded-full" style={{ background: IMPACT_COLOR[impact] }} aria-hidden />
      {t(`decisions:impact.${impact}`)}
    </span>
  );
}
