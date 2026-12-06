import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, Plus, Scale, Search, Shuffle } from 'lucide-react';
import { Button, Card, EmptyState, FormField, Modal, Skeleton, inputClass } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { DecisionStatusPill, DecisionTypeTag, ImpactDot } from '../components/decisions/decisionMeta';
import { DECISION_TYPE_ICON } from '../components/decisions/decisionIcons';
import { DecisionDetail } from './decisions/DecisionDetail';
import { DecisionForm } from './decisions/DecisionForm';
import { DecisionChainModal } from './decisions/DecisionChainModal';
import { useDecisionRefs } from './decisions/useDecisionRefs';
import { decisionsApi } from '../api/decisions';
import { useCreateForm } from '../hooks/useCreateForm';
import { useCurrentProject } from '../hooks/useCurrentProject';
import { DECISION_TYPES, chainOf, filterDecisions, isLiveDecision, isReviewDue, type StatusFilter } from '../utils/decisions';
import { isoOfDay, todayNum } from '../utils/kanbanCard';
import type { Decision, DecisionInput, DecisionType } from '../types';

// 결정 기록(GitHub #7) — 시안 A: 왼쪽 목록, 오른쪽 고른 결정. 기본 거르기는 '유효한 것'(제안·확정).

const toInput = (d: Decision): DecisionInput => ({
  title: d.title, type: d.type, status: d.status, decidedDate: d.decidedDate?.slice(0, 10) ?? null,
  content: d.content, background: d.background, alternatives: d.alternatives, evidenceLinks: d.evidenceLinks,
  sourceMeetingId: d.sourceMeetingId, sourceText: d.sourceText, deciderResourceId: d.deciderResourceId,
  deciderName: d.deciderName, consulted: d.consulted, impact: d.impact, reviewCondition: d.reviewCondition,
  reviewDate: d.reviewDate?.slice(0, 10) ?? null,
  wbsItemIds: d.wbsItems.map((x) => x.id), issueIds: d.issues.map((x) => x.id), devInfoItemIds: d.devInfoItems.map((x) => x.id),
});

