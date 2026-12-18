import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Save, LayoutTemplate } from 'lucide-react';
import { Button, Modal, FormField, inputClass } from '../../components/ui';
import { CategoryCombobox } from '../../components/CategoryCombobox';
import type { Project, ProjectKind, ProjectStatus } from '../../types';

// 라벨은 status 네임스페이스 재사용 — 렌더 시점 t(labelKey).
const statusOptions: { value: ProjectStatus; labelKey: string }[] = [
  { value: 'Waiting', labelKey: 'status:project.Waiting' },
  { value: 'InProgress', labelKey: 'status:project.InProgress' },
  { value: 'Done', labelKey: 'status:project.Done' },
  { value: 'Maintenance', labelKey: 'status:project.Maintenance' },
];

export type ProjectSaveData = Omit<Project, 'id' | 'folderPath' | 'createdAt' | 'updatedAt'>;

export function ProjectForm({
  initial,
  categorySuggestions = [],
  onSave,
  onSaveWithTemplate,
  onCancel,
}: {
  initial?: Partial<Project>;
  // 구분 자유 텍스트의 자동완성 후보(기존 프로젝트의 구분 값 + 기본 시드). 부모에서 주입.
  categorySuggestions?: string[];
  onSave: (data: ProjectSaveData) => void;
  // 생성 모드에서만 — 프로젝트 생성 후 템플릿 선택 플로우로 이어감.
  onSaveWithTemplate?: (data: ProjectSaveData) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const initialForm = {
    name: initial?.name ?? '',
    category: initial?.category ?? '',
    description: initial?.description ?? '',
    goal: initial?.goal ?? '',
    status: (initial?.status ?? 'Waiting') as ProjectStatus,
    startDate: initial?.startDate?.slice(0, 10) ?? '',
    endDate: initial?.endDate?.slice(0, 10) ?? '',
    budget: initial?.budget?.toString() ?? '',
    participants: initial?.participants ?? '',
    deliverables: initial?.deliverables ?? '',
    relatedLinks: initial?.relatedLinks ?? '',
    gitRepoPath: initial?.gitRepoPath ?? '',
    completedDate: initial?.completedDate?.slice(0, 10) ?? '',
    kind: (initial?.kind ?? 'Scheduled') as ProjectKind,
  };
  const [form, setForm] = useState(initialForm);
  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  // 첫 포커스는 필수 칸인 프로젝트명. Modal 기본(첫 입력=구분 콤보)이면 콤보가 포커스로 목록을 열어
  // 프로젝트명 칸을 덮고, 그 자리를 누르면 구분이 선택돼 버렸다.
  const nameRef = useRef<HTMLInputElement>(null);
  const nameMissing = form.name.trim() === '';
  const [nameTouched, setNameTouched] = useState(false);

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  // gitRepoPath 는 더 이상 프로젝트 폼에서 편집하지 않는다 — git 이력은 '업무 정보'(GitRepo 타입)로 이전됨.
  // 다만 기존 값 보존을 위해 initialForm/buildPayload 의 ...form 스프레드로 그대로 라운드트립한다
  // (ProjectService.UpdateAsync 가 null→empty 코얼레스라 payload 에서 빼면 컬럼이 비워짐).
  const buildPayload = () => ({
    ...form,
    budget: form.budget ? parseFloat(form.budget) : undefined,
    startDate: form.startDate || undefined,
    endDate: form.endDate || undefined,
    completedDate: form.completedDate || undefined,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 폼 문자열 budget/date 를 변환한 payload, onSave 타입과 구조 동일
  } as any);

  // 이름이 비면 저장 경로 둘 다 막는다(서버도 400 으로 거부하지만 여기서 먼저). 버튼을 비활성화하지 않고
  // 누르면 안내를 띄우고 이름 칸으로 보낸다 — 비활성 버튼은 왜 막혔는지 알려 주지 못한다.
  const guard = (save: () => void) => () => {
    if (nameMissing) { setNameTouched(true); nameRef.current?.focus(); return; }
    save();
  };
  const handleSave = guard(() => onSave(buildPayload()));
  const nameRequiredMsg = t('projects:form.nameRequired');

  return (
    <Modal
      open
      onClose={onCancel}
      title={initial?.id ? t('projects:form.editTitle') : t('projects:form.newTitle')}
      size="xl"
      fixedHeight
      dirty={dirty}
      initialFocusRef={nameRef}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} leadingIcon={<X size={16} />}>
            {t('common:cancel')}
          </Button>
          {onSaveWithTemplate && (
            <Button
              variant="secondary"
              onClick={guard(() => onSaveWithTemplate(buildPayload()))}
              leadingIcon={<LayoutTemplate size={16} />}
            >
              {t('projects:form.startFromTemplate')}
            </Button>
          )}
          <Button
            variant="primary"
            onClick={handleSave}
            leadingIcon={<Save size={16} />}
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="flex-1 min-h-0 overflow-y-auto -mx-2 px-2">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-h-full">
          {/* 좌측 - 기본 정보 */}
          <div className="space-y-3">
            <FormField label={t('projects:form.category')}>
              <CategoryCombobox
                value={form.category}
                suggestions={categorySuggestions}
                onCommit={(v) => set('category', v)}
                placeholder={t('projects:form.categoryNone')}
                className={inputClass}
              />
            </FormField>
            <FormField label={t('projects:form.name')} required error={nameTouched && nameMissing ? nameRequiredMsg : undefined}>
              <input
                ref={nameRef}
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                aria-required="true"
                aria-invalid={nameTouched && nameMissing}
                className={inputClass}
              />
            </FormField>
            <FormField label={t('projects:form.kind')} hint={t('projects:form.kindHint')}>
              <div role="radiogroup" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(['Scheduled', 'Ongoing'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={form.kind === k}
                    onClick={() => set('kind', k)}
                    className={`flex flex-col items-start justify-start text-left rounded-lg border px-3 py-2 transition-colors ${form.kind === k
                      ? 'border-accent bg-accent-soft'
                      : 'border-default hover:bg-surface-2'}`}
                  >
                    <span className="block text-sm font-semibold text-primary">{t(`projects:kind.${k}`)}</span>
                    <span className="block text-xs text-muted">{t(`projects:kind.${k}Desc`)}</span>
                  </button>
                ))}
              </div>
            </FormField>
            <FormField label={t('projects:form.status')}>
              <select value={form.status} onChange={(e) => set('status', e.target.value)} className={inputClass}>
                {statusOptions.map((o) => (
                  <option key={o.value} value={o.value}>{t(o.labelKey)}</option>
                ))}
              </select>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('projects:form.startDate')}>
                <input type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} className={inputClass} />
              </FormField>
              <FormField label={form.kind === 'Ongoing' ? t('projects:form.endDateOptional') : t('projects:form.endDate')}>
                <input type="date" value={form.endDate} onChange={(e) => set('endDate', e.target.value)} className={inputClass} />
              </FormField>
            </div>
            <FormField label={t('projects:form.completedDate')} help={t('projects:form.completedHint')}>
              <input type="date" value={form.completedDate} onChange={(e) => set('completedDate', e.target.value)} className={inputClass} />
            </FormField>
            <FormField label={t('projects:form.budget')}>
              <input type="number" value={form.budget} onChange={(e) => set('budget', e.target.value)} className={inputClass} />
            </FormField>
            <FormField label={t('projects:form.participants')}>
              <input value={form.participants} onChange={(e) => set('participants', e.target.value)} className={inputClass} />
            </FormField>
            <FormField label={t('projects:form.deliverables')}>
              <input value={form.deliverables} onChange={(e) => set('deliverables', e.target.value)} className={inputClass} />
            </FormField>
            <FormField label={t('projects:form.relatedLinks')}>
              <input value={form.relatedLinks} onChange={(e) => set('relatedLinks', e.target.value)} className={inputClass} />
            </FormField>
          </div>

          {/* 우측 - 긴 텍스트. 설명 textarea 가 남은 세로 공간 채움 */}
          <div className="flex flex-col gap-3 min-h-0">
            <FormField label={t('projects:form.goal')} className="shrink-0">
              <textarea
                value={form.goal}
                onChange={(e) => set('goal', e.target.value)}
                rows={3}
                className={`${inputClass} resize-none`}
              />
            </FormField>
            <FormField label={t('projects:form.description')} className="flex-1 flex flex-col min-h-0">
              <textarea
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                className={`${inputClass} resize-none flex-1 min-h-0`}
              />
            </FormField>
          </div>
        </div>
      </div>
    </Modal>
  );
}
