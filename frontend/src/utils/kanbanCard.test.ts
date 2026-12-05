import { describe, expect, it } from 'vitest';
import {
  avatarsOf, cardProgress, closedOf, dayNum, dueInfo, isBacklogCard, isLateStart, isoOfDay, issueStats, suggestRange, todayNum, wbsPaths,
} from './kanbanCard';
import type { KanbanItem, WbsItem } from '../types';

const today = dayNum('2026-12-05')!;
const card = (o: Partial<KanbanItem> = {}): KanbanItem => ({
  kind: 'wbs', id: 1, projectId: 1, projectName: '', title: 't', status: 'Planned', isMilestone: false,
  priority: null, assignee: null, dueDate: null, ...o,
});
const node = (id: number, name: string, children: WbsItem[] = []) =>
  ({ id, name, children } as unknown as WbsItem);

describe('날짜', () => {
  it('시각이 붙어도 날짜만 쓴다 · 왕복', () => {
    expect(dayNum('2026-12-05T23:00:00')).toBe(today);
    expect(isoOfDay(today)).toBe('2026-12-05');
    expect(dayNum('')).toBeNull();
    expect(todayNum(new Date(2026, 11, 5, 23, 59))).toBe(today);
  });
});

describe('마감 알약', () => {
  it('지남 · 임박 · 여유 · 미정 · 끝남', () => {
    expect(dueInfo(card({ dueDate: '2026-12-02' }), today)).toEqual({ tone: 'over', days: -3 });
    expect(dueInfo(card({ dueDate: '2026-12-05' }), today).tone).toBe('soon');
    expect(dueInfo(card({ dueDate: '2026-12-08' }), today).tone).toBe('soon');
    expect(dueInfo(card({ dueDate: '2026-12-09' }), today).tone).toBe('ok');
    expect(dueInfo(card(), today).tone).toBe('none');
    expect(dueInfo(card({ status: 'Done', dueDate: '2026-11-01' }), today).tone).toBe('done');
    expect(dueInfo(card({ status: 'Suspended' }), today).tone).toBe('susp');
    expect(dueInfo(card({ kind: 'issue', status: 'Closed' }), today).tone).toBe('done');
  });
  it('끝남 판정', () => {
    expect(closedOf(card({ status: 'InProgress' }))).toBeNull();
    expect(closedOf(card({ kind: 'issue', status: 'Resolved' }))).toBe('done');
  });
});

describe('시작 지연 · 진행', () => {
  it('예정인데 시작일이 오늘 이하면 시작 지연', () => {
    expect(isLateStart(card({ startDate: '2026-12-05' }), today)).toBe(true);
    expect(isLateStart(card({ startDate: '2026-12-06' }), today)).toBe(false);
    expect(isLateStart(card({ status: 'InProgress', startDate: '2026-12-01' }), today)).toBe(false);
  });
  it('세부 단계가 우선, 없으면 진행 중일 때만 기간 경과', () => {
    expect(cardProgress(card({ subtaskTotal: 4, subtaskDone: 1 }), today)).toEqual({ kind: 'sub', p: 0.25, done: 1, total: 4 });
    expect(cardProgress(card({ status: 'Planned', startDate: '2026-12-01', dueDate: '2026-12-09' }), today)).toBeNull();
    expect(cardProgress(card({ status: 'InProgress', startDate: '2026-12-01', dueDate: '2026-12-09' }), today))
      .toEqual({ kind: 'time', p: 0.5, late: false });
    expect(cardProgress(card({ status: 'InProgress', startDate: '2026-11-01', dueDate: '2026-12-01' }), today))
      .toMatchObject({ p: 1, late: true });
    expect(cardProgress(card({ status: 'Done', subtaskTotal: 2, subtaskDone: 2 }), today)).toBeNull();
  });
});

describe('백로그', () => {
  it('열린 작업 중 시작·종료가 하나라도 비면 백로그', () => {
    expect(isBacklogCard(card())).toBe(true);
    expect(isBacklogCard(card({ startDate: '2026-12-01' }))).toBe(true);
    expect(isBacklogCard(card({ startDate: '2026-12-01', dueDate: '2026-12-09' }))).toBe(false);
    expect(isBacklogCard(card({ status: 'Done' }))).toBe(false);
    expect(isBacklogCard(card({ kind: 'issue', status: 'Open' }))).toBe(false);
  });
  it('제안 기간 — 있는 날짜는 살리고 없으면 오늘부터 1주', () => {
    expect(suggestRange(card(), today)).toEqual({ start: '2026-12-05', end: '2026-12-11' });
    expect(suggestRange(card({ startDate: '2026-12-10' }), today)).toEqual({ start: '2026-12-10', end: '2026-12-16' });
    expect(suggestRange(card({ dueDate: '2026-12-20' }), today)).toEqual({ start: '2026-12-05', end: '2026-12-20' });
    expect(suggestRange(card({ dueDate: '2026-12-01' }), today)).toEqual({ start: '2026-12-01', end: '2026-12-01' });
  });
});

describe('상위 경로 · 이슈 · 담당자', () => {
  it('조상 2단계까지, 더 깊으면 …', () => {
    const tree = [node(1, '구현', [node(2, '화면', [node(3, '목록', [node(4, '정렬')])]), node(5, 'API')])];
    const p = wbsPaths(tree);
    expect(p.has(1)).toBe(false);
    expect(p.get(5)).toBe('구현');
    expect(p.get(3)).toBe('구현 › 화면');
    expect(p.get(4)).toBe('… › 화면 › 목록');
  });
  it('열린 이슈만 세고, 막음 링크면 막힘', () => {
    const s = issueStats(
      [
        { issueId: 1, wbsItemId: 10, type: 'Blocks' },
        { issueId: 2, wbsItemId: 10, type: 'RelatesTo' },
        { issueId: 3, wbsItemId: 10, type: 'Blocks' },   // 닫힘
        { issueId: 3, wbsItemId: 11, type: 'RelatesTo' },
      ],
      [{ id: 1, status: 'Open' }, { id: 2, status: 'InProgress' }, { id: 3, status: 'Closed' }],
    );
    expect(s.get(10)).toEqual({ count: 2, blocked: true });
    expect(s.has(11)).toBe(false);
  });
  it('담당자 토큰 → 첫 글자', () => {
    expect(avatarsOf('김민지, lee')).toEqual([{ name: '김민지', initial: '김' }, { name: 'lee', initial: 'L' }]);
    expect(avatarsOf('')).toEqual([]);
  });
});
