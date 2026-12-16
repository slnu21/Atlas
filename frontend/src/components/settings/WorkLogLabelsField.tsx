import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { RotateCcw, Save } from 'lucide-react';
import { Button, FormField, Skeleton, inputClass } from '../ui';
import { worklogLabelsApi } from '../../api/worklogLabels';
import type { WorkLogLabels } from '../../types';
import {
  KIND_FIELDS, MARKER_FIELDS, WORKLOG_LABEL_MAX, WORKLOG_PRESETS,
  detectPreset, labelErrors, previewLines, trimLabels, type WorkLogLabelField,
} from '../../utils/worklogLabels';

// 설정 › 업무일지 › 자동 기록 문구 (시안 docs/mockups/worklog-labels.html).
// 서버에 저장 — 기록은 백엔드가 쓰고 CLI·MCP 상태 변경도 같은 문구로 적힌다.
export function WorkLogLabelsField() {
  const { t } = useTranslation();
  const [saved, setSaved] = useState<WorkLogLabels | null>(null);
  const [draft, setDraft] = useState<WorkLogLabels | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    worklogLabelsApi.get().then((r) => { setSaved(r.labels); setDraft(r.labels); }).catch(() => { /* client.ts 토스트 */ });
  }, []);

  const errors = useMemo(() => (draft ? labelErrors(draft) : {}), [draft]);
  if (!draft || !saved) {
    return (
      <FormField label={t('settings:worklog.labels.title')}>
        <Skeleton height={160} />
      </FormField>
    );
  }

  const preset = detectPreset(draft);
  const dirty = JSON.stringify(trimLabels(draft)) !== JSON.stringify(trimLabels(saved));
  const hasError = Object.keys(errors).length > 0;
  const firstError = (Object.entries(errors)[0] ?? [])[1];
  const set = (k: WorkLogLabelField, v: string) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const save = async () => {
    if (hasError || !dirty) return;
    setSaving(true);
    try {
      const r = await worklogLabelsApi.update(trimLabels(draft));
      setSaved(r.labels);
      setDraft(r.labels);
      toast.success(t('settings:worklog.labels.saved'));
    } catch { /* client.ts 토스트 */ } finally { setSaving(false); }
  };

  const row = (k: WorkLogLabelField, open: string, close: string) => (
    <label key={k} className="grid grid-cols-[96px_1fr] items-center gap-2">
      <span className="text-xs text-secondary">{t(`settings:worklog.labels.field.${k}`)}</span>
      <span className="flex items-center gap-1">
        <span className="text-muted" aria-hidden>{open}</span>
        <input
          value={draft[k]}
          onChange={(e) => set(k, e.target.value)}
          maxLength={WORKLOG_LABEL_MAX + 5}
          aria-invalid={errors[k] ? true : undefined}
          data-field={k}
          className={`${inputClass} ${errors[k] ? 'border-on-danger' : ''}`}
        />
        <span className="text-muted" aria-hidden>{close}</span>
      </span>
    </label>
  );

  const sample = {
    parent: t('settings:worklog.labels.sample.parent'),
    task: t('settings:worklog.labels.sample.task'),
    subtask: t('settings:worklog.labels.sample.subtask'),
    task2: t('settings:worklog.labels.sample.task2'),
    issue: t('settings:worklog.labels.sample.issue'),
    who: t('settings:worklog.labels.sample.who'),
    who2: t('settings:worklog.labels.sample.who2'),
    date: '2026-12-17',
  };
  const preview = [...previewLines(draft, sample), '', `${t('settings:worklog.labels.issuesField')}  - [${draft.newIssue}] ${sample.issue}`];

  return (
    <FormField label={t('settings:worklog.labels.title')}>
      <div className="space-y-3">
        {/* 설명은 위에 — FormField hint 는 맨 아래(저장 버튼 밑)에 붙어 읽는 순서가 어긋난다 */}
        <p className="text-xs text-muted">{t('settings:worklog.labels.hint')}</p>
        <div className="inline-flex gap-1" role="group" aria-label={t('settings:worklog.labels.preset')}>
          {(['ko', 'en'] as const).map((p) => (
            <Button key={p} size="sm" variant={preset === p ? 'primary' : 'ghost'} aria-pressed={preset === p} onClick={() => setDraft({ ...WORKLOG_PRESETS[p] })}>
              {t(`settings:worklog.labels.presets.${p}`)}
            </Button>
          ))}
          <Button size="sm" variant={preset === 'custom' ? 'primary' : 'ghost'} aria-pressed={preset === 'custom'} disabled={preset !== 'custom'}>
            {t('settings:worklog.labels.presets.custom')}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
          <div className="space-y-1.5">
            <p className="text-xs text-muted font-medium">{t('settings:worklog.labels.markers')}</p>
            {MARKER_FIELDS.map((k) => row(k, '[', ']'))}
          </div>
          <div className="space-y-1.5">
            <p className="text-xs text-muted font-medium">{t('settings:worklog.labels.kinds')}</p>
            {KIND_FIELDS.map((k) => row(k, '(', ')'))}
          </div>
        </div>
        {firstError && <p className="text-xs text-on-danger" role="alert">{t(`settings:worklog.labels.error.${firstError}`, { max: WORKLOG_LABEL_MAX })}</p>}

        <div>
          <p className="text-xs text-muted mb-1">{t('settings:worklog.labels.preview')}</p>
          <pre className="text-xs font-mono bg-surface-2 border border-default rounded-md px-3 py-2 overflow-x-auto whitespace-pre" data-testid="worklog-labels-preview">
            {preview.join('\n')}
          </pre>
        </div>

        <p className="text-xs text-secondary border-l-2 border-accent pl-3">{t('settings:worklog.labels.note')}</p>

        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={!dirty || saving} onClick={() => setDraft({ ...saved })} leadingIcon={<RotateCcw size={14} />}>
            {t('settings:worklog.labels.revert')}
          </Button>
          <Button variant="primary" size="sm" disabled={!dirty || hasError || saving} onClick={save} leadingIcon={<Save size={14} />}>
            {t('common:save')}
          </Button>
        </div>
      </div>
    </FormField>
  );
}
