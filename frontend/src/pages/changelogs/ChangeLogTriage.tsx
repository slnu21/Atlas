import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, BookOpen, Link2, Scale, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, InfoTip, Modal } from '../../components/ui';
import { confirmDialog } from '../../components/ui/ConfirmDialog';
import { ImpactDot } from '../../components/decisions/decisionMeta';
import { DecisionForm } from '../decisions/DecisionForm';
import { useDecisionRefs } from '../decisions/useDecisionRefs';
import { changeLogsApi } from '../../api/changelogs';
import { decisionsApi } from '../../api/decisions';
import { copiedByChangeLog, titleFromText } from '../../utils/decisions';
import { firstLine, guessChangeLog, weekdayDate, workLogLine, type TriageKind } from '../../utils/changelogTriage';
import type { ChangeLog, Decision, DecisionInput } from '../../types';

// 변경이력 정리하기(#7 2단계) — 커밋 기록처럼 쌓인 변경이력을 골라 업무일지로 옮기거나 결정으로 복사한다.
// '추정'은 내용만 보고 붙이는 꼬리표일 뿐 자동으로 옮기지 않는다. 결정으로 복사해도 원본은 그대로(#7 6.6).

interface Props {
  pid: number;
  logs: ChangeLog[];
  onChanged: () => void;
}

type Filter = 'all' | TriageKind;
const GUESS_CLS: Record<TriageKind, string> = {
  work: 'bg-surface-2 text-secondary',
  dir: 'bg-accent-soft text-accent',
  unk: 'border border-dashed border-default text-muted',
};

