import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, CalendarDays, CircleAlert, Clock, Hourglass, Star } from 'lucide-react';
import { Badge, Card } from '../ui';
import { issuePriorityBadge } from '../../utils/statusMaps';
import { getProjectColor } from '../../utils/projectColor';
import type { ThemeMode } from '../../utils/themeColors';
import { avatarsOf, cardProgress, dayNum, dueInfo, isLateStart, nameHash, type DueInfo } from '../../utils/kanbanCard';
import type { IssuePriority, KanbanItem } from '../../types';

// 칸반 카드 — B 정보 카드(시안 docs/mockups/wbs-kanban.html).
// 위: 상위 경로 · 제목 / 가운데: 진행 막대(세부 단계, 없으면 진행 중 작업의 기간 경과)
// 아래: 중요도 · 마감 알약 · 시작 지연 | 막힘 · 연결 이슈 · 공수 · 담당자.
// 부가 정보가 없는 항목(통합 모니터링)은 있는 것만 그린다.

interface Props {
  item: KanbanItem;
  theme: ThemeMode;
  today: number;
  showProjectTag: boolean;
  statusLabel?: string;   // 백로그 열처럼 상태가 섞인 곳에서만
  dragging?: boolean;
}

const shortDate = (s: string) => { const d = dayNum(s)!; const x = new Date(d * 86_400_000); return `${x.getUTCMonth() + 1}/${x.getUTCDate()}`; };

const PILL = 'inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[11px] font-semibold whitespace-nowrap';
const TONE: Record<DueInfo['tone'], string> = {
  over: 'bg-danger-soft text-on-danger',
  soon: 'bg-warning-soft text-on-warning',
  ok: 'bg-surface-2 text-secondary',
  done: 'bg-success-soft text-on-success',
  susp: 'bg-surface-2 text-muted',
  none: 'border border-dashed border-default text-muted font-medium',
};

function DuePill({ item, today }: { item: KanbanItem; today: number }) {
  const { t } = useTranslation();
  const d = dueInfo(item, today);
  let text: string;
  let icon = <CalendarDays size={11} aria-hidden />;
  switch (d.tone) {
    case 'done': text = item.dueDate ? t('monitoring:kanban.card.doneOn', { date: shortDate(item.dueDate) }) : t('monitoring:kanban.card.done'); break;
    case 'susp': text = t('monitoring:kanban.card.suspended'); break;
    case 'none': text = t('monitoring:kanban.card.undated'); break;
    case 'over': text = t('monitoring:kanban.card.overdue', { count: -d.days! }); icon = <Clock size={11} aria-hidden />; break;
    case 'soon': text = d.days === 0 ? t('monitoring:kanban.card.dueToday') : t('monitoring:kanban.card.dday', { count: d.days! }); icon = <Clock size={11} aria-hidden />; break;
    default: text = shortDate(item.dueDate!);
  }
  return <span className={`${PILL} ${TONE[d.tone]}`} title={item.dueDate ? item.dueDate.slice(0, 10) : undefined}>{d.tone !== 'susp' && icon}{text}</span>;
}

function Importance({ level }: { level: number }) {
  const { t } = useTranslation();
  const on = level >= 3 ? 'var(--danger)' : 'var(--text-secondary)';
  return (
    <span className="inline-flex items-end gap-[1.5px] h-[11px]" title={t('monitoring:kanban.card.importance', { level: t(`monitoring:kanban.card.imp${Math.min(3, Math.max(1, level))}`) })}>
      {[5, 8, 11].map((h, i) => (
        <i key={h} className="block w-[3px] rounded-[1px]" style={{ height: h, background: i < level ? on : 'var(--border-strong)' }} />
      ))}
    </span>
  );
}

function Avatars({ assignee, theme }: { assignee: string | null; theme: ThemeMode }) {
  const { t } = useTranslation();
  const list = avatarsOf(assignee);
  if (list.length === 0) {
    return <span className="inline-flex items-center justify-center w-5 h-5 rounded-full border border-dashed border-default text-[10px] text-muted" title={t('monitoring:kanban.card.noAssignee')}>?</span>;
  }
  const shown = list.slice(0, 3);
  return (
    <span className="inline-flex items-center" title={list.map((a) => a.name).join(', ')}>
      {shown.map((a, i) => {
        const c = getProjectColor(nameHash(a.name), theme);
        return (
          <span
            key={a.name}
            className="inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold"
            style={{ background: c.bg, color: c.text, marginLeft: i ? -6 : 0, boxShadow: '0 0 0 2px var(--bg-surface)' }}
          >
            {a.initial}
          </span>
        );
      })}
      {list.length > 3 && <span className="ml-1 text-[10px] text-muted">+{list.length - 3}</span>}
    </span>
  );
}