export function DecisionsPage() {
  const { t } = useTranslation();
  const { projectId } = useParams<{ projectId: string }>();
  const pid = Number(projectId);
  const project = useCurrentProject();
  const [searchParams, setSearchParams] = useSearchParams();
  const todayIso = isoOfDay(todayNum());

  const [items, setItems] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [status, setStatus] = useState<StatusFilter>('live');
  const [type, setType] = useState<DecisionType | null>(null);
  const [reviewDue, setReviewDue] = useState(false);
  const [keyword, setKeyword] = useState('');
  // supersedes 가 있으면 '새 결정으로 대체' 창(새 결정, 이전 결정의 유형·영향·연결을 미리 채움).
  const [form, setForm] = useState<{ initial: Decision | null; supersedes?: Decision } | null>(null);
  const { refs, ensure: ensureRefs } = useDecisionRefs(pid);
  const [chainFor, setChainFor] = useState<number | null>(null);
  const [withdrawing, setWithdrawing] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    decisionsApi.getByProject(pid)
      .then(setItems)
      .catch((e) => setError(e))
      .finally(() => setLoading(false));
  }, [pid]);
  useEffect(() => { load(); }, [load]);

  const openForm = (initial: Decision | null, supersedes?: Decision) => {
    setForm({ initial, supersedes });
    ensureRefs();
  };
  useCreateForm(() => openForm(null));

  // ?highlight=id — 작업·이슈 상세나 활동 피드에서 넘어온 경우 그 결정을 고른다(숨김 상태면 '전체'로).
  const highlight = searchParams.get('highlight');
  useEffect(() => {
    if (!highlight || loading) return;
    const id = Number(highlight);
    const hit = items.find((d) => d.id === id);
    if (hit) {
      setSelected(id);
      if (!isLiveDecision(hit.status)) setStatus('all');
      window.setTimeout(() => document.querySelector(`[data-decision-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }), 50);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('highlight');
    setSearchParams(next, { replace: true });
  }, [highlight, loading, items, searchParams, setSearchParams]);

  const list = useMemo(() => filterDecisions(items, { status, type, reviewDue, keyword }, todayIso),
    [items, status, type, reviewDue, keyword, todayIso]);
  const hiddenCount = useMemo(() => items.filter((d) => !isLiveDecision(d.status)).length, [items]);
  const dueCount = useMemo(() => items.filter((d) => isReviewDue(d, todayIso)).length, [items, todayIso]);
  const current = list.find((d) => d.id === selected) ?? list[0] ?? null;
  const chain = useMemo(() => (current ? chainOf(current.id, items) : []), [current, items]);
  // 대체 창의 미리 채움 — 유형·영향·연결만. 본문은 비워 바뀐 내용만 쓰게 한다.
  const supersedeSeed = useMemo(() => {
    const p = form?.supersedes;
    return p ? {
      type: p.type, impact: p.impact, status: 'Accepted' as const, decidedDate: todayIso,
      wbsItemIds: p.wbsItems.map((x) => x.id), issueIds: p.issues.map((x) => x.id), devInfoItemIds: p.devInfoItems.map((x) => x.id),
    } : undefined;
  }, [form?.supersedes, todayIso]);

  const replace = (d: Decision) => {
    setItems((prev) => (prev.some((x) => x.id === d.id) ? prev.map((x) => (x.id === d.id ? d : x)) : [d, ...prev]));
    setSelected(d.id);
  };

  const save = async (data: DecisionInput) => {
    const initial = form?.initial;
    const prev = form?.supersedes;
    if (prev) {
      // 이전 결정의 상태도 바뀌므로 목록을 다시 받는다.
      const saved = await decisionsApi.supersede(pid, prev.id, data);
      setForm(null);
      setItems(await decisionsApi.getByProject(pid));
      setSelected(saved.id);
      return;
    }
    const saved = initial
      ? await decisionsApi.update(pid, initial.id, { ...data, updatedAt: initial.updatedAt })
      : await decisionsApi.create(pid, data);
    setForm(null);
    // 대체하려던 제안을 확정하면 이전 결정이 '대체됨'이 된다 — 그땐 목록 전체를 새로.
    if (saved.supersedesId != null && saved.status === 'Accepted' && initial?.status !== 'Accepted') {
      setItems(await decisionsApi.getByProject(pid));
      setSelected(saved.id);
    } else replace(saved);
  };

  const accept = async (d: Decision) => {
    if (!await confirmDialog({
      title: t('decisions:acceptConfirm.title'),
      message: t('decisions:acceptConfirm.message', { date: todayIso }),
      confirmLabel: t('decisions:acceptConfirm.confirm'),
    })) return;
    try {
      const saved = await decisionsApi.update(pid, d.id, { ...toInput(d), status: 'Accepted', decidedDate: d.decidedDate?.slice(0, 10) ?? todayIso, updatedAt: d.updatedAt });
      if (saved.supersedesId != null) { setItems(await decisionsApi.getByProject(pid)); setSelected(saved.id); }
      else replace(saved);
    } catch { /* client.ts 토스트 */ }
  };

  const withdraw = async () => {
    if (!withdrawing) return;
    try {
      replace(await decisionsApi.withdraw(pid, withdrawing.id, reason));
      setWithdrawing(null);
    } catch { /* client.ts 토스트 */ }
  };

  const remove = async (d: Decision) => {
    if (!await confirmDialog({
      title: t('decisions:delete.title'),
      message: t('decisions:delete.message', { title: d.title }),
      confirmLabel: t('common:delete'),
      danger: true,
    })) return;
    try {
      await decisionsApi.delete(pid, d.id);
      // 확정된 대체 결정을 지우면 이전 결정이 확정으로 돌아온다 — 목록을 새로.
      if (d.supersedesId != null) setItems(await decisionsApi.getByProject(pid));
      else setItems((prev) => prev.filter((x) => x.id !== d.id));
      setSelected(d.supersedesId ?? null);
    } catch { /* client.ts 토스트 */ }
  };

  const go = (id: number) => {
    const hit = items.find((d) => d.id === id);
    if (hit && !isLiveDecision(hit.status)) setStatus('all');
    setSelected(id);
  };

  const segBtn = (k: StatusFilter, label: string) => (
    <button
      key={k}
      type="button"
      onClick={() => setStatus(k)}
      aria-pressed={status === k}
      className={`px-3 py-1 rounded-md text-xs whitespace-nowrap transition-colors ${status === k ? 'bg-surface text-primary font-semibold shadow-sm' : 'text-secondary hover:text-primary'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        icon={<Scale size={18} />}
        breadcrumb={project?.name}
        title={t('decisions:title')}
        actions={<Button variant="primary" onClick={() => openForm(null)} leadingIcon={<Plus size={16} />}>{t('decisions:newBtn')}</Button>}
      />
      <p className="text-xs text-muted -mt-2">{t('decisions:intent')}</p>

      {loading && (
        <Card padding="spacious">
          <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={56} />)}</div>
        </Card>
      )}
      {!loading && error != null && <Card padding="spacious"><EmptyState error={error} onRetry={load} /></Card>}

      {!loading && !error && items.length === 0 && (
        <Card padding="spacious">
          <EmptyState
            icon={<Scale size={32} />}
            title={t('decisions:empty.none')}
            description={t('decisions:empty.noneDesc')}
            action={<Button variant="primary" onClick={() => openForm(null)} leadingIcon={<Plus size={16} />}>{t('decisions:newBtn')}</Button>}
          />
        </Card>
      )}

      {!loading && !error && items.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('decisions:filter.search')}
                className={`${inputClass} pl-7 py-1.5 text-sm w-56`}
              />
            </label>
            <div className="flex rounded-lg border border-default bg-surface-2 p-0.5" role="group">
              {segBtn('live', t('decisions:filter.live'))}
              {segBtn('Proposed', t('decisions:filter.proposed'))}
              {segBtn('all', t('decisions:filter.all'))}
            </div>
            <div className="flex flex-wrap gap-1">
              {DECISION_TYPES.map((k) => {
                const Icon = DECISION_TYPE_ICON[k];
                const on = type === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setType(on ? null : k)}
                    aria-pressed={on}
                    aria-label={t('decisions:filter.typeAria', { type: t(`decisions:type.${k}`) })}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs whitespace-nowrap transition-colors ${on ? 'bg-accent-soft border-accent text-accent font-semibold' : 'border-default bg-surface text-secondary hover:text-primary'}`}
                  >
                    <Icon size={12} aria-hidden />{t(`decisions:type.${k}`)}
                  </button>
                );
              })}
            </div>
            {dueCount > 0 && (
              <button
                type="button"
                onClick={() => setReviewDue((v) => !v)}
                aria-pressed={reviewDue}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap text-on-warning ${reviewDue ? 'bg-warning-soft border-warning' : 'border-warning/40 bg-surface'}`}
              >
                <Bell size={12} aria-hidden />{t('decisions:filter.reviewDue')} {dueCount}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)] gap-4 items-start">
            <div className="flex flex-col gap-1.5">
              {list.length === 0 && (
                <Card padding="normal"><EmptyState title={t('decisions:empty.filtered')} description={t('decisions:empty.filteredDesc')} /></Card>
              )}
              {list.map((d) => {
                const sel = current?.id === d.id;
                const live = isLiveDecision(d.status);
                return (
                  <button
                    key={d.id}
                    type="button"
                    data-decision-id={d.id}
                    onClick={() => setSelected(d.id)}
                    aria-current={sel ? 'true' : undefined}
                    className={`relative text-left rounded-lg border bg-surface px-3.5 py-2.5 shadow-sm transition-colors hover:border-strong ${sel ? 'border-accent' : 'border-default'} ${live ? '' : 'opacity-65'}`}
                  >
                    {sel && <span className="absolute left-[-1px] top-2 bottom-2 w-[3px] rounded bg-accent" aria-hidden />}
                    <span className="flex items-center gap-2 mb-0.5">
                      <DecisionTypeTag type={d.type} />
                      <span className="ml-auto text-[11px] text-muted tabular-nums">{d.decidedDate?.slice(0, 10) ?? t('decisions:list.proposing')}</span>
                    </span>
                    <span className={`block text-[13.5px] font-semibold leading-snug text-primary break-words ${live ? '' : 'line-through decoration-[var(--border-strong)]'}`}>{d.title}</span>
                    <span className="flex flex-wrap items-center gap-2 mt-1.5">
                      <DecisionStatusPill status={d.status} />
                      <ImpactDot impact={d.impact} />
                      {d.wbsItems.length > 0 && <span className="text-[11px] text-muted">{t('decisions:list.wbsCount', { count: d.wbsItems.length })}</span>}
                      {d.issues.length > 0 && <span className="text-[11px] text-muted">{t('decisions:list.issueCount', { count: d.issues.length })}</span>}
                      {isReviewDue(d, todayIso) && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-on-warning"><Bell size={11} aria-hidden />{t('decisions:filter.reviewDue')}</span>
                      )}
                    </span>
                  </button>
                );
              })}
              {status === 'live' && hiddenCount > 0 && (
                <button type="button" onClick={() => setStatus('all')} className="self-start px-1 py-1.5 text-xs text-accent hover:underline">
                  {t('decisions:filter.showHidden', { count: hiddenCount })}
                </button>
              )}
            </div>

            <Card padding="spacious" className="lg:sticky lg:top-4">
              {current ? (
                <DecisionDetail
                  d={current}
                  chain={chain}
                  todayIso={todayIso}
                  onEdit={() => openForm(current)}
                  onSupersede={() => openForm(null, current)}
                  onShowChain={() => setChainFor(current.id)}
                  onAccept={() => accept(current)}
                  onWithdraw={() => { setReason(''); setWithdrawing(current); }}
                  onDelete={() => remove(current)}
                  onGo={go}
                />
              ) : (
                <p className="text-sm text-muted">{t('decisions:empty.select')}</p>
              )}
            </Card>
          </div>
        </>
      )}

      {form && refs && (
        <DecisionForm
          initial={form.initial}
          seed={supersedeSeed}
          heading={form.supersedes ? t('decisions:supersede.title') : undefined}
          notice={form.supersedes && (
            <p className="mb-3 flex items-start gap-2 rounded-md bg-accent-soft text-primary text-xs px-3 py-2">
              <Shuffle size={13} className="mt-0.5 shrink-0" aria-hidden />
              <span>{t('decisions:supersede.notice', { id: form.supersedes.id, title: form.supersedes.title })}</span>
            </p>
          )}
          refs={refs}
          onSave={save}
          onCancel={() => setForm(null)}
        />
      )}

      {chainFor != null && (
        <DecisionChainModal chain={chainOf(chainFor, items)} onClose={() => setChainFor(null)} onGo={go} />
      )}

      {withdrawing && (
        <Modal
          open
          onClose={() => setWithdrawing(null)}
          size="sm"
          title={t('decisions:withdraw.title')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setWithdrawing(null)}>{t('common:cancel')}</Button>
              <Button variant="primary" onClick={withdraw}>{t('decisions:withdraw.confirm')}</Button>
            </>
          }
        >
          <p className="text-sm text-secondary mb-3">{t('decisions:withdraw.message', { title: withdrawing.title })}</p>
          <FormField label={t('decisions:withdraw.reason')}>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('decisions:withdraw.reasonPlaceholder')} className={inputClass} maxLength={500} autoFocus />
          </FormField>
        </Modal>
      )}
    </div>
  );
}