export function ChangeLogTriage({ pid, logs, onChanged }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [moving, setMoving] = useState(false);
  const [deleteOriginals, setDeleteOriginals] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState<ChangeLog | null>(null);
  const { refs, ensure } = useDecisionRefs(pid);

  const loadDecisions = useCallback(() => {
    decisionsApi.getByProject(pid).then(setDecisions).catch(() => setDecisions([]));
  }, [pid]);
  useEffect(() => { loadDecisions(); }, [loadDecisions]);

  const rows = useMemo(() => [...logs]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id))
    .map((c) => ({ c, g: guessChangeLog(c) })), [logs]);
  const copied = useMemo(() => copiedByChangeLog(decisions), [decisions]);
  const count = (k: TriageKind) => rows.filter((r) => r.g.kind === k).length;
  const shown = rows.filter((r) => filter === 'all' || r.g.kind === filter);
  const picked = rows.filter((r) => sel.has(r.c.id)).map((r) => r.c);

  // 선택은 지금 보이는 목록 안에서만 유지.
  useEffect(() => {
    setSel((p) => new Set([...p].filter((id) => logs.some((l) => l.id === id))));
  }, [logs]);

  const toggle = (id: number) => setSel((p) => {
    const n = new Set(p);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const allShownOn = shown.length > 0 && shown.every((r) => sel.has(r.c.id));
  const toggleAll = () => setSel(allShownOn ? new Set() : new Set(shown.map((r) => r.c.id)));

  const issueLabel = (title: string) => t('changelog:triage.issueLabel', { title });
  // 확인 창 미리보기 — 업무일지 날짜(주말이면 금요일)별로 모은 줄.
  const previewMap = new Map<string, string[]>();
  for (const c of picked) {
    const line = workLogLine(c, issueLabel);
    if (!line) continue;
    const day = weekdayDate(c.date);
    previewMap.set(day, [...(previewMap.get(day) ?? []), line]);
  }
  const preview = [...previewMap.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  const emptyCount = picked.filter((c) => !workLogLine(c, issueLabel)).length;

  const move = async () => {
    setBusy(true);
    try {
      const res = await changeLogsApi.toWorkLog(pid, picked.map((c) => c.id), deleteOriginals);
      toast.success(t('changelog:triage.movedToast', { count: res.moved.length }));
      setMoving(false);
      setSel(new Set());
      onChanged();
    } catch { /* client.ts 토스트 */ } finally { setBusy(false); }
  };

  const removePicked = async () => {
    if (!await confirmDialog({
      title: t('changelog:triage.deleteTitle', { count: picked.length }),
      message: t('changelog:triage.deleteMessage', { count: picked.length }),
      confirmLabel: t('common:delete'),
      danger: true,
    })) return;
    let ok = 0;
    for (const c of picked) {
      try { await changeLogsApi.delete(pid, c.id); ok++; } catch { /* 나머지는 계속 */ }
    }
    toast.success(t('changelog:triage.deletedToast', { count: ok }));
    setSel(new Set());
    onChanged();
  };

  const openCopy = (c: ChangeLog) => { setCopying(c); ensure(); };
  const copySeed = useMemo<Partial<DecisionInput> | undefined>(() => copying ? {
    title: titleFromText(firstLine(copying.content) || copying.content), content: copying.content,
    status: 'Accepted', decidedDate: copying.date.slice(0, 10), impact: copying.impact, type: 'Other',
    wbsItemIds: copying.sourceWbsItemId != null ? [copying.sourceWbsItemId] : [],
    issueIds: copying.sourceIssueId != null ? [copying.sourceIssueId] : [],
    fromChangeLogId: copying.id,
  } : undefined, [copying]);
  const saveCopy = async (data: DecisionInput) => {
    const d = await decisionsApi.create(pid, data);
    toast.success(t('changelog:triage.copiedToast', { id: d.id }));
    setCopying(null);
    loadDecisions();
  };

  const card = (k: Filter, n: number, label: string, sub: string) => (
    <button
      key={k}
      type="button"
      onClick={() => setFilter(k)}
      aria-pressed={filter === k}
      className={`flex-1 min-w-[9rem] text-left rounded-xl border bg-surface px-3 py-2.5 transition-colors ${filter === k ? 'border-accent ring-2 ring-[var(--accent-soft)]' : 'border-default hover:border-strong'}`}
    >
      <span className="block text-xl font-bold tabular-nums text-primary">{n}</span>
      <span className="block text-xs text-secondary">{label}</span>
      <span className="block text-[11px] text-muted">{sub}</span>
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-start">
        <InfoTip content={t('changelog:triage.intro')} className="order-last self-center" />
        {card('all', rows.length, t('changelog:triage.all'), t('changelog:triage.allSub'))}
        {card('work', count('work'), t('changelog:triage.kind.work'), t('changelog:triage.workSub'))}
        {card('dir', count('dir'), t('changelog:triage.kind.dir'), t('changelog:triage.dirSub'))}
        {card('unk', count('unk'), t('changelog:triage.kind.unk'), t('changelog:triage.unkSub'))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-default bg-surface">
        <table className="data-table w-full min-w-[40rem]">
          <thead>
            <tr>
              <th className="w-8 px-2.5 py-2 text-left">
                <input type="checkbox" checked={allShownOn} onChange={toggleAll} className="accent-[var(--accent)]" aria-label={t('changelog:triage.selectAll')} />
              </th>
              <th className="w-24 px-2.5 py-2 text-left font-semibold">{t('changelog:triage.thDate')}</th>
              <th className="px-2.5 py-2 text-left font-semibold">{t('changelog:triage.thContent')}</th>
              <th className="w-40 px-2.5 py-2 text-left font-semibold">{t('changelog:triage.thSource')}</th>
              <th className="w-44 px-2.5 py-2 text-left font-semibold">{t('changelog:triage.thGuess')}</th>
              <th className="w-36 px-2.5 py-2 text-left font-semibold">{t('changelog:triage.thResult')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-muted">{t('changelog:triage.emptyFilter')}</td></tr>
            )}
            {shown.map(({ c, g }) => {
              const on = sel.has(c.id);
              const dec = copied.get(c.id);
              return (
                <tr key={c.id} className={`border-t border-default align-top ${on ? 'bg-accent-soft' : ''}`}>
                  <td className="px-2.5 py-2">
                    <input type="checkbox" checked={on} onChange={() => toggle(c.id)} className="accent-[var(--accent)]" aria-label={t('changelog:triage.selectAria', { id: c.id })} />
                  </td>
                  <td className="px-2.5 py-2 text-muted tabular-nums whitespace-nowrap">{c.date.slice(0, 10)}</td>
                  <td className="px-2.5 py-2">
                    <span className="block text-primary leading-snug break-words">{firstLine(c.content) || c.content}</span>
                    <span className="mt-1 inline-block"><ImpactDot impact={c.impact} /></span>
                  </td>
                  <td className="px-2.5 py-2 text-[11px] text-muted">
                    {c.sourceWbsItemId != null ? (
                      <span className="inline-flex items-center gap-1 break-words"><Link2 size={11} aria-hidden />{c.sourceWbsItemName ?? `#${c.sourceWbsItemId}`}</span>
                    ) : c.sourceIssueId != null ? (
                      <span className="inline-flex items-center gap-1 break-words"><AlertCircle size={11} aria-hidden />{c.sourceIssueTitle ?? `#${c.sourceIssueId}`}</span>
                    ) : '—'}
                  </td>
                  <td className="px-2.5 py-2">
                    <span className={`inline-flex rounded-full px-2 py-px text-[11px] font-semibold whitespace-nowrap ${GUESS_CLS[g.kind]}`}>{t(`changelog:triage.kind.${g.kind}`)}</span>
                    <span className="block text-[10.5px] text-muted mt-1">
                      {g.reasons.length ? g.reasons.map((r) => t(`changelog:triage.reason.${r}`)).join(' · ') : t('changelog:triage.reason.none')}
                    </span>
                  </td>
                  <td className="px-2.5 py-2">
                    {dec ? (
                      <button type="button" onClick={() => navigate(`/projects/${pid}/decisions?highlight=${dec.id}`)} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-on-success hover:underline whitespace-nowrap">
                        <Scale size={11} aria-hidden />{t('changelog:triage.copiedTo', { id: dec.id })}
                      </button>
                    ) : (
                      <button type="button" onClick={() => openCopy(c)} className="text-[11.5px] text-muted hover:text-accent whitespace-nowrap">
                        {t('changelog:triage.copyOne')}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {sel.size > 0 && (
        <div className="sticky bottom-3 flex flex-wrap items-center gap-2 rounded-xl border border-strong bg-surface px-3 py-2 shadow-lg">
          <span className="text-sm font-semibold text-primary mr-1">{t('changelog:triage.selected', { count: sel.size })}</span>
          <Button variant="primary" size="sm" onClick={() => { setDeleteOriginals(true); setMoving(true); }} leadingIcon={<BookOpen size={13} />}>{t('changelog:triage.toWorkLog')}</Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => openCopy(picked[0])}
            disabled={picked.length !== 1}
            title={picked.length !== 1 ? t('changelog:triage.copyOneHint') : undefined}
            leadingIcon={<Scale size={13} />}
          >
            {t('changelog:triage.toDecision')}
          </Button>
          <Button variant="danger" size="sm" onClick={removePicked} leadingIcon={<Trash2 size={13} />}>{t('common:delete')}</Button>
          <span className="flex-1" />
          <Button variant="ghost" size="sm" onClick={() => setSel(new Set())}>{t('changelog:triage.clear')}</Button>
        </div>
      )}

      {moving && (
        <Modal
          open
          onClose={() => setMoving(false)}
          size="md"
          title={t('changelog:triage.moveTitle', { count: picked.length })}
          footer={
            <>
              <Button variant="secondary" onClick={() => setMoving(false)}>{t('common:cancel')}</Button>
              <Button variant="primary" onClick={move} disabled={busy || preview.length === 0}>{t('changelog:triage.moveBtn', { count: picked.length - emptyCount })}</Button>
            </>
          }
        >
          <div className="space-y-2">
            {preview.map(([day, lines]) => (
              <div key={day} className="rounded-lg border border-default bg-surface-2 px-3 py-2 text-[12.5px]">
                <p className="text-[11px] font-semibold text-muted mb-1">{t('changelog:triage.previewHead', { date: day })}</p>
                {lines.map((l, i) => <p key={i} className="text-on-success break-words">+ {l.replace(/^- /, '')}</p>)}
              </div>
            ))}
            {emptyCount > 0 && <p className="text-xs text-on-warning">{t('changelog:triage.emptyLines', { count: emptyCount })}</p>}
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm text-secondary">
            <input type="checkbox" checked={deleteOriginals} onChange={(e) => setDeleteOriginals(e.target.checked)} className="accent-[var(--accent)]" />
            {t('changelog:triage.deleteOriginals', { count: picked.length - emptyCount })}
          </label>
          <p className="mt-1 text-xs text-muted flex items-center gap-1">{t('changelog:triage.moveDup')} <InfoTip content={t('changelog:triage.moveNote')} /></p>
        </Modal>
      )}

      {copying && refs && copySeed && (
        <DecisionForm
          initial={null}
          seed={copySeed}
          heading={t('changelog:triage.copyTitle')}
          notice={<p className="mb-3 rounded-md bg-surface-2 text-secondary text-xs px-3 py-2">{t('changelog:triage.copyNotice', { date: copying.date.slice(0, 10) })}</p>}
          refs={refs}
          onSave={saveCopy}
          onCancel={() => setCopying(null)}
        />
      )}
    </div>
  );
}
