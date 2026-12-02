// 프로젝트 맵(GitHub #4, 4-2) 데이터 모델 — 순수 함수.
// 단계(땅) = 최상위 WBS 항목 중 자식이 있는 것, 작업(지점) = Kind=Task 인 모든 WBS 항목(그룹은 지점이 아니다).
// 이슈·업무정보·변경이력은 연결된 작업 곁에 놓이고, 아무 데도 안 걸리면 바깥(외톨이)으로 밀린다.
// 회의록은 실행 항목을 승격한 이슈·작업과 이어지면 그 곁에, 아니면 '회의 날짜에 지나던 길 위'에 놓인다(trail).
// 시각은 '일(day) 번호' — 로컬 날짜 기준 epoch day(정수 = 그날 0시, 소수 = 하루 중 시각).
import type { ChangeLog, DevInfoItem, Issue, IssueStatus, IssueWbsLinkType, WbsDependency, WbsDependencyType, WbsItem, WbsStatus } from '../../types';
import { wbsWeightOf } from '../wbsWeight';
import { parseActionItems, parseAttendees } from '../meetingHelpers';

export type NodeType = 'task' | 'issue' | 'doc' | 'change' | 'meeting';
export type EdgeKind = 'dep' | 'child' | 'blocks' | 'relates' | 'doc' | 'source' | 'meeting';

export interface MapEdge { s: string; t: string; kind: EdgeKind; depType?: WbsDependencyType }

export interface MapNode {
  id: string;            // 'wbs-12' | 'issue-3' | 'dev-5' | 'change-9' | 'meet-4'
  type: NodeType;
  refId: number;
  name: string;
  phase: string | null;  // MapPhase.id, 연결 없는 이슈·자료·변경은 null
  weight: number;
  created: number | null;
  // 작업
  status?: WbsStatus;
  milestone?: boolean;
  assignee?: string;
  start?: number | null;
  end?: number | null;
  startedDay?: number | null;
  doneDay?: number | null;
  // 이슈
  issueStatus?: IssueStatus;
  resolvedDay?: number | null;
  // 회의(연결 없을 때) — 회의 날짜에 지나던 길: 완료 순서상 앞 작업 a, 뒤 작업 b, 그 사이 비율 t(0..1)
  trail?: MeetingTrail;
  links: MapEdge[];
}

export interface MeetingTrail { a: string | null; b: string | null; t: number }

export interface MapPhase { id: string; name: string; refId: number | null; order: number }

export interface MapModel {
  nodes: Map<string, MapNode>;
  edges: MapEdge[];
  phases: MapPhase[];
  /** 항목별 활동 시각(일 번호, 오름차순). ActivityLog + 실적일·생성일 보정. */
  pulse: Map<string, number[]>;
}

export interface PulseRow { entityType: string; entityId: number; timestamp: string }
export interface IssueLinkRow { issueId: number; wbsItemId: number; type?: IssueWbsLinkType }
export interface DocLinkRow { wbsItemId: number; devInfoItemId: number }
export interface MeetingRow { id: number; date: string; topic: string; attendees: string; actionItems: string }

export interface MapInput {
  wbs: WbsItem[];               // 트리(children) — wbsApi.getByProject 결과
  deps: WbsDependency[];
  issues: Issue[];
  issueLinks: IssueLinkRow[];
  docs: DevInfoItem[];
  docLinks: DocLinkRow[];
  changes: ChangeLog[];
  pulse: PulseRow[];
  meetings?: MeetingRow[];
  ungroupedName: string;        // 자식 없는 최상위 작업을 모으는 땅 이름(i18n)
}

const DAY = 86_400_000;

/** 'YYYY-MM-DD' 는 그날 0시, 시각이 붙은 ISO 는 로컬 시각의 소수 일. 오프셋 없는 서버 DateTime 은 UTC 로 본다. */
export function dayOf(s: string | null | undefined): number | null {
  if (!s) return null;
  if (s.length <= 10) {
    const [y, m, d] = s.split('-').map(Number);
    if (!y || !m || !d) return null;
    return Date.UTC(y, m - 1, d) / DAY;
  }
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const dt = new Date(ms);
  return (ms - dt.getTimezoneOffset() * 60_000) / DAY;
}

