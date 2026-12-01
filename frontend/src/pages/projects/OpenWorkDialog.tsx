import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Modal } from '../../components/ui';
import { wbsStatusBadge } from '../../utils/statusMaps';
import type { OpenWorkAction, OpenWorkSummary } from '../../types';

/**
 * 프로젝트를 완료로 바꿀 때 남은 미완 작업을 어떻게 할지 고르는 대화상자(GitHub #6-4).
 * 기본 선택은 '모두 완료 처리' — 완료 프로젝트에 미완 작업이 조용히 남는 일을 막는 게 목적이라
 * '그대로 두기'는 마지막에 둔다.
 */
export function OpenWorkDialog({
  summary,
  busy,
  onConfirm,
  onCancel,
}: {
  summary: OpenWorkSummary;
  busy: boolean;
  onConfirm: (action: OpenWorkAction) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [action, setAction] = useState<OpenWorkAction>('Complete');
  const firstRef = useRef<HTMLInputElement>(null);
  const options: { value: OpenWorkAction; label: string; hint: string }[] = [
    { value: 'Complete', label: t('projects:openWork.complete'), hint: t('projects:openWork.completeHint') },
    { value: 'Suspend', label: t('projects:openWork.suspend'), hint: t('projects:openWork.suspendHint') },
    { value: 'Keep', label: t('projects:openWork.keep'), hint: t('projects:openWork.keepHint') },
  ];
  const rest = summary.count - summary.items.length;

  return (
    <Modal
      open
      onClose={onCancel}
      title={t('projects:openWork.title')}
      size="md"
      initialFocusRef={firstRef}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>{t('cancel')}</Button>
          <Button onClick={() => onConfirm(action)} disabled={busy}>{t('projects:openWork.confirm')}</Button>
        </>
      }
    >
      <p className="text-sm text-secondary">{t('projects:openWork.desc', { count: summary.count })}</p>

      <ul className="mt-3 max-h-48 overflow-y-auto rounded border border-default divide-y divide-[var(--border-default)] text-sm">
        {summary.items.map((it) => (
          <li key={it.id} className="flex items-center gap-2 px-3 py-1.5">
            <span className="flex-1 min-w-0 truncate text-primary">{it.name}</span>
            <span className="shrink-0 text-xs text-muted">{t(wbsStatusBadge[it.status].labelKey)}</span>
            <span className="shrink-0 text-xs text-muted tabular-nums w-20 text-right">
              {it.endDate ? it.endDate.slice(0, 10) : t('projects:openWork.noDate')}
            </span>
          </li>
        ))}
        {rest > 0 && <li className="px-3 py-1.5 text-xs text-muted">{t('projects:openWork.more', { count: rest })}</li>}
      </ul>

      <fieldset className="mt-4 flex flex-col gap-2" disabled={busy}>
        {options.map((o, i) => (
          <label
            key={o.value}
            className={`flex gap-3 rounded border px-3 py-2 cursor-pointer ${action === o.value ? 'border-accent bg-accent-soft' : 'border-default hover:bg-surface-2'}`}
          >
            <input
              ref={i === 0 ? firstRef : undefined}
              type="radio"
              name="open-work-action"
              value={o.value}
              checked={action === o.value}
              onChange={() => setAction(o.value)}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-medium text-primary">{o.label}</span>
              <span className="block text-xs text-muted mt-0.5">{o.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </Modal>
  );
}
