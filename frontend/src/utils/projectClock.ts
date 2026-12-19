// 프로젝트 시계(대시보드 상단) 데이터 모델 — 순수 함수.
// 시계 한 바퀴 = 프로젝트 기간(12시 = 시작일), 동심 트랙 = 단계(최상위 WBS 중 자식이 있는 것), 트랙 위 호 = 작업.
// 바깥 테두리 표식: 안쪽 줄 회의록, 바깥 줄 결정(결정 기록 + 방향 전환 변경이력). 표식마다 연결된 작업 id 를 들고 다닌다.
// 시각 단위는 프로젝트 맵과 같은 '일 번호'(로컬 날짜 기준 epoch day) — dateDay/dayOf 를 그대로 쓴다.
import type { ChangeLog, Decision, WbsItem, WbsStatus } from '../types';
import { dateDay, dayOf } from './projectMap/model';
import { parseActionItems } from './meetingHelpers';
import { wbsWeightOf } from './wbsWeight';

/** 그릴 작업이 이보다 많으면 단계마다 호 하나로 묶는다(트랙이 너무 얇아짐). */
export const CLOCK_ROLLUP_THRESHOLD = 60;
/** 같은 줄에 쌓을 수 있는 표식 층 수. 넘치면 가장 덜 붐비는 층에 겹친다. */
export const CLOCK_MARKER_STACKS = 3;

export interface ClockTask {
  id: number;
  name: string;
  start: number;
  end: number;          // 포함(그날까지)
  status: WbsStatus;
  milestone: boolean;
  assignee: string;
  lane: number;         // 단계 안 레인(0 = 안쪽)
}

export interface ClockRollup { start: number; end: number; done: number; total: number }

export interface ClockPhase {
  key: string;
  name: string;
  refId: number | null;
  lanes: number;
  tasks: ClockTask[];
  rollup?: ClockRollup; // 묶음 모드일 때만
}

export type ClockMarkerKind = 'meeting' | 'decision' | 'change';

export interface ClockMarker {
  kind: ClockMarkerKind;
  refId: number;
  day: number;
  title: string;
  wbsIds: number[];
  stack: number;        // 0 = 줄의 기본 자리, 1.. = 바깥으로 쌓임
}

export interface ClockModel {
  start: number;        // 시계 12시 = 이 날 0시
  end: number;          // 이 날이 끝나면 한 바퀴
  phases: ClockPhase[];
  undated: number;      // 날짜가 없어 시계에서 빠진 작업 수
  markers: ClockMarker[];
  rolledUp: boolean;
}

export interface ClockMeetingRow { id: number; date: string; topic: string; actionItems: string }

export interface ClockInput {
  wbs: WbsItem[];                 // 트리(children) — wbsApi.getByProject 결과
  meetings: ClockMeetingRow[];
  decisions: Decision[];
  changes: ChangeLog[];
  projectStart?: string | null;
  projectEnd?: string | null;
  ungroupedName: string;          // 자식 없는 최상위 작업을 모으는 트랙 이름(i18n)
  rollupThreshold?: number;
}

/** 일 번호 → 각도(라디안, 12시 = 0, 시계 방향). end 날의 끝이 한 바퀴. */
export function clockAngle(day: number, start: number, end: number): number {
  return ((day - start) / (end - start + 1)) * Math.PI * 2;
}

/** 일정 경과율 0..1 — 시작일 0시 = 0, 종료일이 끝나면 1. 범위 밖은 자른다. */
export function elapsedRatio(today: number, start: number, end: number): number {
  return Math.min(1, Math.max(0, (today - start) / (end - start + 1)));
}

/** 진척 − 경과 (퍼센트포인트, 반올림). 음수 = 일정보다 뒤처짐. */
export function scheduleGapPoints(progress: number, elapsed: number): number {
  return Math.round(progress * 100) - Math.round(elapsed * 100);
}