export const KanbanCardBody = memo(function KanbanCardBody({ item, theme, today, showProjectTag, statusLabel, dragging }: Props) {
  const { t } = useTranslation();
  const pc = showProjectTag ? getProjectColor(item.projectId, theme) : null;
  const pri = item.kind === 'issue' && item.priority ? issuePriorityBadge[item.priority as IssuePriority] : null;
  const prog = cardProgress(item, today);
  const late = isLateStart(item, today);
  const meta = 'inline-flex items-center gap-1 text-[11px] text-secondary whitespace-nowrap';

  return (
    <Card padding="none" className={`px-3 py-2.5 transition-shadow hover:shadow-md ${dragging ? 'shadow-lg' : ''}`}>
      {item.path && <div className="text-[11px] text-muted truncate mb-0.5" title={item.path}>{item.path}</div>}
      <div className="flex items-start gap-1.5 mb-2">
        {item.isMilestone ? (
          <Star size={12} className="shrink-0 mt-[3px] text-on-warning" aria-label={t('monitoring:kanban.card.milestone')} />
        ) : item.kind === 'issue' ? (
          <span className="shrink-0 mt-1.5 w-1.5 h-1.5 rounded-full bg-warning" />
        ) : null}
        <span className="text-[13.5px] font-semibold text-primary leading-snug break-words">{item.title}</span>
      </div>

      {prog && (
        <div className="flex items-center gap-2 mb-2 text-[11px] text-muted">
          <div className="flex-1 h-1 rounded-full bg-surface-2 overflow-hidden">
            <i
              className="block h-full rounded-full"
              style={{ width: `${prog.p * 100}%`, background: prog.kind === 'time' && prog.late ? 'var(--danger)' : 'var(--accent)' }}
            />
          </div>
          <span className="whitespace-nowrap">
            {prog.kind === 'sub'
              ? t('monitoring:kanban.card.sub', { done: prog.done, total: prog.total })
              : t('monitoring:kanban.card.time', { pct: Math.round(prog.p * 100) })}
          </span>
        </div>
      )}

      <div className="flex items-start gap-1.5 border-t border-default pt-1.5">
        <span className="flex flex-1 min-w-0 flex-wrap items-center gap-1.5 min-h-5">
        {item.importance != null && <Importance level={item.importance} />}
        {statusLabel && <span className={`${PILL} bg-surface-2 text-secondary font-medium`}>{statusLabel}</span>}
        <DuePill item={item} today={today} />
        {late && <span className={`${PILL} bg-warning-soft text-on-warning`} title={t('monitoring:kanban.card.lateStartTitle')}>{t('monitoring:kanban.card.lateStart')}</span>}
        {pri && <Badge variant={pri.variant} size="sm">{t(pri.labelKey)}</Badge>}
        {pc && (
          <span className="text-[10px] px-1.5 py-0.5 rounded truncate max-w-[9rem]" style={{ backgroundColor: pc.bg, color: pc.text }} title={item.projectName}>
            {pc.glyph} {item.projectName}
          </span>
        )}
        </span>
        <span className="shrink-0 inline-flex items-center gap-1.5 min-h-5">
          {item.blocked && (
            <span className={meta} style={{ color: 'var(--danger)' }} title={t('monitoring:kanban.card.blockedTitle')}>
              <Ban size={12} aria-hidden />{t('monitoring:kanban.card.blocked')}
            </span>
          )}
          {!!item.issueCount && (
            <span className={meta} title={t('monitoring:kanban.card.issues', { count: item.issueCount })}>
              <CircleAlert size={12} aria-hidden />{item.issueCount}
            </span>
          )}
          {!!item.estimateHours && (
            <span className={meta} title={t('monitoring:kanban.card.estimate', { count: item.estimateHours })}>
              <Hourglass size={12} aria-hidden />{item.estimateHours}h
            </span>
          )}
          {(item.assignee || item.kind === 'wbs') && <Avatars assignee={item.assignee} theme={theme} />}
        </span>
      </div>
    </Card>
  );
});