/** 계획·실적 날짜(시각 의미 없음) — 서버가 "2026-12-12T00:00:00" 처럼 시각을 붙여 보내도 날짜 부분만 쓴다(시간대 밀림 방지). */
export const dateDay = (s: string | null | undefined): number | null => dayOf(s ? s.slice(0, 10) : s);

export function todayDay(now = new Date()): number {
  return Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / DAY);
}

export function formatDay(day: number): string {
  const d = new Date(Math.floor(day) * DAY);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

const ENTITY_PREFIX: Record<string, string> = { WbsItem: 'wbs', Issue: 'issue', DevInfoItem: 'dev', ChangeLog: 'change', Meeting: 'meet' };

/** 참석자 JSON(조직별 구성원) → '이름, 이름' (옛 데이터는 원문 그대로). '내 것' 필터가 담당자처럼 쓴다. */
function attendeeNames(raw: string): string {
  const orgs = parseAttendees(raw);
  return orgs.length ? orgs.flatMap((o) => o.members).join(', ') : raw;
}

export function isOpenIssue(n: MapNode): boolean {
  return n.type === 'issue' && (n.issueStatus === 'Open' || n.issueStatus === 'InProgress');
}
export function isOpenTask(n: MapNode): boolean {
  return n.type === 'task' && n.status !== 'Done' && n.status !== 'Suspended';
}

export function buildModel(input: MapInput): MapModel {
  const nodes = new Map<string, MapNode>();
  const phases: MapPhase[] = [];
  const edges: MapEdge[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (s: string, t: string, kind: EdgeKind, depType?: WbsDependencyType) => {
    if (s === t || !nodes.has(s) || !nodes.has(t)) return;
    const key = kind === 'dep' || kind === 'child' ? `${kind}:${s}>${t}` : `${kind}:${[s, t].sort().join('|')}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    const e: MapEdge = depType ? { s, t, kind, depType } : { s, t, kind };
    edges.push(e);
  };

  // 단계와 작업
  let ungrouped: MapPhase | null = null;
  const visit = (it: WbsItem, phase: string, parentTask: string | null) => {
    const kids = it.children ?? [];
    let me = parentTask;
    if (it.kind !== 'Group') {
      const id = `wbs-${it.id}`;
      const done = it.status === 'Done';
      nodes.set(id, {
        id, type: 'task', refId: it.id, name: it.name, phase,
        weight: wbsWeightOf(it, kids.length > 0),
        created: dayOf(it.createdAt),
        status: it.status, milestone: it.isMilestone, assignee: it.assignee,
        start: dateDay(it.startDate), end: dateDay(it.endDate) ?? dateDay(it.startDate),
        startedDay: dateDay(it.actualStartDate),
        doneDay: done ? (dateDay(it.completedDate) ?? dateDay(it.endDate) ?? dateDay(it.updatedAt)) : null,
        links: [],
      });
      if (parentTask) edges.push({ s: parentTask, t: id, kind: 'child' });
      me = id;
    }
    for (const k of kids) visit(k, phase, me);
  };
  const roots = [...input.wbs].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const r of roots) {
    if ((r.children ?? []).length > 0) {
      const p: MapPhase = { id: `phase-${r.id}`, name: r.name, refId: r.id, order: phases.length };
      phases.push(p);
      visit(r, p.id, null);
    } else {
      if (!ungrouped) { ungrouped = { id: 'phase-none', name: input.ungroupedName, refId: null, order: -1 }; }
      visit(r, ungrouped.id, null);
    }
  }
  if (ungrouped) { ungrouped.order = phases.length; phases.push(ungrouped); }
  // child 간선도 중복 방지 집합에 등록
  for (const e of edges) edgeKeys.add(`${e.kind}:${e.s}>${e.t}`);

  for (const i of input.issues) {
    nodes.set(`issue-${i.id}`, {
      id: `issue-${i.id}`, type: 'issue', refId: i.id, name: i.title, phase: null, weight: 1,
      created: dateDay(i.occurredOn) ?? dayOf(i.createdAt), issueStatus: i.status, resolvedDay: dateDay(i.resolvedDate),
      assignee: i.assigneeName ?? undefined, links: [],
    });
  }
  for (const d of input.docs) {
    nodes.set(`dev-${d.id}`, { id: `dev-${d.id}`, type: 'doc', refId: d.id, name: d.title, phase: null, weight: 1, created: dayOf(d.createdAt), links: [] });
  }
  for (const c of input.changes) {
    const first = c.content.split('\n').find((l) => l.trim()) ?? '';
    nodes.set(`change-${c.id}`, {
      id: `change-${c.id}`, type: 'change', refId: c.id, name: first.replace(/^#+\s*/, '').slice(0, 60), phase: null, weight: 1,
      created: dateDay(c.date), links: [],
    });
  }

  const meetingItems = new Map<string, ReturnType<typeof parseActionItems>>();
  for (const mt of input.meetings ?? []) {
    const id = `meet-${mt.id}`, d = dateDay(mt.date);
    nodes.set(id, {
      id, type: 'meeting', refId: mt.id, name: mt.topic.trim() || (d != null ? formatDay(d) : ''), phase: null, weight: 1,
      created: d, end: d, assignee: attendeeNames(mt.attendees) || undefined, links: [],
    });
    meetingItems.set(id, parseActionItems(mt.actionItems));
  }

  for (const d of input.deps) addEdge(`wbs-${d.predecessorId}`, `wbs-${d.successorId}`, 'dep', d.type);
  for (const l of input.issueLinks) addEdge(`issue-${l.issueId}`, `wbs-${l.wbsItemId}`, l.type === 'Blocks' ? 'blocks' : 'relates');
  for (const l of input.docLinks) addEdge(`dev-${l.devInfoItemId}`, `wbs-${l.wbsItemId}`, 'doc');
  for (const c of input.changes) {
    if (c.sourceWbsItemId != null) addEdge(`wbs-${c.sourceWbsItemId}`, `change-${c.id}`, 'source');
    if (c.sourceIssueId != null) addEdge(`issue-${c.sourceIssueId}`, `change-${c.id}`, 'source');
  }
  // 회의 → 실행 항목을 승격해 만든 이슈·작업(회의록에 남은 진짜 연결)
  for (const [id, items] of meetingItems) for (const a of items) {
    if (a.promotedIssueId != null) addEdge(id, `issue-${a.promotedIssueId}`, 'meeting');
    if (a.promotedWbsItemId != null) addEdge(id, `wbs-${a.promotedWbsItemId}`, 'meeting');
  }
  for (const e of edges) { nodes.get(e.s)!.links.push(e); nodes.get(e.t)!.links.push(e); }

  // 작업 아닌 항목의 땅: 연결된 작업(없으면 연결된 이슈 경유)의 단계
  const phaseVia = (n: MapNode, depth: number): string | null => {
    for (const e of n.links) {
      const o = nodes.get(e.s === n.id ? e.t : e.s)!;
      if (o.type === 'task') return o.phase;
    }
    if (depth > 0) for (const e of n.links) {
      const o = nodes.get(e.s === n.id ? e.t : e.s)!;
      const p = o.type !== 'task' ? phaseVia(o, depth - 1) : null;
      if (p) return p;
    }
    return null;
  };
  for (const n of nodes.values()) if (n.type !== 'task') n.phase = phaseVia(n, 1);

  // 연결 없는 회의 → 회의 날짜에 지나던 길(완료 순서) 위
  const route = [...nodes.values()].filter((n) => n.type === 'task' && n.doneDay != null).sort((a, b) => a.doneDay! - b.doneDay! || a.refId - b.refId);
  const openTasks = [...nodes.values()].filter(isOpenTask);
  const allTasks = [...nodes.values()].filter((n) => n.type === 'task' && n.status !== 'Suspended');
  for (const n of nodes.values()) {
    if (n.type !== 'meeting' || n.links.length) continue;
    n.trail = meetingTrail(route, openTasks, n.created, allTasks);
    const near = trailHost(n.trail);
    n.phase = near ? nodes.get(near)!.phase : null;
  }

  // 활동 맥박
  const pulse = new Map<string, number[]>();
  const push = (id: string, d: number | null | undefined) => {
    if (d == null || !nodes.has(id)) return;
    const a = pulse.get(id);
    if (a) a.push(d); else pulse.set(id, [d]);
  };
  for (const p of input.pulse) {
    const pre = ENTITY_PREFIX[p.entityType];
    if (pre) push(`${pre}-${p.entityId}`, dayOf(p.timestamp));
  }
  // 로그 보존기간(180일)이 지나도 '지나온 길'이 끊기지 않게 실적일·생성일을 보정 점으로
  for (const n of nodes.values()) {
    if (n.type === 'task') { push(n.id, n.startedDay); if (n.doneDay != null) push(n.id, n.doneDay + 0.5); }
    else { push(n.id, n.created); if (n.resolvedDay != null) push(n.id, n.resolvedDay + 0.5); }
  }
  for (const a of pulse.values()) a.sort((x, y) => x - y);

  return { nodes, edges, phases, pulse };
}

export const neighbors = (m: MapModel, id: string): Set<string> =>
  new Set((m.nodes.get(id)?.links ?? []).map((e) => (e.s === id ? e.t : e.s)));

/** c 시점까지의 마지막 활동(일 번호). 없으면 -Infinity. */
export function lastActivity(m: MapModel, id: string, c: number): number {
  const a = m.pulse.get(id);
  if (!a || !a.length || a[0] > c) return -Infinity;
  let lo = 0, hi = a.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a[mid] <= c) lo = mid; else hi = mid - 1; }
  return a[lo];
}

/** 최근 활동 강도 0..1 — 9일 반감에 가까운 지수 감쇠. */
export function heat(m: MapModel, id: string, c: number): number {
  const l = lastActivity(m, id, c);
  return Number.isFinite(l) ? Math.exp(-(c - l) / 9) : 0;
}

export const doneAt = (n: MapNode, c: number) => n.doneDay != null && n.doneDay <= c;
export const touchedAt = (m: MapModel, n: MapNode, c: number) => doneAt(n, c) || Number.isFinite(lastActivity(m, n.id, c));

export interface PhaseState { n: number; nDone: number; pct: number; state: 'done' | 'active' | 'plain' }

export function phaseState(m: MapModel, phaseId: string, c: number): PhaseState {
  const ts = [...m.nodes.values()].filter((n) => n.type === 'task' && n.phase === phaseId && n.status !== 'Suspended');
  const w = ts.reduce((s, t) => s + t.weight, 0);
  const done = ts.filter((t) => doneAt(t, c));
  const wd = done.reduce((s, t) => s + t.weight, 0);
  const started = ts.some((t) => touchedAt(m, t, c));
  return {
    n: ts.length, nDone: done.length, pct: w > 0 ? Math.round((wd / w) * 100) : 0,
    state: ts.length > 0 && done.length === ts.length ? 'done' : started ? 'active' : 'plain',
  };
}

/** 열린 '막음' 이슈에 걸린 작업. */
export function blockedTasks(m: MapModel): Set<string> {
  const out = new Set<string>();
  for (const e of m.edges) if (e.kind === 'blocks' && isOpenIssue(m.nodes.get(e.s)!)) out.add(e.t);
  return out;
}

export type AttentionReason = 'overdue' | 'blocked' | 'cold' | 'orphan';
export interface AttentionItem { id: string; reason: AttentionReason; days: number }

/** 주의 큐 — 지연 › 막힘 › 오래 조용(진행·대기인데 7일 넘게 활동 없음) › 어디에도 안 걸린 열린 이슈. */
export function attentionItems(m: MapModel, today: number): AttentionItem[] {
  const blk = blockedTasks(m), out: AttentionItem[] = [];
  const rank: Record<AttentionReason, number> = { overdue: 0, blocked: 1, cold: 2, orphan: 3 };
  for (const n of m.nodes.values()) {
    if (isOpenTask(n)) {
      const l = lastActivity(m, n.id, today + 0.999);
      if (n.end != null && n.end < today) out.push({ id: n.id, reason: 'overdue', days: today - n.end });
      else if (blk.has(n.id)) out.push({ id: n.id, reason: 'blocked', days: 0 });
      else if ((n.status === 'InProgress' || n.status === 'Waiting') && Number.isFinite(l) && today - l > 7) out.push({ id: n.id, reason: 'cold', days: Math.floor(today - l) });
    } else if (isOpenIssue(n) && n.links.length === 0) out.push({ id: n.id, reason: 'orphan', days: 0 });
  }
  return out.sort((a, b) => rank[a.reason] - rank[b.reason] || b.days - a.days);
}

/** 지나온 길 — c 시점까지 완료된 작업을 완료 순서로, 끝은 가장 최근에 손댄 열린 작업(지금 위치). */
export function journey(m: MapModel, c: number): { done: MapNode[]; current: MapNode | null } {
  const tasks = [...m.nodes.values()].filter((n) => n.type === 'task');
  const done = tasks.filter((t) => doneAt(t, c)).sort((a, b) => a.doneDay! - b.doneDay! || a.refId - b.refId);
  let current: MapNode | null = null, best = -Infinity;
  for (const t of tasks) {
    if (doneAt(t, c) || t.status === 'Suspended') continue;
    const l = lastActivity(m, t.id, c);
    if (l > best) { best = l; current = t; }
  }
  return { done, current: Number.isFinite(best) ? current : null };
}

/** 길 위 회의가 '얹히는' 작업 — 앞뒤 중 날짜상 더 가까운 쪽. 지도의 칸 자리·서랍의 '그 무렵 회의'가 같은 규칙을 쓴다. */
export const trailHost = (tr: MeetingTrail): string | null => (tr.t < 0.5 ? tr.a ?? tr.b : tr.b ?? tr.a);

/** 이 작업 칸에 얹힌(길 위) 회의들 — 날짜 순. */
export function meetingsOn(m: MapModel, taskId: string): MapNode[] {
  return [...m.nodes.values()].filter((n) => n.type === 'meeting' && n.trail && trailHost(n.trail) === taskId).sort((a, b) => (a.created ?? 0) - (b.created ?? 0));
}

/**
 * 회의 날짜 d 에 프로젝트가 지나던 길 위의 자리. route = 완료 순서로 정렬된 완료 작업.
 * 그날 이전 마지막 완료 a 와 다음 완료 b 사이(완료일 비율 t). 길 끝을 넘은 날짜면 계획상 그 무렵의
 * 열린 작업(시작일이 가장 가까운 것)을 b 로 잡아 길 끝에서 이어지게 한다. 첫 완료보다 이른 회의는
 * 길 시작점에 몰리지 않게 계획 시작일이 가장 가까운 작업(상태 무관, planned) 곁에 둔다.
 */
export function meetingTrail(route: MapNode[], open: MapNode[], d: number | null, planned: MapNode[] = open): MeetingTrail {
  if (d == null) return { a: route.at(-1)?.id ?? null, b: null, t: 0 };
  let i = -1;
  for (let j = 0; j < route.length; j++) if (route[j].doneDay! <= d + 0.999) i = j;
  const a = i >= 0 ? route[i] : null;
  let b: MapNode | null = a ? route[i + 1] ?? null : null;
  if (!b) {
    let best = Infinity;
    for (const o of a ? open : planned) {
      const k = o.start ?? o.end;
      if (k == null) continue;
      const dd = Math.abs(k - d);
      if (dd < best || (dd === best && b && o.refId < b.refId)) { best = dd; b = o; }
    }
  }
  if (!a && !b) b = route[0] ?? null;
  if (!a) return { a: null, b: b?.id ?? null, t: 1 };
  if (!b) return { a: a.id, b: null, t: 0 };
  const ta = a.doneDay!, tb = b.doneDay ?? b.start ?? b.end ?? ta;
  const t = tb > ta ? Math.min(1, Math.max(0, (d - ta) / (tb - ta))) : 0.5;
  return { a: a.id, b: b.id, t: Math.min(0.85, Math.max(0.15, t)) };
}

/** 이름 검색(공백 무시·대소문자 무시). */
export function searchNodes(m: MapModel, q: string): string[] {
  const k = q.trim().toLowerCase();
  if (!k) return [];
  return [...m.nodes.values()].filter((n) => n.name.toLowerCase().includes(k)).map((n) => n.id);
}
