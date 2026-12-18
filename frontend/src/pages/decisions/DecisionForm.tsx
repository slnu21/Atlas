import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Plus, Save, X } from 'lucide-react';
import { Button, FormField, InfoTip, Modal, inputClass } from '../../components/ui';
import { Markdown } from '../../components/ui/Markdown';
import { IssuePicker } from '../../components/IssuePicker';
import { DevInfoPicker } from '../../components/DevInfoPicker';
import { WbsTreePicker } from '../../components/WbsTreePicker';
import { DecisionStatusPill } from '../../components/decisions/decisionMeta';
import { markdownEditHandlers } from '../../utils/markdownTextarea';
import { findItemName } from '../../utils/wbsHelpers';
import { DECISION_TYPES } from '../../utils/decisions';
import { isoOfDay, todayNum } from '../../utils/kanbanCard';
import type { Decision, DecisionInput, DecisionStatus, DecisionType, DevInfoItem, ImpactLevel, Issue, Meeting, Resource, WbsItem } from '../../types';

// 결정 작성·수정 창 — 변경이력·회의록 작성 창과 같은 2단: 왼쪽 메타·연결, 오른쪽 마크다운 세 칸(탭).

export interface DecisionRefs {
  wbs: WbsItem[];
  issues: Issue[];
  devInfo: DevInfoItem[];
  meetings: Meeting[];
  resources: Resource[];
}

interface Props {
  initial: Decision | null;
  /** 새로 만들 때 미리 채울 값 — 대체(이전 결정의 유형·영향·연결)·회의록 승격·변경이력 복사. */
  seed?: Partial<DecisionInput>;
  /** 창 제목을 바꿀 때(예: '새 결정으로 대체'). */
  heading?: string;
  /** 본문 맨 위 안내 띠. */
  notice?: ReactNode;
  refs: DecisionRefs;
  onSave: (data: DecisionInput) => Promise<void>;
  onCancel: () => void;
}

type Tab = 'content' | 'background' | 'alternatives';
const IMPACTS: ImpactLevel[] = ['Low', 'Medium', 'High', 'Critical'];

const toInput = (d: Decision | null): DecisionInput => ({
  title: d?.title ?? '',
  type: d?.type ?? 'Technical',
  status: d?.status ?? 'Accepted',
  decidedDate: d ? d.decidedDate?.slice(0, 10) ?? null : isoOfDay(todayNum()),
  content: d?.content ?? '',
  background: d?.background ?? '',
  alternatives: d?.alternatives ?? '',
  evidenceLinks: d?.evidenceLinks ?? '',
  sourceMeetingId: d?.sourceMeetingId ?? null,
  sourceText: d?.sourceText ?? '',
  deciderResourceId: d?.deciderResourceId ?? null,
  deciderName: d?.deciderName ?? '',
  consulted: d?.consulted ?? '',
  impact: d?.impact ?? 'Medium',
  reviewCondition: d?.reviewCondition ?? '',
  reviewDate: d?.reviewDate?.slice(0, 10) ?? null,
  wbsItemIds: d?.wbsItems.map((x) => x.id) ?? [],
  issueIds: d?.issues.map((x) => x.id) ?? [],
  devInfoItemIds: d?.devInfoItems.map((x) => x.id) ?? [],
});

