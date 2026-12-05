import { parseAssigneeTokens } from './assigneeTokens';
import type { IssueStatus, IssueWbsLinkType, KanbanItem, WbsItem } from '../types';

// 칸반 카드(B 정보 카드)·백로그 열의 순수 계산. 날짜는 '일 번호'(로컬 자정 기준 정수)로 비교한다.

const DAY = 86_400_000;

/** 'YYYY-MM-DD…' → 로컬 날짜의 일 번호. 서버가 시각을 붙여 보내도 날짜 부분만 쓴다. */
export function dayNum(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  return Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
}

export function todayNum(now = new Date()): number {
  return Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY);
}

/** 일 번호 → 'YYYY-MM-DD'. */
export function isoOfDay(day: number): string {
  return new Date(day * DAY).toISOString().slice(0, 10);
}

/** 끝난 항목인가 — WBS 완료·중단, 이슈 해결·닫힘. */
export function closedOf(it: Pick<KanbanItem, 'kind' | 'status'>): 'done' | 'susp' | null {
  if (it.kind === 'wbs') return it.status === 'Done' ? 'done' : it.status === 'Suspended' ? 'susp' : null;
  return it.status === 'Resolved' || it.status === 'Closed' ? 'done' : null;
}

export type DueTone = 'done' | 'susp' | 'none' | 'over' | 'soon' | 'ok';
export interface DueInfo { tone: DueTone; days: number | null }

/** 마감 알약 — 지남(빨강) · 3일 이내(주황) · 여유 · 일정 미정(점선) · 끝남. days = 마감 − 오늘. */
export function dueInfo(it: Pick<KanbanItem, 'kind' | 'status' | 'dueDate'>, today: number): DueInfo {
  const closed = closedOf(it);
  const d = dayNum(it.dueDate);
  const days = d == null ? null : d - today;
  if (closed) return { tone: closed, days };
  if (days == null) return { tone: 'none', days };
  return { tone: days < 0 ? 'over' : days <= 3 ? 'soon' : 'ok', days };
}

/** 시작 지연 — 계획 시작일이 오늘이거나 지났는데 아직 '예정'(WbsPage 의 isOverdueToStart 와 같은 기준). */
export function isLateStart(it: Pick<KanbanItem, 'kind' | 'status' | 'startDate'>, today: number): boolean {
  if (it.kind !== 'wbs' || it.status !== 'Planned') return false;
  const s = dayNum(it.startDate);
  return s != null && s <= today;
}

export type CardProgress =
  | { kind: 'sub'; p: number; done: number; total: number }
  | { kind: 'time'; p: number; late: boolean };

/** 진행 막대 — 세부 단계가 있으면 그 비율, 없으면 진행 중 작업의 기간 경과. 끝난 항목은 없음. */
export function cardProgress(it: KanbanItem, today: number): CardProgress | null {
  if (closedOf(it)) return null;
  const total = it.subtaskTotal ?? 0;
  if (total > 0) {
    const done = Math.min(total, it.subtaskDone ?? 0);
    return { kind: 'sub', p: done / total, done, total };
  }
  if (it.status !== 'InProgress') return null;
  const s = dayNum(it.startDate), e = dayNum(it.dueDate);
  if (s == null || e == null) return null;
  const span = Math.max(1, e - s);
  return { kind: 'time', p: Math.min(1, Math.max(0, (today - s) / span)), late: today > e };
}

/** 백로그(일정 미정) — 끝나지 않았는데 계획 시작·종료 중 하나라도 비어 있는 작업. isUndatedWbs 와 같은 정의. */
export function isBacklogCard(it: KanbanItem): boolean {
  if (it.kind !== 'wbs' || closedOf(it)) return false;
  return !it.startDate || !it.dueDate;
}

/** 작업 id → 상위 경로('구현 › 화면'). 자기 자신은 빼고 가까운 조상 2단계까지, 더 깊으면 앞을 '…' 로. */
export function wbsPaths(tree: WbsItem[], depth = 2): Map<number, string> {
  const out = new Map<number, string>();
  const walk = (nodes: WbsItem[], trail: string[]) => {
    for (const n of nodes) {
      if (trail.length) {
        const tail = trail.slice(-depth);
        out.set(n.id, (trail.length > depth ? ['…', ...tail] : tail).join(' › '));
      }
      if (n.children?.length) walk(n.children, [...trail, n.name]);
    }
  };
  walk(tree, []);
  return out;
}

export interface IssueStat { count: number; blocked: boolean }

/** 작업별 연결 이슈 — 열린(Open·InProgress) 이슈 수, 그중 '막음' 링크가 있으면 막힘. */
export function issueStats(
  links: { issueId: number; wbsItemId: number; type: IssueWbsLinkType }[],
  issues: { id: number; status: IssueStatus }[],
): Map<number, IssueStat> {
  const open = new Set(issues.filter((i) => i.status === 'Open' || i.status === 'InProgress').map((i) => i.id));
  const out = new Map<number, IssueStat>();
  const seen = new Set<string>();
  for (const l of links) {
    if (!open.has(l.issueId)) continue;
    const s = out.get(l.wbsItemId) ?? { count: 0, blocked: false };
    const key = `${l.issueId}:${l.wbsItemId}`;
    if (!seen.has(key)) { seen.add(key); s.count++; }
    if (l.type === 'Blocks') s.blocked = true;
    out.set(l.wbsItemId, s);
  }
  return out;
}

/** 담당자 동그라미 — 이름 토큰과 첫 글자. */
export function avatarsOf(assignee: string | null | undefined): { name: string; initial: string }[] {
  return parseAssigneeTokens(assignee).map((name) => ({ name, initial: [...name][0]?.toUpperCase() ?? '?' }));
}

/** 이름 → 고정 색 번호(프로젝트 색 팔레트 재사용 — 테마를 따라간다). */
export function nameHash(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return h;
}

/** 백로그 카드를 보드로 옮길 때 제안할 기간 — 이미 있는 날짜는 살리고, 없으면 오늘부터 1주. */
export function suggestRange(it: Pick<KanbanItem, 'startDate' | 'dueDate'>, today: number): { start: string; end: string } {
  const s = dayNum(it.startDate), e = dayNum(it.dueDate);
  const start = s ?? (e != null ? Math.min(today, e) : today);
  const end = e ?? start + 6;
  return { start: isoOfDay(start), end: isoOfDay(Math.max(start, end)) };
}
