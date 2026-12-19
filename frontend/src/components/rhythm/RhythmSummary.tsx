// 작업 리듬 요약 — 사실 4칸(야간·주말·가장 바쁜 요일·가장 긴 공백)과 사람별 표. 회고·대시보드가 같이 쓴다.
import { useTranslation } from 'react-i18next';
import { NIGHT_WARN, RHYTHM_KIND_COLOR, WEEKEND_WARN, type PersonRow, type RhythmFacts } from '../../utils/workRhythm';

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function RhythmFactsGrid({ facts }: { facts: RhythmFacts }) {
  const { t } = useTranslation();
  const weekdays = t('retrospective:rhythm.weekdays').split(',');
  const cells: [string, string][] = [
    [t('retrospective:rhythm.fact.night'), pct(facts.nightShare)],
    [t('retrospective:rhythm.fact.weekend'), pct(facts.weekendShare)],
    [t('retrospective:rhythm.fact.busiest'), facts.busiestWeekday == null ? '-' : t('retrospective:rhythm.weekdayName', { d: weekdays[facts.busiestWeekday] })],
    [t('retrospective:rhythm.fact.gap'), t('retrospective:rhythm.bizDays', { count: facts.longestGap })],
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
      {cells.map(([l, v]) => (
        <div key={l} className="rounded-md border border-default bg-surface px-2 py-1.5 min-w-0">
          <p className="text-[11px] text-muted truncate">{l}</p>
          <p className="text-sm font-semibold text-primary tabular-nums">{v}</p>
        </div>
      ))}
    </div>
  );
}

export function RhythmPeopleTable({ rows, unknownLabel }: { rows: PersonRow[]; unknownLabel: string }) {
  const { t } = useTranslation();
  if (rows.length === 0) return null;
  return (
    <table className="w-full text-xs mt-2">
      <thead>
        <tr className="text-muted border-b border-default">
          <th className="text-left font-medium py-1 px-1">{t('retrospective:rhythm.people.actor')}</th>
          <th className="text-right font-medium py-1 px-1">{t('retrospective:rhythm.people.slots')}</th>
          <th className="text-right font-medium py-1 px-1">{t('retrospective:rhythm.fact.night')}</th>
          <th className="text-right font-medium py-1 px-1">{t('retrospective:rhythm.fact.weekend')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.actor} className="border-b border-default last:border-0 text-secondary">
            <td className="py-1 px-1 truncate max-w-[10rem]">{r.actor || unknownLabel}</td>
            <td className="py-1 px-1 text-right tabular-nums">{r.total}</td>
            <td className={`py-1 px-1 text-right tabular-nums ${r.nightShare >= NIGHT_WARN ? 'text-on-warning font-semibold' : ''}`}>{pct(r.nightShare)}</td>
            <td className={`py-1 px-1 text-right tabular-nums ${r.weekendShare >= WEEKEND_WARN ? 'text-on-warning font-semibold' : ''}`}>{pct(r.weekendShare)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 시각/요일 · (선택) 중심 · 사람 고르기. 사람이 한 명뿐이면 사람 고르기는 숨긴다. */
export function RhythmControls({ mode, onMode, center, onCenter, actors, actor, onActor, unknownLabel }: {
  mode: 'hour' | 'dow'; onMode: (m: 'hour' | 'dow') => void;
  center?: 'start' | 'end'; onCenter?: (c: 'start' | 'end') => void;
  actors: string[]; actor: string | null; onActor: (a: string | null) => void; unknownLabel: string;
}) {
  const { t } = useTranslation();
  const seg = (on: boolean) => `px-2.5 py-1 text-xs border border-default -ml-px first:ml-0 first:rounded-l-md last:rounded-r-md ${on ? 'bg-surface-3 text-primary border-strong relative z-[1]' : 'text-muted hover:text-secondary'}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="inline-flex items-center gap-1.5" role="group" aria-label={t('retrospective:rhythm.control.angle')}>
        <span className="text-xs text-muted">{t('retrospective:rhythm.control.angle')}</span>
        <div className="inline-flex">
          <button type="button" className={seg(mode === 'hour')} aria-pressed={mode === 'hour'} onClick={() => onMode('hour')}>{t('retrospective:rhythm.control.hour')}</button>
          <button type="button" className={seg(mode === 'dow')} aria-pressed={mode === 'dow'} onClick={() => onMode('dow')}>{t('retrospective:rhythm.control.dow')}</button>
        </div>
      </div>
      {center && onCenter && (
        <div className="inline-flex items-center gap-1.5" role="group" aria-label={t('retrospective:rhythm.control.center')}>
          <span className="text-xs text-muted">{t('retrospective:rhythm.control.center')}</span>
          <div className="inline-flex">
            <button type="button" className={seg(center === 'start')} aria-pressed={center === 'start'} onClick={() => onCenter('start')}>{t('retrospective:rhythm.control.start')}</button>
            <button type="button" className={seg(center === 'end')} aria-pressed={center === 'end'} onClick={() => onCenter('end')}>{t('retrospective:rhythm.control.end')}</button>
          </div>
        </div>
      )}
      {actors.length > 1 && (
        <label className="inline-flex items-center gap-1.5 text-xs text-muted">
          {t('retrospective:rhythm.control.person')}
          <select className="bg-surface-2 border border-default rounded-md px-2 py-1 text-xs text-primary"
            value={actor == null ? '' : `=${actor}`} onChange={(e) => onActor(e.target.value === '' ? null : e.target.value.slice(1))}>
            <option value="">{t('retrospective:rhythm.control.everyone')}</option>
            {/* 빈 이름(옛 기록)도 고를 수 있게 값 앞에 '=' 를 붙인다 */}
            {actors.map((a) => <option key={a} value={`=${a}`}>{a || unknownLabel}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

export function RhythmLegend() {
  const { t } = useTranslation();
  const kinds = ['task', 'issue', 'meeting', 'decision', 'change', 'doc', 'worklog'] as const;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
      {kinds.map((k) => (
        <span key={k} className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-full" style={{ background: RHYTHM_KIND_COLOR[k] }} />{t(`retrospective:rhythm.kind.${k}`)}</span>
      ))}
    </div>
  );
}