export function DecisionForm({ initial, seed, heading, notice, refs, onSave, onCancel }: Props) {
  const { t } = useTranslation();
  const start = useMemo(() => ({ ...toInput(initial), ...seed }), [initial, seed]);
  const [f, setF] = useState<DecisionInput>(start);
  const [tab, setTab] = useState<Tab>('content');
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<'wbs' | 'issues' | 'devinfo' | null>(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof DecisionInput>(k: K, v: DecisionInput[K]) => setF((p) => ({ ...p, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify(start);

  const fixedStatus = initial && (initial.status === 'Superseded' || initial.status === 'Withdrawn');
  const missing = !f.title.trim() || !f.content.trim();
  const needDate = f.status === 'Accepted' && !f.decidedDate;

  const setStatus = (s: DecisionStatus) => {
    setF((p) => ({ ...p, status: s, decidedDate: s === 'Accepted' && !p.decidedDate ? isoOfDay(todayNum()) : p.decidedDate }));
  };

  const setDecider = (name: string) => {
    const hit = refs.resources.find((r) => r.name === name.trim());
    setF((p) => ({ ...p, deciderName: name, deciderResourceId: hit?.id ?? null }));
  };

  const submit = async () => {
    setTried(true);
    if (missing || needDate) {
      if (!f.content.trim()) setTab('content');
      return;
    }
    setSaving(true);
    try { await onSave(f); } finally { setSaving(false); }
  };

  const toggleId = (k: 'wbsItemIds' | 'issueIds' | 'devInfoItemIds', id: number) =>
    setF((p) => ({ ...p, [k]: p[k].includes(id) ? p[k].filter((x) => x !== id) : [...p[k], id] }));

  const issueTitle = (id: number) => refs.issues.find((i) => i.id === id)?.title ?? `#${id}`;
  const devTitle = (id: number) => refs.devInfo.find((i) => i.id === id)?.title ?? `#${id}`;

  const tokens = (key: 'wbs' | 'issues' | 'devinfo', ids: number[], label: (id: number) => string,
    field: 'wbsItemIds' | 'issueIds' | 'devInfoItemIds', picker: ReactNode) => (
    <FormField label={t(`decisions:form.${key}`)}>
      <div className="flex flex-wrap items-center gap-1">
        {ids.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 max-w-full bg-surface-2 border border-default rounded px-1.5 py-0.5 text-xs text-primary">
            <span className="truncate">{label(id)}</span>
            <button type="button" onClick={() => toggleId(field, id)} className="text-muted hover:text-on-danger" aria-label={t('decisions:form.remove', { title: label(id) })}>
              <X size={11} />
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={() => setOpen((o) => (o === key ? null : key))}
          className="inline-flex items-center gap-1 rounded border border-dashed border-default px-1.5 py-0.5 text-xs text-muted hover:text-primary"
          aria-expanded={open === key}
        >
          {open === key ? <ChevronDown size={11} /> : <Plus size={11} />}{t('decisions:form.add')}
        </button>
      </div>
      {open === key && <div className="mt-1 h-56">{picker}</div>}
    </FormField>
  );

  const md = (k: Tab) => {
    const field = k as 'content' | 'background' | 'alternatives';
    const value = f[field];
    return editing || !value ? (
      <textarea
        value={value}
        onChange={(e) => set(field, e.target.value)}
        {...markdownEditHandlers((v) => set(field, v))}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        placeholder={t(`decisions:form.${k}Placeholder`)}
        className={`${inputClass} resize-none font-mono flex-1 min-h-[16rem]`}
        autoFocus={editing}
        aria-label={t(`decisions:form.tab${k[0].toUpperCase()}${k.slice(1)}`)}
      />
    ) : (
      <div
        onClick={() => setEditing(true)}
        className="markdown-body markdown-body--wide flex-1 min-h-[16rem] overflow-y-auto cursor-text bg-surface-2 border border-default rounded-md px-3 py-2 hover:border-strong transition-colors"
      >
        <Markdown>{value}</Markdown>
      </div>
    );
  };

  return (
    <Modal
      open
      onClose={onCancel}
      title={heading ?? (initial ? t('decisions:form.editTitle') : t('decisions:form.newTitle'))}
      size="xxl"
      fixedHeight
      dirty={dirty}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} leadingIcon={<X size={16} />}>{t('common:cancel')}</Button>
          <Button variant="primary" onClick={submit} disabled={saving} leadingIcon={<Save size={16} />}>{t('common:save')}</Button>
        </>
      }
    >
      <div className="flex-1 min-h-0 overflow-y-auto -mx-2 px-2">
        {notice}
        {initial?.status === 'Accepted' && (
          <p className="mb-3 rounded-md bg-warning-soft text-on-warning text-xs px-3 py-2">{t('decisions:form.acceptedEditNote')}</p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-4 min-h-full">
          <div className="space-y-3">
            <FormField label={t('decisions:form.title')} required error={tried && !f.title.trim() ? t('decisions:form.required') : undefined}>
              <input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder={t('decisions:form.titlePlaceholder')} className={inputClass} maxLength={300} autoFocus={!initial} />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('decisions:form.type')} required>
                <select value={f.type} onChange={(e) => set('type', e.target.value as DecisionType)} className={inputClass}>
                  {DECISION_TYPES.map((v) => <option key={v} value={v}>{t(`decisions:type.${v}`)}</option>)}
                </select>
              </FormField>
              <FormField label={t('decisions:form.status')} required>
                {fixedStatus ? (
                  <div className="py-1.5"><DecisionStatusPill status={f.status} /></div>
                ) : (
                  <select value={f.status} onChange={(e) => setStatus(e.target.value as DecisionStatus)} className={inputClass}>
                    {(['Proposed', 'Accepted'] as DecisionStatus[]).map((v) => <option key={v} value={v}>{t(`decisions:status.${v}`)}</option>)}
                  </select>
                )}
              </FormField>
              <FormField
                label={t('decisions:form.decidedDate')}
                required={f.status === 'Accepted'}
                help={f.status === 'Proposed' ? t('decisions:form.decidedDateHint') : undefined}
                error={tried && needDate ? t('decisions:form.dateRequired') : undefined}
              >
                <input type="date" value={f.decidedDate ?? ''} onChange={(e) => set('decidedDate', e.target.value || null)} className={inputClass} />
              </FormField>
              <FormField label={t('decisions:form.impact')}>
                <select value={f.impact} onChange={(e) => set('impact', e.target.value as ImpactLevel)} className={inputClass}>
                  {IMPACTS.map((v) => <option key={v} value={v}>{t(`decisions:impact.${v}`)}</option>)}
                </select>
              </FormField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('decisions:form.decider')} help={t('decisions:form.deciderHint')}>
                <input list="decision-resources" value={f.deciderName} onChange={(e) => setDecider(e.target.value)} placeholder={t('decisions:form.deciderPlaceholder')} className={inputClass} maxLength={200} />
                <datalist id="decision-resources">
                  {refs.resources.map((r) => <option key={r.id} value={r.name} />)}
                </datalist>
              </FormField>
              <FormField label={t('decisions:form.consulted')}>
                <input value={f.consulted} onChange={(e) => set('consulted', e.target.value)} className={inputClass} maxLength={500} />
              </FormField>
              <FormField label={t('decisions:form.source')}>
                <select value={f.sourceMeetingId ?? ''} onChange={(e) => set('sourceMeetingId', e.target.value ? Number(e.target.value) : null)} className={inputClass}>
                  <option value="">{t('decisions:form.sourceNone')}</option>
                  {refs.meetings.map((m) => <option key={m.id} value={m.id}>{m.date.slice(0, 10)} {m.topic}</option>)}
                </select>
              </FormField>
              <FormField label={t('decisions:form.sourceText')}>
                <input value={f.sourceText} onChange={(e) => set('sourceText', e.target.value)} placeholder={t('decisions:form.sourceTextPlaceholder')} className={inputClass} maxLength={500} />
              </FormField>
            </div>
            {tokens('wbs', f.wbsItemIds, (id) => findItemName(id, refs.wbs), 'wbsItemIds',
              <WbsTreePicker items={refs.wbs} selectedId={null} excludeIds={new Set(f.wbsItemIds)} showRoot={false}
                onSelect={(id) => { if (id != null) toggleId('wbsItemIds', id); }} />)}
            {tokens('issues', f.issueIds, issueTitle, 'issueIds',
              <IssuePicker items={refs.issues} excludeIds={new Set(f.issueIds)} onSelect={(id) => toggleId('issueIds', id)} />)}
            {tokens('devinfo', f.devInfoItemIds, devTitle, 'devInfoItemIds',
              <DevInfoPicker items={refs.devInfo} excludeIds={new Set(f.devInfoItemIds)} onSelect={(id) => toggleId('devInfoItemIds', id)} />)}
            <FormField label={t('decisions:form.evidenceLinks')}>
              <textarea value={f.evidenceLinks} onChange={(e) => set('evidenceLinks', e.target.value)} rows={2} className={`${inputClass} resize-none`} />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('decisions:form.reviewCondition')}>
                <input value={f.reviewCondition} onChange={(e) => set('reviewCondition', e.target.value)} placeholder={t('decisions:form.reviewConditionPlaceholder')} className={inputClass} maxLength={500} />
              </FormField>
              <FormField label={t('decisions:form.reviewDate')}>
                <input type="date" value={f.reviewDate ?? ''} onChange={(e) => set('reviewDate', e.target.value || null)} className={inputClass} />
              </FormField>
            </div>
          </div>

          <div className="flex flex-col min-h-0">
            <div role="tablist" className="flex gap-1 border-b border-default mb-2 shrink-0">
              {(['content', 'background', 'alternatives'] as Tab[]).map((k) => {
                const label = t(`decisions:form.tab${k[0].toUpperCase()}${k.slice(1)}`);
                return (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tab === k}
                    onClick={() => { setTab(k); setEditing(false); }}
                    className={`px-3 py-1.5 text-sm border-b-2 -mb-px transition-colors ${tab === k ? 'border-accent text-primary font-semibold' : 'border-transparent text-secondary hover:text-primary'}`}
                  >
                    {label}{k === 'content' && <span className="text-on-danger ml-0.5">*</span>}
                    {k !== 'content' && f[k] && <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-accent align-middle" aria-hidden />}
                  </button>
                );
              })}
              <InfoTip content={t('decisions:form.markdownHint')} className="ml-auto self-center" />
            </div>
            {md(tab)}
            {tried && !f.content.trim() && (
              <p className="text-xs text-on-danger mt-1 shrink-0">{t('decisions:form.required')}</p>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