/** 탐욕 레인 배정 — 시작일 순으로, 끝난 레인(끝 < 시작)에 넣는다. 반환 = 입력 순서대로의 레인 번호. */
export function packLanes(spans: { start: number; end: number }[]): number[] {
  const order = spans.map((_, i) => i).sort((a, b) => spans[a].start - spans[b].start || spans[a].end - spans[b].end);
  const laneEnd: number[] = [];
  const lanes = new Array<number>(spans.length);
  for (const i of order) {
    let k = laneEnd.findIndex((e) => e < spans[i].start);
    if (k < 0) { k = laneEnd.length; laneEnd.push(0); }
    laneEnd[k] = spans[i].end;
    lanes[i] = k;
  }
  return lanes;
}

/** 표식 쌓기 — 날짜순으로, 앞 표식과 minGap(일) 이상 떨어진 가장 안쪽 층에. 반환 = 입력 순서대로의 층. */
export function stackMarkers(days: number[], minGap: number, maxStacks = CLOCK_MARKER_STACKS): number[] {
  const order = days.map((_, i) => i).sort((a, b) => days[a] - days[b]);
  const last: number[] = [];
  const out = new Array<number>(days.length);
  for (const i of order) {
    let s = last.findIndex((l) => days[i] - l >= minGap);
    if (s < 0) {
      if (last.length < maxStacks) s = last.length;
      else s = last.indexOf(Math.min(...last)); // 다 찼으면 가장 오래 비어 있던 층에 겹친다
    }
    last[s] = days[i];
    out[i] = s;
  }
  return out;
}

const uniq = (xs: number[]) => [...new Set(xs)];

