import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { calendarApi } from '../../api/calendar';
import { useWorkCalendarStore } from '../../store/useWorkCalendarStore';
import { Button, Modal } from '../ui';
import type { WorkCalendarImpact } from '../../types';

const DISMISS_KEY = 'atlas-holiday-ask-later';

// 근무 달력(5-3) 부트 — 앱 시작 때 공휴일을 받아 두고, 업데이트한 사용자(holidays=ask)에게 한 번 묻는다.
// '나중에' = 이번 실행 동안만 숨김(sessionStorage) → 다음 실행 때 다시 묻는다. 새로 설치한 DB 는 이미 on 이라 안 뜬다.
export function WorkCalendarBoot() {
  const { t } = useTranslation();
  const settings = useWorkCalendarStore((s) => s.settings);
  const reload = useWorkCalendarStore((s) => s.reload);
  const [impact, setImpact] = useState<WorkCalendarImpact | null>(null);
  const [later, setLater] = useState(() => {
    try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
  });
  const ask = settings?.holidays === 'ask' && !later;

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    if (ask) calendarApi.impact().then(setImpact).catch(() => setImpact(null));
  }, [ask]);

  const choose = async (value: 'on' | 'off') => {
    await calendarApi.updateSettings({ holidays: value }).catch(() => {});
    await reload();
  };
  const dismiss = () => {
    try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* 저장 불가 — 이번 렌더만 */ }
    setLater(true);
  };

  if (!ask) return null;
  return (
    <Modal
      open
      onClose={dismiss}
      title={t('calendar:ask.title')}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={dismiss}>{t('calendar:ask.later')}</Button>
          <Button variant="secondary" onClick={() => void choose('off')}>{t('calendar:ask.off')}</Button>
          <Button variant="primary" onClick={() => void choose('on')}>{t('calendar:ask.on')}</Button>
        </>
      }
    >
      <p className="text-sm text-secondary">{t('calendar:ask.body')}</p>
      <ul className="mt-3 space-y-2 text-sm">
        <li className="flex gap-3 rounded-md bg-surface-2 px-3 py-2">
          <b className="w-8 text-right text-accent tabular-nums shrink-0">{impact?.weightChangedTasks ?? '…'}</b>
          <span className="text-secondary">
            {t('calendar:ask.tasks')}
            {impact?.exampleTask && (
              <span className="block text-xs text-muted">
                {t('calendar:ask.example', { name: impact.exampleTask, before: impact.exampleBefore, after: impact.exampleAfter })}
              </span>
            )}
          </span>
        </li>
        <li className="flex gap-3 rounded-md bg-surface-2 px-3 py-2">
          <b className="w-8 text-right text-accent tabular-nums shrink-0">{impact?.affectedResources ?? '…'}</b>
          <span className="text-secondary">{t('calendar:ask.resources')}</span>
        </li>
        <li className="flex gap-3 rounded-md bg-surface-2 px-3 py-2">
          <b className="w-8 text-right text-muted shrink-0">—</b>
          <span className="text-secondary">{t('calendar:ask.dates')}</span>
        </li>
      </ul>
      <p className="mt-3 text-xs text-muted">{t('calendar:ask.where')}</p>
    </Modal>
  );
}
