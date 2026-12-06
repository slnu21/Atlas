import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Plus, Upload, X } from 'lucide-react';
import { calendarApi } from '../../api/calendar';
import { useWorkCalendarStore } from '../../store/useWorkCalendarStore';
import { Badge, Button, Card, FormField, inputClass } from '../ui';
import { weekdayShort } from '../../utils/calendarFormat';
import type { WorkCalendarDay, WorkCalendarYear } from '../../types';

// 설정 > 근무 달력(5-3) — 앱 전체 하나. 영업일 계산(진척 가중치·용량·일정 재조정·템플릿)과 간트 음영에 쓰인다.
export function WorkCalendarSection() {
  const { t, i18n } = useTranslation();
  const settings = useWorkCalendarStore((s) => s.settings);
  const reload = useWorkCalendarStore((s) => s.reload);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [data, setData] = useState<WorkCalendarYear | null>(null);
  const [adding, setAdding] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newName, setNewName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const loadYear = useCallback(() => { calendarApi.year(year).then(setData).catch(() => setData(null)); }, [year]);
  useEffect(() => { loadYear(); }, [loadYear]);
  useEffect(() => { if (!settings) void reload(); }, [settings, reload]);

  const after = async () => { loadYear(); await reload(); };
  const on = settings?.holidays === 'on';

  const setHolidays = async (value: 'on' | 'off') => {
    await calendarApi.updateSettings({ holidays: value });
    await after();
  };
  const setCountry = async (value: 'KR' | 'none') => {
    await calendarApi.updateSettings({ country: value });
    await after();
  };
  const toggleWorkday = async (d: WorkCalendarDay) => {
    await calendarApi.setWorkday(d.date.slice(0, 10), !d.isWorkday);
    await after();
  };
  const remove = async (d: WorkCalendarDay) => {
    if (d.id == null) return;
    await calendarApi.remove(d.id);
    await after();
  };
  const add = async () => {
    if (!newDate || !newName.trim()) return;
    try {
      await calendarApi.add(newDate, newName.trim());
      setAdding(false); setNewDate(''); setNewName('');
      if (newDate.slice(0, 4) !== String(year)) setYear(Number(newDate.slice(0, 4)));
      await after();
    } catch { toast.error(t('calendar:addFailed')); }
  };
  const importIcs = async (file: File) => {
    try {
      const r = await calendarApi.importIcs(await file.text());
      toast.success(t('calendar:imported', { added: r.added, skipped: r.skipped }));
      await after();
    } catch { toast.error(t('calendar:importFailed')); }
  };

  const counted = data?.days.filter((d) => !d.isWorkday).length ?? 0;
  const srcBadge = (d: WorkCalendarDay) =>
    d.source === 'BuiltIn' ? <Badge size="sm" variant="neutral">{t('calendar:source.BuiltIn')}</Badge>
      : d.source === 'Ics' ? <Badge size="sm" variant="info">{t('calendar:source.Ics')}</Badge>
      : <Badge size="sm" variant="accent">{t('calendar:source.Manual')}</Badge>;

  return (
    <Card padding="spacious">
      <h2 className="h-card mb-1">{t('calendar:title')}</h2>
      <p className="text-sm text-muted mb-4">{t('calendar:desc')}</p>
      <div className="space-y-4">
        <FormField label={t('calendar:holidays')} hint={t('calendar:holidaysHint')}>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={on} onChange={(e) => void setHolidays(e.target.checked ? 'on' : 'off')} />
            <span className="text-sm text-secondary">{on ? t('calendar:holidaysOn') : t('calendar:holidaysOff')}</span>
          </label>
        </FormField>
        <FormField label={t('calendar:country')} hint={t('calendar:countryHint')}>
          <select className={inputClass} value={settings?.country ?? 'KR'} onChange={(e) => void setCountry(e.target.value as 'KR' | 'none')}>
            <option value="KR">{t('calendar:countryKR', { from: settings?.minBuiltInYear ?? 2014, to: settings?.maxBuiltInYear ?? 2050 })}</option>
            <option value="none">{t('calendar:countryNone')}</option>
          </select>
        </FormField>
        <FormField label={t('calendar:weekend')}>
          <span className="text-sm text-secondary">{t('calendar:weekendFixed')}</span>
        </FormField>

        <div className="border-t border-default pt-4">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="flex-1 min-w-[12rem]">
              <p className="text-sm font-medium text-primary">{t('calendar:list')}</p>
              <p className="text-xs text-muted">{t('calendar:listHint')}</p>
            </div>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" aria-label={t('calendar:prevYear')} onClick={() => setYear((y) => y - 1)}><ChevronLeft size={14} /></Button>
              <span className="text-sm font-semibold tabular-nums w-12 text-center">{year}</span>
              <Button size="sm" variant="ghost" aria-label={t('calendar:nextYear')} onClick={() => setYear((y) => y + 1)}><ChevronRight size={14} /></Button>
            </div>
            <input ref={fileRef} type="file" accept=".ics,text/calendar" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void importIcs(f); e.target.value = ''; }} />
            <Button size="sm" variant="secondary" leadingIcon={<Upload size={14} />} onClick={() => fileRef.current?.click()}>{t('calendar:importIcs')}</Button>
            <Button size="sm" variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setAdding((v) => !v)}>{t('calendar:add')}</Button>
          </div>

          {adding && (
            <div className="flex flex-wrap items-end gap-2 mb-3 p-3 rounded-md bg-surface-2">
              <label className="text-xs text-muted">{t('calendar:date')}
                <input type="date" className={`${inputClass} mt-1`} value={newDate} onChange={(e) => setNewDate(e.target.value)} />
              </label>
              <label className="text-xs text-muted flex-1 min-w-[10rem]">{t('calendar:name')}
                <input className={`${inputClass} mt-1`} value={newName} placeholder={t('calendar:namePlaceholder')}
                  onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
              </label>
              <Button size="sm" variant="primary" onClick={() => void add()} disabled={!newDate || !newName.trim()}>{t('calendar:addConfirm')}</Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)} aria-label={t('common:cancel')}><X size={14} /></Button>
            </div>
          )}

          {data && !data.builtInAvailable && settings?.country === 'KR' && (
            <p className="text-xs text-on-warning mb-2">{t('calendar:noBuiltIn', { from: settings.minBuiltInYear, to: settings.maxBuiltInYear })}</p>
          )}
          {!on && <p className="text-xs text-muted mb-2">{t('calendar:offNote')}</p>}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted border-b border-default">
                  <th className="text-left font-medium py-1.5 w-28">{t('calendar:date')}</th>
                  <th className="text-left font-medium">{t('calendar:name')}</th>
                  <th className="text-left font-medium w-20">{t('calendar:sourceCol')}</th>
                  <th className="w-28" />
                </tr>
              </thead>
              <tbody>
                {(data?.days ?? []).map((d) => (
                  <tr key={d.date + d.source} className={`border-b border-default/50 ${d.isWorkday ? 'text-muted' : ''}`}>
                    <td className={`py-1.5 tabular-nums ${d.isWorkday ? 'line-through' : 'text-primary'}`}>
                      {d.date.slice(5, 10)} ({weekdayShort(d.date, i18n.language)})
                    </td>
                    <td className={d.isWorkday ? 'line-through' : 'text-secondary'}>{d.name}</td>
                    <td>{srcBadge(d)}</td>
                    <td className="text-right">
                      {d.source === 'BuiltIn'
                        ? <Button size="sm" variant="ghost" onClick={() => void toggleWorkday(d)}>{d.isWorkday ? t('calendar:makeHoliday') : t('calendar:makeWorkday')}</Button>
                        : <Button size="sm" variant="ghost" onClick={() => void remove(d)}>{t('common:delete')}</Button>}
                    </td>
                  </tr>
                ))}
                {data && data.days.length === 0 && (
                  <tr><td colSpan={4} className="py-3 text-center text-muted text-sm">{t('calendar:empty')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {data && <p className="text-xs text-muted mt-2">{t('calendar:summary', { year, count: counted })}</p>}
        </div>
      </div>
    </Card>
  );
}
