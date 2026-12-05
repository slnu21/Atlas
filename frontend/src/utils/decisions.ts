import type { Decision, DecisionStatus, DecisionType } from '../types';

// 결정 기록 목록의 순수 계산 — 거르기·정렬·검토일. 날짜는 'YYYY-MM-DD' 앞 10자리 문자열 비교.

export const DECISION_TYPES: DecisionType[] = ['Schedule', 'Scope', 'Technical', 'Resource', 'Cost', 'Baseline', 'Other'];

/** 유효한 결정 = 제안·확정. 대체됨·철회는 기본 목록에서 숨긴다. */
export function isLiveDecision(s: DecisionStatus): boolean {
  return s === 'Proposed' || s === 'Accepted';
}

/** 다시 검토할 날이 오늘이거나 지났는가 — 유효한 결정만. */
export function isReviewDue(d: Pick<Decision, 'status' | 'reviewDate'>, todayIso: string): boolean {
  return isLiveDecision(d.status) && !!d.reviewDate && d.reviewDate.slice(0, 10) <= todayIso;
}

export type StatusFilter = 'live' | 'Proposed' | 'all';

export interface DecisionFilter {
  status: StatusFilter;
  type: DecisionType | null;
  reviewDue: boolean;
  keyword: string;
}

/** 제안(결정일 없음) 먼저, 그다음 결정일 최신순, 같은 날이면 나중에 만든 것(id 큰 것) 먼저 — 서버 정렬과 같다. */
export function sortDecisions(list: Decision[]): Decision[] {
  return [...list].sort((a, b) => {
    if (!a.decidedDate !== !b.decidedDate) return a.decidedDate ? 1 : -1;
    const da = a.decidedDate?.slice(0, 10) ?? '', db = b.decidedDate?.slice(0, 10) ?? '';
    if (da !== db) return da < db ? 1 : -1;
    return b.id - a.id;
  });
}

export function filterDecisions(list: Decision[], f: DecisionFilter, todayIso: string): Decision[] {
  const kw = f.keyword.trim().toLowerCase();
  return sortDecisions(list.filter((d) =>
    (f.status === 'all' || (f.status === 'live' ? isLiveDecision(d.status) : d.status === f.status))
    && (!f.type || d.type === f.type)
    && (!f.reviewDue || isReviewDue(d, todayIso))
    && (!kw || [d.title, d.content, d.background, d.alternatives].some((s) => s.toLowerCase().includes(kw)))));
}

/** 유효한 결정을 먼저, 대체됨·철회를 뒤로 나눈다(작업·이슈 상세의 '관련 결정' 섹션). */
export function splitLive(list: Decision[]): { live: Decision[]; past: Decision[] } {
  const sorted = sortDecisions(list);
  return { live: sorted.filter((d) => isLiveDecision(d.status)), past: sorted.filter((d) => !isLiveDecision(d.status)) };
}
