import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Bell, CheckCircle2, Code2, Link2, MessageSquare, Pencil, RotateCcw, Shuffle, Trash2, User, type LucideIcon } from 'lucide-react';
import { Button } from '../../components/ui';
import { Markdown } from '../../components/ui/Markdown';
import { DecisionStatusPill, DecisionTypeTag, ImpactDot } from '../../components/decisions/decisionMeta';
import { canSupersede, isLiveDecision, isReviewDue } from '../../utils/decisions';
import type { Decision, DecisionLinkRef } from '../../types';

// 결정 상세 — 결정 내용을 맨 위에 강조, 그 아래 배경·버린 대안·다시 검토. 오른쪽 열은 연결.
interface Props {
  d: Decision;
  /** 이 결정이 속한 대체 사슬(처음 → 지금). 사슬이 없으면 [d]. */
  chain: Decision[];
  todayIso: string;
  onEdit: () => void;
  onSupersede: () => void;
  onShowChain: () => void;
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

function ChainBlock({ d, chain, onGo, onShowChain }: { d: Decision; chain: Decision[]; onGo: (id: number) => void; onShowChain: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="mb-4">
      <h4 className="flex items-center gap-1.5 text-[11.5px] font-semibold text-muted mb-1.5">
        <Shuffle size={12} aria-hidden />{t('decisions:chain.title')}<span className="font-normal">{chain.length}</span>
      </h4>
      <ol className="border-l-2 border-default ml-1.5 pl-3 space-y-1.5">
        {chain.map((c) => {
          const self = c.id === d.id;
          const latest = c.id === chain[chain.length - 1].id;
          return (
            <li key={c.id} className="relative text-xs">
              <span
                className={`absolute -left-[18px] top-1 w-2 h-2 rounded-full border-2 ${latest && isLiveDecision(c.status) ? 'bg-accent border-accent' : 'bg-surface border-strong'}`}
                aria-hidden
              />
              {self ? (
                <span className="font-semibold text-primary break-words">#{c.id} {c.title}</span>
              ) : (
                <button type="button" onClick={() => onGo(c.id)} className={`text-left break-words hover:underline ${isLiveDecision(c.status) ? 'text-accent' : 'text-muted line-through'}`}>
                  #{c.id} {c.title}
                </button>
              )}
              <span className="block text-[11px] text-muted">
                {c.decidedDate?.slice(0, 10) ?? t('decisions:list.proposing')}
                {self && ` · ${t('decisions:chain.viewing')}`}
                {!self && latest && isLiveDecision(c.status) && ` · ${t('decisions:chain.current')}`}
              </span>
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={onShowChain} className="mt-1.5 text-xs text-accent hover:underline">{t('decisions:chain.showAll')}</button>
    </div>
  );
}

export function DecisionDetail({ d, chain, todayIso, onEdit, onSupersede, onShowChain, onAccept, onWithdraw, onDelete, onGo }: Props) {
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
        {d.supersedesId != null && (
          <span className="inline-flex items-center gap-1">
            <span className="text-muted">{t('decisions:detail.previous')}</span>
            <button type="button" className="text-accent hover:underline break-words text-left" onClick={() => onGo(d.supersedesId!)}>
              #{d.supersedesId} {chain.find((c) => c.id === d.supersedesId)?.title ?? ''}
            </button>
          </span>
        )}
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

      {d.status === 'Superseded' && d.supersededById != null && (() => {
        const latest = chain[chain.length - 1];
        const target = latest && latest.id !== d.id ? latest : null;
        return (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-default bg-surface-2 px-3 py-2 text-xs text-secondary">
            <Shuffle size={13} className="shrink-0" aria-hidden />
            <span className="flex-1 min-w-[12rem]">
              <b className="text-primary">{t('decisions:detail.supersededTitle')}</b>{' '}
              {target
                ? t('decisions:detail.supersededLatest', { date: target.decidedDate?.slice(0, 10) ?? t('decisions:list.proposing'), id: target.id, title: target.title })
                : t('decisions:detail.supersededBy', { id: d.supersededById })}
            </span>
            <Button variant="secondary" size="sm" onClick={() => onGo(target?.id ?? d.supersededById!)}>{t('decisions:detail.goLatest')}</Button>
          </div>
        );
      })()}
      {d.status === 'Withdrawn' && (
        <p className="mt-3 flex items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-xs text-secondary">
          <RotateCcw size={13} aria-hidden />
          {d.withdrawnReason ? t('decisions:detail.withdrawnWithReason', { reason: d.withdrawnReason }) : t('decisions:detail.withdrawn')}
        </p>
      )}

      <div className="flex flex-wrap gap-1.5 mt-3">
        {canSupersede(d) && <Button variant="primary" size="sm" onClick={onSupersede} leadingIcon={<Shuffle size={13} />}>{t('decisions:detail.supersede')}</Button>}
        <Button variant="secondary" size="sm" onClick={onEdit} leadingIcon={<Pencil size={13} />}>{d.status === 'Accepted' ? t('decisions:detail.editTypo') : t('decisions:detail.edit')}</Button>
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
          {chain.length > 1 && <ChainBlock d={d} chain={chain} onGo={onGo} onShowChain={onShowChain} />}
          <LinkBlock icon={Link2} label={t('decisions:detail.wbs')} items={d.wbsItems} statusNs="wbs" onOpen={(id) => navigate(`/projects/${pid}/wbs?highlight=${id}`)} />
          <LinkBlock icon={AlertCircle} label={t('decisions:detail.issues')} items={d.issues} statusNs="issue" onOpen={(id) => navigate(`/projects/${pid}/issues?highlight=${id}`)} />
          <LinkBlock icon={Code2} label={t('decisions:detail.devinfo')} items={d.devInfoItems} onOpen={(id) => navigate(`/projects/${pid}/devinfo?highlight=${id}`)} />
        </aside>
      </div>
    </div>
  );
}
