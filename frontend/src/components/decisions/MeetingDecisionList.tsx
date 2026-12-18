import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { CheckSquare, Scale } from 'lucide-react';
import { toast } from 'sonner';
import { Button, FormField, InfoTip, Modal, inputClass } from '../ui';
import { DecisionForm } from '../../pages/decisions/DecisionForm';
import { useDecisionRefs } from '../../pages/decisions/useDecisionRefs';
import { decisionsApi } from '../../api/decisions';
import { DECISION_TYPES, attendeeNames, promotedByText, titleFromText } from '../../utils/decisions';
import type { Decision, DecisionInput, DecisionStatus, DecisionType, Meeting } from '../../types';

// 회의록 상세의 결정 사항 — 항목마다 '결정 기록으로', 이미 승격된 문장엔 배지(#7 6.2).
// '승격됨'은 회의록에 저장하지 않고 결정 쪽 출처(회의 + 문장)로 계산한다.

interface Props {
  meeting: Meeting;
  projectId: number;
  decisions: string[];
}

interface BulkRow { index: number; text: string; title: string; type: DecisionType }

export function MeetingDecisionList({ meeting, projectId, decisions }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [linked, setLinked] = useState<Decision[]>([]);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [single, setSingle] = useState<number | null>(null);
  const [bulk, setBulk] = useState<BulkRow[] | null>(null);
  const [bulkStatus, setBulkStatus] = useState<DecisionStatus>('Accepted');
  const [busy, setBusy] = useState(false);
  const { refs, ensure } = useDecisionRefs(projectId);

  const reload = useCallback(() => {
    decisionsApi.byMeeting(meeting.id).then(setLinked).catch(() => setLinked([]));
  }, [meeting.id]);
  useEffect(() => { reload(); }, [reload]);

  const promoted = useMemo(() => promotedByText(linked), [linked]);
  const date = meeting.date.slice(0, 10);
  const consulted = attendeeNames(meeting.attendees);

  const seed = useMemo<Partial<DecisionInput> | undefined>(() => {
    if (single == null) return undefined;
    const text = decisions[single];
    return {
      title: titleFromText(text), content: text, status: 'Accepted', decidedDate: date,
      sourceMeetingId: meeting.id, sourceText: text, consulted,
    };
  }, [single, decisions, date, meeting.id, consulted]);

  const openSingle = (i: number) => { setSingle(i); ensure(); };

  const saveSingle = async (data: DecisionInput) => {
    const d = await decisionsApi.create(projectId, data);
    toast.success(t('decisions:promote.done', { id: d.id }));
    setSingle(null);
    reload();
  };

  const togglePick = (i: number) => setPicked((p) => {
    const n = new Set(p);
    if (n.has(i)) n.delete(i); else n.add(i);
    return n;
  });

  const openBulk = () => setBulk([...picked].sort((a, b) => a - b)
    .map((i) => ({ index: i, text: decisions[i], title: titleFromText(decisions[i]), type: 'Other' as DecisionType })));

  const runBulk = async () => {
    if (!bulk) return;
    setBusy(true);
    let ok = 0;
    for (const r of bulk) {
      try {
        await decisionsApi.promoteFromMeeting(projectId, meeting.id, { index: r.index, text: r.text, title: r.title, type: r.type, status: bulkStatus });
        ok++;
      } catch { /* client.ts 토스트 — 나머지는 계속 */ }
    }
    setBusy(false);
    if (ok > 0) toast.success(t('decisions:promote.bulkDone', { count: ok }));
    setBulk(null);
    setPicked(new Set());
    setPicking(false);
    reload();
  };

  const open = decisions.map((_, i) => i).filter((i) => !promoted.has(decisions[i]));

  return (
    <div>
      <div className="flex items-center gap-2 mb-1">
        <p className="text-xs text-muted font-medium">{t('meetings:detail.decisions')}</p>
        {open.length > 1 && (
          <button
            type="button"
            onClick={() => { setPicking((v) => !v); setPicked(new Set()); }}
            aria-pressed={picking}
            className="ml-auto inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded border border-default text-muted hover:text-primary hover:border-strong transition-colors"
          >
            <CheckSquare size={12} aria-hidden />{picking ? t('decisions:promote.pickDone') : t('decisions:promote.pick')}
          </button>
        )}
      </div>
      <ul className="space-y-1">
        {decisions.map((text, i) => {
          const d = promoted.get(text);
          const on = picked.has(i);
          return (
            <li key={i} className={`flex items-start gap-2 rounded-md border px-2 py-1.5 text-sm ${on ? 'border-accent bg-accent-soft' : 'border-default'} ${d ? 'opacity-80' : ''}`}>
              {picking && !d && (
                <input type="checkbox" checked={on} onChange={() => togglePick(i)} className="mt-1 accent-[var(--accent)]" aria-label={t('decisions:promote.pickAria', { text })} />
              )}
              <span className="flex-1 min-w-0 text-secondary break-words">{text}</span>
              {d ? (
                <button
                  type="button"
                  onClick={() => navigate(`/projects/${projectId}/decisions?highlight=${d.id}`)}
                  className="shrink-0 inline-flex items-center gap-1 text-xs rounded-full bg-success-soft text-on-success px-2 py-0.5 hover:opacity-80"
                  title={t('decisions:promote.goto')}
                >
                  <Scale size={11} aria-hidden />{t('decisions:promote.badge', { id: d.id, status: t(`decisions:status.${d.status}`) })}
                </button>
              ) : !picking && (
                <button
                  type="button"
                  onClick={() => openSingle(i)}
                  className="shrink-0 text-xs flex items-center gap-1 px-1.5 py-0.5 rounded border border-default text-muted hover:text-primary hover:border-strong transition-colors"
                >
                  <Scale size={12} aria-hidden />{t('decisions:promote.toDecision')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {picking && picked.size > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-accent-soft px-3 py-2 text-xs text-primary">
          <span className="flex-1"><b>{t('decisions:promote.picked', { count: picked.size })}</b></span>
          <Button variant="primary" size="sm" onClick={openBulk}>{t('decisions:promote.bulkBtn', { count: picked.size })}</Button>
        </div>
      )}

      {single != null && refs && seed && (
        <DecisionForm
          initial={null}
          seed={seed}
          heading={t('decisions:promote.title')}
          notice={<p className="mb-3 rounded-md bg-surface-2 text-secondary text-xs px-3 py-2">{t('decisions:promote.notice', { date, topic: meeting.topic })}</p>}
          refs={refs}
          onSave={saveSingle}
          onCancel={() => setSingle(null)}
        />
      )}

      {bulk && (
        <Modal
          open
          onClose={() => setBulk(null)}
          size="lg"
          title={t('decisions:promote.bulkTitle', { count: bulk.length })}
          footer={
            <>
              <span className="mr-auto"><InfoTip content={t('decisions:promote.bulkHint')} /></span>
              <Button variant="secondary" onClick={() => setBulk(null)}>{t('common:cancel')}</Button>
              <Button variant="primary" onClick={runBulk} disabled={busy || bulk.some((r) => !r.title.trim())}>{t('decisions:promote.bulkBtn', { count: bulk.length })}</Button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3 mb-3">
            <FormField label={t('decisions:form.status')}>
              <select value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value as DecisionStatus)} className={inputClass}>
                {(['Accepted', 'Proposed'] as DecisionStatus[]).map((v) => <option key={v} value={v}>{t(`decisions:status.${v}`)}</option>)}
              </select>
            </FormField>
            <FormField label={t('decisions:promote.common')}>
              <p className="py-1.5 text-xs text-secondary">{t('decisions:promote.commonValue', { date, topic: meeting.topic, count: consulted ? consulted.split(', ').length : 0 })}</p>
            </FormField>
          </div>
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="text-xs text-muted">
                <th className="text-left font-medium pb-1">{t('decisions:form.title')}</th>
                <th className="text-left font-medium pb-1 w-40">{t('decisions:form.type')}</th>
              </tr>
            </thead>
            <tbody>
              {bulk.map((r, k) => (
                <tr key={r.index} className="border-t border-default">
                  <td className="py-1 pr-2">
                    <input
                      value={r.title}
                      onChange={(e) => setBulk((b) => b && b.map((x, j) => (j === k ? { ...x, title: e.target.value } : x)))}
                      className={inputClass}
                      maxLength={300}
                      aria-label={t('decisions:form.title')}
                    />
                  </td>
                  <td className="py-1">
                    <select
                      value={r.type}
                      onChange={(e) => setBulk((b) => b && b.map((x, j) => (j === k ? { ...x, type: e.target.value as DecisionType } : x)))}
                      className={inputClass}
                      aria-label={t('decisions:form.type')}
                    >
                      {DECISION_TYPES.map((v) => <option key={v} value={v}>{t(`decisions:type.${v}`)}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      )}
    </div>
  );
}
