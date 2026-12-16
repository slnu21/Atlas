// 업무일지 자동 기록 문구 — 프리셋·검증·미리보기(순수). 서버 WorkLogLabels(Core/Domain) 와 같은 규칙.
import type { WorkLogLabels } from '../types';

export const WORKLOG_LABEL_MAX = 20;

export const WORKLOG_PRESETS: Record<'ko' | 'en', WorkLogLabels> = {
  ko: { started: '시작', inProgress: '진행', waiting: '대기', completed: '완료', newIssue: '신규', directionChange: '방향 전환', task: '작업', issue: '이슈', subtask: '세부', todo: 'TODO' },
  en: { started: 'Started', inProgress: 'In progress', waiting: 'Waiting', completed: 'Done', newIssue: 'New', directionChange: 'Direction change', task: 'Task', issue: 'Issue', subtask: 'Subtask', todo: 'To-do' },
};

/** 화면 순서 — [ ] 안(상태)과 ( ) 안(종류). */
export const MARKER_FIELDS = ['started', 'inProgress', 'waiting', 'completed', 'newIssue', 'directionChange'] as const;
export const KIND_FIELDS = ['task', 'issue', 'subtask', 'todo'] as const;
export type WorkLogLabelField = (typeof MARKER_FIELDS)[number] | (typeof KIND_FIELDS)[number];

export type LabelError = 'empty' | 'brackets' | 'tooLong';

/** 칸 하나의 문제(없으면 null). 서버 WorkLogLabels.Validate 와 같은 기준. */
export function labelError(value: string): LabelError | null {
  const v = value.trim();
  if (v.length === 0) return 'empty';
  if (v.length > WORKLOG_LABEL_MAX) return 'tooLong';
  if (/[[\]()\r\n]/.test(v)) return 'brackets';
  return null;
}

/** 문제가 있는 칸만 모은 맵. 비어 있으면 저장 가능. */
export function labelErrors(labels: WorkLogLabels): Partial<Record<WorkLogLabelField, LabelError>> {
  const out: Partial<Record<WorkLogLabelField, LabelError>> = {};
  for (const k of [...MARKER_FIELDS, ...KIND_FIELDS]) {
    const e = labelError(labels[k] ?? '');
    if (e) out[k] = e;
  }
  return out;
}

/** 지금 값이 어느 프리셋과 같은지(앞뒤 공백 무시). 아니면 'custom'. */
export function detectPreset(labels: WorkLogLabels): 'ko' | 'en' | 'custom' {
  const same = (p: WorkLogLabels) => [...MARKER_FIELDS, ...KIND_FIELDS].every((k) => (labels[k] ?? '').trim() === p[k]);
  if (same(WORKLOG_PRESETS.ko)) return 'ko';
  if (same(WORKLOG_PRESETS.en)) return 'en';
  return 'custom';
}

export function trimLabels(labels: WorkLogLabels): WorkLogLabels {
  return Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, String(v ?? '').trim()])) as unknown as WorkLogLabels;
}

/** 미리보기 — 서버가 실제로 쓰는 모양과 같게(WorkLogMerge.RenderLeaf). 예시 이름은 호출부가 언어에 맞게. */
export function previewLines(l: WorkLogLabels, s: { parent: string; task: string; subtask: string; task2: string; issue: string; who: string; who2: string; date: string }): string[] {
  return [
    `- ${s.parent}`,
    `  - [${l.completed}] (${l.task}) ${s.task} - ${s.who}, ${s.date}`,
    `    - [${l.completed}] (${l.subtask}) ${s.subtask} - ${s.who}, ${s.date}`,
    `  - [${l.started}] (${l.task}) ${s.task2} - ${s.who}, ${s.date}`,
    `- [${l.inProgress}] (${l.issue}) ${s.issue} - ${s.who2}, ${s.date}`,
  ];
}
