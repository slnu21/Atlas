import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, FormField, Modal, inputClass } from '../ui';
import { isoOfDay, todayNum } from '../../utils/kanbanCard';

// 백로그 카드를 상태 열로 옮길 때 일정을 묻는 창.
// 날짜를 정하면 백로그에서 빠지고, '날짜 없이 옮기기'면 상태만 바뀌어 백로그에 남는다.

interface Props {
  name: string;
  columnLabel: string;
  initial: { start: string; end: string };
  onSchedule: (range: { start: string; end: string }) => void;
  onLater: () => void;
  onCancel: () => void;
}

const QUICK: { key: string; offset: number }[] = [
  { key: 'quickWeek', offset: 0 },
  { key: 'quickNext', offset: 7 },
  { key: 'quick2', offset: 14 },
];

export function ScheduleDialog({ name, columnLabel, initial, onSchedule, onLater, onCancel }: Props) {
  const { t } = useTranslation();
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const invalid = !start || !end || end < start;

  const pick = (offset: number) => {
    const s = todayNum() + offset;
    setStart(isoOfDay(s));
    setEnd(isoOfDay(s + 6));
  };

  return (
    <Modal
      open
      onClose={onCancel}
      size="sm"
      title={t('monitoring:kanban.schedule.title')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onLater}>{t('monitoring:kanban.schedule.later')}</Button>
          <Button variant="primary" size="sm" disabled={invalid} onClick={() => onSchedule({ start, end })}>
            {t('monitoring:kanban.schedule.ok')}
          </Button>
        </div>
      }
    >
      <p className="text-sm text-secondary mb-3">{t('monitoring:kanban.schedule.desc', { name, col: columnLabel })}</p>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {QUICK.map((q) => (
          <button
            key={q.key}
            type="button"
            onClick={() => pick(q.offset)}
            className="rounded-full border border-default bg-surface-2 px-2.5 py-0.5 text-xs text-secondary hover:text-primary"
          >
            {t(`monitoring:kanban.schedule.${q.key}`)}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FormField label={t('monitoring:kanban.schedule.start')}>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={inputClass} />
        </FormField>
        <FormField label={t('monitoring:kanban.schedule.end')} error={start && end && end < start ? t('monitoring:kanban.schedule.invalid') : undefined}>
          <input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} className={inputClass} />
        </FormField>
      </div>
    </Modal>
  );
}