export function buildClockModel(input: ClockInput): ClockModel | null {
  const threshold = input.rollupThreshold ?? CLOCK_ROLLUP_THRESHOLD;

  // 1) 단계와 그릴 작업(자식 없는 Task). 자식이 있는 Task(상위 작업)는 자식이 대신 그려진다.
  interface Raw { phase: number; task: Omit<ClockTask, 'lane'>; weight: number }
  const phases: ClockPhase[] = [];
  const raws: Raw[] = [];
  let undated = 0;
  const UNGROUPED = -1;
  let hasUngrouped = false;
  const visit = (it: WbsItem, phase: number) => {
    const kids = it.children ?? [];
    if (it.kind !== 'Group' && kids.length === 0) {
      const s0 = dateDay(it.startDate), e0 = dateDay(it.endDate);
      const start = s0 ?? e0, end = e0 ?? s0;
      if (start == null || end == null) undated++;
      else raws.push({
        phase,
        task: { id: it.id, name: it.name, start: Math.min(start, end), end: Math.max(start, end), status: it.status, milestone: it.isMilestone, assignee: it.assignee },
        weight: it.isMilestone ? 0 : wbsWeightOf(it, false),
      });
    }
    for (const k of kids) visit(k, phase);
  };
  const roots = [...input.wbs].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const r of roots) {
    if ((r.children ?? []).length > 0) {
      phases.push({ key: `phase-${r.id}`, name: r.name, refId: r.id, lanes: 0, tasks: [] });
      visit(r, phases.length - 1);
    } else {
      hasUngrouped = true; // 이 트랙은 맨 바깥에 — 단계를 다 모은 뒤 자리를 정한다
      visit(r, UNGROUPED);
    }
  }
  if (hasUngrouped) {
    phases.push({ key: 'phase-none', name: input.ungroupedName, refId: null, lanes: 0, tasks: [] });
    const idx = phases.length - 1;
    for (const r of raws) if (r.phase === UNGROUPED) r.phase = idx;
  }

  // 2) 시계 범위 = 프로젝트 기간, 작업이 밖으로 나가면 넓힌다.
  let start = dateDay(input.projectStart);
  let end = dateDay(input.projectEnd);
  for (const { task } of raws) {
    start = start == null ? task.start : Math.min(start, task.start);
    end = end == null ? task.end : Math.max(end, task.end);
  }
  if (start == null || end == null || end < start) return null;

  // 3) 레인 또는 묶음
  const rolledUp = raws.length > threshold;
  phases.forEach((ph, pi) => {
    const mine = raws.filter((r) => r.phase === pi);
    if (rolledUp) {
      if (mine.length === 0) return;
      // 완료 비중 = 진척률과 같은 정의(중단 제외, 공수 가중). 마일스톤만 있는 단계(릴리스 기록 등)는
      // 가중치가 0 이라 늘 0% 로 칠해졌다 — 그때는 개수로 센다.
      const counted = mine.filter((r) => r.task.status !== 'Suspended');
      let total = counted.reduce((s, r) => s + r.weight, 0);
      let done = counted.filter((r) => r.task.status === 'Done').reduce((s, r) => s + r.weight, 0);
      if (total === 0) {
        total = counted.length;
        done = counted.filter((r) => r.task.status === 'Done').length;
      }
      ph.rollup = { start: Math.min(...mine.map((r) => r.task.start)), end: Math.max(...mine.map((r) => r.task.end)), done, total };
      ph.lanes = 1;
      return;
    }
    const lanes = packLanes(mine.map((r) => r.task));
    ph.tasks = mine.map((r, i) => ({ ...r.task, lane: lanes[i] }));
    ph.lanes = mine.length ? Math.max(...lanes) + 1 : 0;
  });
  const shown = phases.filter((ph) => ph.lanes > 0);

  // 4) 표식 — 범위 밖은 버린다. 방향 전환 변경이력이 결정 기록으로 옮겨졌으면(fromChangeLogId) 결정 쪽만 남긴다.
  const inRange = (d: number | null): d is number => d != null && d >= start! && d <= end! + 0.999;
  const markers: Omit<ClockMarker, 'stack'>[] = [];
  for (const m of input.meetings) {
    const day = dateDay(m.date);
    if (!inRange(day)) continue;
    const wbsIds = uniq(parseActionItems(m.actionItems).map((a) => a.promotedWbsItemId).filter((x): x is number => x != null));
    markers.push({ kind: 'meeting', refId: m.id, day, title: m.topic, wbsIds });
  }
  const movedChanges = new Set<number>();
  for (const d of input.decisions) {
    if (d.status === 'Withdrawn') continue;
    if (d.fromChangeLogId != null) movedChanges.add(d.fromChangeLogId);
    const raw = dateDay(d.decidedDate) ?? dayOf(d.createdAt);
    const day = raw == null ? null : Math.floor(raw);
    if (!inRange(day)) continue;
    markers.push({ kind: 'decision', refId: d.id, day, title: d.title, wbsIds: uniq(d.wbsItems.map((w) => w.id)) });
  }
  for (const c of input.changes) {
    if (movedChanges.has(c.id)) continue;
    const day = dateDay(c.date);
    if (!inRange(day)) continue;
    const firstLine = c.content.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
    markers.push({ kind: 'change', refId: c.id, day, title: firstLine.replace(/^#+\s*/, ''), wbsIds: c.sourceWbsItemId != null ? [c.sourceWbsItemId] : [] });
  }
  // 줄별 쌓기: 회의록 줄 / 결정 줄. 간격 = 한 바퀴의 1.2% (표식 지름 정도).
  const minGap = (end - start + 1) * 0.012;
  const out: ClockMarker[] = [];
  for (const ring of [['meeting'], ['decision', 'change']] as ClockMarkerKind[][]) {
    const row = markers.filter((m) => ring.includes(m.kind));
    const st = stackMarkers(row.map((m) => m.day), minGap);
    row.forEach((m, i) => out.push({ ...m, stack: st[i] }));
  }
  out.sort((a, b) => a.day - b.day);

  return { start, end, phases: shown, undated, markers: out, rolledUp };
}
