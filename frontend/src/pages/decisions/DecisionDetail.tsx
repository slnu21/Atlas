import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Bell, CheckCircle2, Code2, Link2, MessageSquare, Pencil, RotateCcw, Shuffle, Trash2, User, type LucideIcon } from 'lucide-react';
import { Button } from '../../components/ui';
import { Markdown } from '../../components/ui/Markdown';
import { DecisionStatusPill, DecisionTypeTag, ImpactDot } from '../../components/decisions/decisionMeta';
import { isLiveDecision, isReviewDue } from '../../utils/decisions';
import type { Decision, DecisionLinkRef } from '../../types';

// 결정 상세 — 결정 내용을 맨 위에 강조, 그 아래 배경·버린 대안·다시 검토. 오른쪽 열은 연결.
interface Props {
  d: Decision;
  todayIso: string;
  onEdit: () => void;
  onAccept: () => void;
  onWithdraw: () => void;
  onDelete: () => void;
  onGo: (id: number) => void;
}

const DOT: Record<string, string> = {
  Done: 'var(--success)', Resolved: 'var(--success)', Closed: 'var(--success)',
  InProgress: 'var(--accent)', Open: 'var(--warning)',
};

function LinkBlock({ icon: Icon, label, items, statusNs, onOpen }: {
  icon: LucideIcon; label: string; items: DecisionLinkRef[]; statusNs?: 'wbs' | 'issue'; onOpen: (id: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="mb-4">
      <h4 className="flex items-center gap-1.5 text-[11.5px] font-semibold text-muted mb-1.5">
        <Icon size={12} aria-hidden />{label}<span className="font-normal">{items.length}</span>
      </h4>
      {items.length === 0 ? (
        <p className="text-xs text-muted italic">{t('decisions:detail.noLinks')}</p>
      ) : (
        <ul className="space-y-1">
          {items.map((x) => (
            <li key={x.id}>
              <button
                type="button"
                onClick={() => onOpen(x.id)}
                className="w-full flex items-center gap-2 rounded-md bg-surface-2 px-2 py-1.5 text-left text-[12.5px] text-primary hover:bg-surface-3 transition-colors"
                title={t('decisions:detail.goTo', { title: x.title })}
              >
                {statusNs && x.status && x.status in DOT && <i className="block w-[7px] h-[7px] rounded-full shrink-0" style={{ background: DOT[x.status] }} aria-hidden />}
                <span className="flex-1 truncate">{x.title}</span>
                {statusNs && x.status && <span className="text-[10.5px] text-muted shrink-0">{t(`status:${statusNs}.${x.status}`, { defaultValue: x.status })}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h4 className="text-[11.5px] font-semibold text-muted mb-1.5">{title}</h4>
      {children}
    </section>
  );
}

export function DecisionDetail({ d, todayIso, onEdit, onAccept, onWithdraw, onDelete, onGo }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pid = d.projectId;
  const due = isReviewDue(d, todayIso);
  const edited = d.updatedAt && d.createdAt && d.updatedAt.slice(0, 16) !== d.createdAt.slice(0, 16);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <DecisionStatusPill status={d.status} />
        <DecisionTypeTag type={d.type} />
        <ImpactDot impact={d.impact} />
        <span className="text-[11px] text-muted">#{d.id}</span>
        {edited && <span className="text-[11px] text-muted">· {t('decisions:detail.edited', { date: d.updatedAt.slice(0, 10) })}</span>}
      </div>
      <h2 className="text-lg font-bold text-primary leading-snug mb-1.5 break-words">{d.title}</h2>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-secondary">
        <span><span className="text-muted mr-1">{t('decisions:detail.decidedDate')}</span>{d.decidedDate?.slice(0, 10) ?? <span className="text-muted">{t('decisions:detail.proposing')}</span>}</span>
        {d.deciderName && <span className="inline-flex items-center gap-1"><span className="text-muted">{t('decisions:detail.decider')}</span><User size={11} aria-hidden />{d.deciderName}</span>}
        {d.consulted && <span><span className="text-muted mr-1">{t('decisions:detail.consulted')}</span>{d.consulted}</span>}
        {(d.sourceMeetingId != null || d.sourceText) && (
          <span className="inline-flex items-center gap-1">
            <span className="text-muted">{t('decisions:detail.source')}</span>
            {d.sourceMeetingId != null && (
              <button type="button" className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => navigate(`/projects/${pid}/meetings?highlight=${d.sourceMeetingId}`)}>
                <MessageSquare size={11} aria-hidden />{d.sourceMeetingTopic ?? `#${d.sourceMeetingId}`}
              </button>
            )}
            {d.sourceText && <span>{d.sourceMeetingId != null ? `· ${d.sourceText}` : d.sourceText}</span>}
          </span>
        )}
      </div>

      {d.status === 'Superseded' && d.supersededById != null && (
        <button type="button" onClick={() => onGo(d.supersededById!)} className="mt-3 w-full flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-left text-xs text-secondary hover:text-primary">
          <Shuffle size={13} aria-hidden />{t('decisions:detail.supersededBy', { id: d.supersededById })}
        </button>
      )}
      {d.status === 'Withdrawn' && (
        <p className="mt-3 flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-xs text-secondary">
          <RotateCcw size={13} aria-hidden />
          {d.withdrawnReason ? t('decisions:detail.withdrawnWithReason', { reason: d.withdrawnReason }) : t('decisions:detail.withdrawn')}
        </p>
      )}

      <div className="flex flex-wrap gap-1.5 mt-3">
        <Button variant="secondary" size="sm" onClick={onEdit} leadingIcon={<Pencil size={13} />}>{t('decisions:detail.edit')}</Button>
        {d.status === 'Proposed' && <Button variant="primary" size="sm" onClick={onAccept} leadingIcon={<CheckCircle2 size={13} />}>{t('decisions:detail.accept')}</Button>}
        {isLiveDecision(d.status) && <Button variant="secondary" size="sm" onClick={onWithdraw} leadingIcon={<RotateCcw size={13} />}>{t('decisions:detail.withdraw')}</Button>}
        <Button variant="ghost" size="sm" onClick={onDelete} leadingIcon={<Trash2 size={13} />}>{t('decisions:detail.delete')}</Button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_15rem] gap-5 mt-4 pt-4 border-t border-default">
        <div className="min-w-0">
          <Section title={t('decisions:detail.content')}>
            <div className="markdown-body rounded-lg border px-3 py-2" style={{ background: 'color-mix(in srgb, var(--accent) 6%, var(--bg-surface))', borderColor: 'color-mix(in srgb, var(--accent) 22%, transparent)' }}>
              <Markdown>{d.content}</Markdown>
            </div>
          </Section>
          {d.background && <Section title={t('decisions:detail.background')}><div className="markdown-body"><Markdown>{d.background}</Markdown></div></Section>}
          {d.alternatives && <Section title={t('decisions:detail.alternatives')}><div className="markdown-body"><Markdown>{d.alternatives}</Markdown></div></Section>}
          {(d.reviewCondition || d.reviewDate) && (
            <Section title={t('decisions:detail.review')}>
              <p className={`flex items-start gap-2 rounded-md px-3 py-2 text-[12.5px] ${due ? 'bg-warning-soft text-primary' : 'bg-surface-2 text-secondary'}`}>
                <Bell size={13} className={`mt-0.5 shrink-0 ${due ? 'text-on-warning' : ''}`} aria-hidden />
                <span>
                  {d.reviewCondition}
                  {d.reviewDate && <>{d.reviewCondition && ' · '}<b>{d.reviewDate.slice(0, 10)}</b>{due && ` (${t('decisions:detail.reviewOverdue')})`}</>}
                </span>
              </p>
            </Section>
          )}
          {d.evidenceLinks && (
            <Section title={t('decisions:detail.evidenceLinks')}>
              <div className="markdown-body text-[12.5px]"><Markdown>{d.evidenceLinks}</Markdown></div>
            </Section>
          )}
        </div>
        <aside>
          <LinkBlock icon={Link2} label={t('decisions:detail.wbs')} items={d.wbsItems} statusNs="wbs" onOpen={(id) => navigate(`/projects/${pid}/wbs?highlight=${id}`)} />
          <LinkBlock icon={AlertCircle} label={t('decisions:detail.issues')} items={d.issues} statusNs="issue" onOpen={(id) => navigate(`/projects/${pid}/issues?highlight=${id}`)} />
          <LinkBlock icon={Code2} label={t('decisions:detail.devinfo')} items={d.devInfoItems} onOpen={(id) => navigate(`/projects/${pid}/devinfo?highlight=${id}`)} />
        </aside>
      </div>
    </div>
  );
}
