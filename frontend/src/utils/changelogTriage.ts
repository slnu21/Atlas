import type { ChangeLog } from '../types';

// 변경이력 정리하기(#7 2단계)의 '추정' — 내용만 보고 꼬리표를 붙인다. 자동으로 옮기지는 않는다.
// 작업 기록 = 커밋 머리말(feat:·fix:)·출처 작업/이슈·"완료·추가·수정" 같은 말·짧은 한 줄.
// 방향 전환 = "전환·중단·미루·합의·대신" 같은 말(2점)·영향 높음 이상(1점) — 영향만 높은 작업 기록(핫픽스 등)이 방향 전환으로 잡히지 않게.
// 점수가 2 이상이고 상대보다 높아야(방향 전환은 같아도) 그쪽으로 본다.

export type TriageKind = 'work' | 'dir' | 'unk';
export type TriageReason = 'prefix' | 'source' | 'workWord' | 'short' | 'impact' | 'dirWord';
export interface TriageGuess { kind: TriageKind; reasons: TriageReason[] }

const PREFIX = /^(feat|fix|chore|docs|refactor|test|perf|style|build|ci|revert)(\([^)]*\))?!?:/i;
const WORK_WORDS = /(완료|추가|수정|업데이트|구현|적용|개선|정리|배포|fixed|added|update|implement|bump)/i;
const DIR_WORDS = /(전환|중단|미루|연기|합의|대신|변경하기로|취소|보류|축소|확대|철회|방향|pivot|instead|postpone|cancel|drop)/i;

export function firstLine(content: string): string {
  return content.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('#')) ?? '';
}

export function guessChangeLog(c: Pick<ChangeLog, 'content' | 'impact' | 'sourceIssueId' | 'sourceWbsItemId'>): TriageGuess {
  const line = firstLine(c.content).replace(/^[-*>\s]+/, '');
  const singleLine = c.content.trim().split('\n').filter((l) => l.trim()).length <= 1;
  const work: TriageReason[] = [];
  const dir: TriageReason[] = [];
  let ws = 0, ds = 0;
  if (PREFIX.test(line)) { work.push('prefix'); ws += 2; }
  if (c.sourceWbsItemId != null || c.sourceIssueId != null) { work.push('source'); ws += 1; }
  if (WORK_WORDS.test(line)) { work.push('workWord'); ws += 1; }
  if (singleLine && line.length > 0 && line.length <= 20) { work.push('short'); ws += 1; }
  if (c.impact === 'High' || c.impact === 'Critical') { dir.push('impact'); ds += 1; }
  if (DIR_WORDS.test(c.content)) { dir.push('dirWord'); ds += 2; }
  if (ds >= 2 && ds >= ws) return { kind: 'dir', reasons: dir };
  if (ws >= 2 && ws > ds) return { kind: 'work', reasons: work };
  return { kind: 'unk', reasons: [] };
}

const LINE_PREFIX = /^(feat|fix|chore|docs|refactor|test|perf|style|build|ci|revert)(\([^)]*\))?!?:\s*/i;

/** 요약 한 줄 — "요약:" 줄이 있으면 그 뒤, 없으면 제목·목록 기호를 뗀 첫 줄. 80자 cap (서버 ChangeLogService.SummaryLine). */
export function summaryLine(content: string): string {
  const lines = content.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const cap = (s: string) => (s.length > 80 ? `${s.slice(0, 80)}…` : s);
  for (const l of lines) {
    const m = /^(요약:|summary:)\s*(.*)$/i.exec(l);
    if (m && m[2].trim()) return cap(m[2].trim());
  }
  for (const l of lines) {
    if (l.startsWith('#')) continue;
    const t = l.replace(/^[-*>\s]+/, '');
    if (/^(요약:|summary:)/i.test(t)) continue;
    if (t) return cap(t);
  }
  return '';
}

/** 업무일지로 옮길 줄 미리보기 — 서버 WorkLogLine 과 같다(머리말 제거 + 출처 괄호). */
export function workLogLine(c: Pick<ChangeLog, 'content' | 'sourceWbsItemName' | 'sourceIssueTitle'>, issueLabel: (title: string) => string): string {
  const text = summaryLine(c.content).replace(LINE_PREFIX, '').trim();
  if (!text) return '';
  const src = c.sourceWbsItemName || (c.sourceIssueTitle ? issueLabel(c.sourceIssueTitle) : '');
  return src ? `- ${text} (${src})` : `- ${text}`;
}

/** 업무일지가 들어갈 날 — 주말이면 금요일(서버 WorkLogService.ToWeekdayDate). 'YYYY-MM-DD'. */
export function weekdayDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  if (dow === 6) dt.setUTCDate(dt.getUTCDate() - 1);
  if (dow === 0) dt.setUTCDate(dt.getUTCDate() - 2);
  return dt.toISOString().slice(0, 10);
}
