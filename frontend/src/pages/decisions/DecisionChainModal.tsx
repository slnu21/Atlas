import { useTranslation } from 'react-i18next';
import { ArrowRight, Shuffle, User } from 'lucide-react';
import { Modal } from '../../components/ui';
import { Markdown } from '../../components/ui/Markdown';
import { DecisionStatusPill, DecisionTypeTag } from '../../components/decisions/decisionMeta';
import { firstLine } from '../../utils/changelogTriage';
import { isLiveDecision } from '../../utils/decisions';
import type { Decision } from '../../types';

// 사슬 전체 보기 — 처음 결정부터 지금 결정까지. 결정 사이에 '왜 바뀌었나' = 새 결정의 배경 첫 줄(따로 쓰는 칸 없음).
interface Props {
  chain: Decision[];
  onClose: () => void;
  onGo: (id: number) => void;
}

export function DecisionChainModal({ chain, onClose, onGo }: Props) {
  const { t } = useTranslation();
  const first = chain[0];
  const last = chain[chain.length - 1];
  return (
    <Modal open onClose={onClose} size="lg" title={t('decisions:chain.modalTitle', { count: chain.length, changes: chain.length - 1 })}>
      <p className="text-xs text-muted mb-4">
        {t('decisions:chain.span', { from: first.decidedDate?.slice(0, 10) ?? '—', to: last.decidedDate?.slice(0, 10) ?? t('decisions:list.proposing') })}
      </p>
      <ol>
        {chain.map((c, i) => {
          const latest = i === chain.length - 1 && isLiveDecision(c.status);
          const why = firstLine(c.background);
          return (
            <li key={c.id}>
              {i > 0 && (
                <div className="ml-[11px] border-l-2 border-dashed border-default pl-6 py-2 text-xs text-secondary">
                  <span className="inline-flex items-center gap-1">
                    <ArrowRight size={12} aria-hidden />
                    <b className="text-primary">{c.decidedDate?.slice(0, 10) ?? t('decisions:list.proposing')}</b>
                    {t('decisions:chain.replaced', { from: chain[i - 1].id, to: c.id })}
                  </span>
                  <span className="block text-muted mt-0.5">{t('decisions:chain.why')}: {why || t('decisions:chain.noWhy')}</span>
                </div>
              )}
              <div className="relative pl-9">
                <span
                  className={`absolute left-0 top-2.5 w-6 h-6 rounded-full border-2 flex items-center justify-center text-[11px] font-bold ${latest ? 'bg-accent border-accent text-on-accent' : 'bg-surface border-strong text-muted'}`}
                  aria-hidden
                >{i + 1}</span>
                <button
                  type="button"
                  onClick={() => { onGo(c.id); onClose(); }}
                  className={`w-full text-left rounded-lg border bg-surface px-3.5 py-2.5 shadow-sm hover:border-strong transition-colors ${latest ? 'border-accent' : 'border-default'}`}
                >
                  <span className="flex flex-wrap items-center gap-2 mb-0.5">
                    <DecisionStatusPill status={c.status} />
                    <DecisionTypeTag type={c.type} />
                    <span className="ml-auto text-[11px] text-muted tabular-nums">#{c.id} · {c.decidedDate?.slice(0, 10) ?? t('decisions:list.proposing')}</span>
                  </span>
                  <span className={`block text-sm font-semibold break-words ${latest ? 'text-primary' : 'text-secondary'}`}>{c.title}</span>
                  <span className="block markdown-body text-[12.5px] text-secondary mt-1 line-clamp-3"><Markdown>{c.content}</Markdown></span>
                  {(c.deciderName || c.consulted) && (
                    <span className="flex items-center gap-1 text-[11.5px] text-muted mt-1.5">
                      <User size={11} aria-hidden />
                      {[c.deciderName && t('decisions:chain.decider', { name: c.deciderName }), c.consulted && t('decisions:chain.consulted', { names: c.consulted })].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 flex items-center gap-1.5 text-[11.5px] text-muted"><Shuffle size={12} aria-hidden />{t('decisions:chain.hint')}</p>
    </Modal>
  );
}
