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

// ── 2단계: 대체 사슬 · 회의록 승격 · 변경이력에서 복사 ──

/**
 * 대체 사슬 — id 가 속한 사슬을 처음 결정부터 지금 결정까지. 목록 안의 결정만 따라가고 순환이면 멈춘다(서버 ChainIds 와 같은 규칙).
 * 사슬이 없으면 그 결정 하나, 목록에 없으면 빈 배열.
 */
export function chainOf(id: number, list: Decision[]): Decision[] {
  const byId = new Map(list.map((d) => [d.id, d]));
  const self = byId.get(id);
  if (!self) return [];
  const seen = new Set([id]);
  const back: Decision[] = [];
  let cur = self;
  while (cur.supersedesId != null) {
    const p = byId.get(cur.supersedesId);
    if (!p || seen.has(p.id)) break;
    seen.add(p.id);
    back.unshift(p);
    cur = p;
  }
  const out = [...back, self];
  cur = self;
  while (cur.supersededById != null) {
    const n = byId.get(cur.supersededById);
    if (!n || seen.has(n.id)) break;
    seen.add(n.id);
    out.push(n);
    cur = n;
  }
  return out;
}

/** 대체할 수 있는 결정인가 — 확정이고 아직 다른 결정이 대체하고 있지 않을 때(서버 ValidateSupersede). */
export function canSupersede(d: Pick<Decision, 'status' | 'supersededById'>): boolean {
  return d.status === 'Accepted' && d.supersededById == null;
}

/** 문장 → 제목. 첫 줄만, 목록 기호를 떼고 120자 넘으면 '…' (서버 TitleFromText). */
export function titleFromText(text: string): string {
  const first = text.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? '';
  const t = first.replace(/^[-*\s]+/, '');
  return t.length > 120 ? `${t.slice(0, 120).trimEnd()}…` : t;
}

/** 회의 참석자 → 협의자 문자열. [{org, members}] 면 이름만 중복 없이 쉼표로, 아니면 원문(서버 AttendeeNames). */
export function attendeeNames(raw: string): string {
  if (!raw?.trim()) return '';
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const names = parsed.flatMap((o) => (o && typeof o === 'object' && Array.isArray((o as { members?: unknown }).members)
        ? ((o as { members: unknown[] }).members).filter((m): m is string => typeof m === 'string').map((m) => m.trim())
        : []));
      return [...new Set(names.filter(Boolean))].join(', ');
    }
  } catch { /* 예전 평문 */ }
  return raw.trim();
}

/** 회의록 결정 사항 문장 → 그 문장으로 만든 결정(철회 제외). '승격됨' 배지용 — 회의록엔 저장하지 않고 계산한다. */
export function promotedByText(decisions: Decision[]): Map<string, Decision> {
  const m = new Map<string, Decision>();
  for (const d of sortDecisions(decisions)) {
    if (d.status === 'Withdrawn' || !d.sourceText || m.has(d.sourceText)) continue;
    m.set(d.sourceText, d);
  }
  return m;
}

/** 변경이력 id → 그것을 복사해 만든 결정. */
export function copiedByChangeLog(decisions: Decision[]): Map<number, Decision> {
  const m = new Map<number, Decision>();
  for (const d of decisions) if (d.fromChangeLogId != null && !m.has(d.fromChangeLogId)) m.set(d.fromChangeLogId, d);
  return m;
}
