import { describe, expect, it } from 'vitest';
import { filterDecisions, isReviewDue, sortDecisions, splitLive } from './decisions';
import type { Decision } from '../types';

const d = (o: Partial<Decision>): Decision => ({
  id: 1, projectId: 1, title: 't', type: 'Other', status: 'Accepted', decidedDate: '2026-11-01', content: '', background: '',
  alternatives: '', evidenceLinks: '', sourceMeetingId: null, sourceMeetingTopic: null, sourceMeetingDate: null, sourceText: '',
  deciderResourceId: null, deciderName: '', consulted: '', impact: 'Medium', reviewCondition: '', reviewDate: null,
  withdrawnReason: '', supersedesId: null, supersededById: null, wbsVersionId: null, wbsItems: [], issues: [], devInfoItems: [],
  createdBy: '', updatedBy: '', createdAt: '', updatedAt: '', ...o,
});
const today = '2026-12-05';
const base = { status: 'live' as const, type: null, reviewDue: false, keyword: '' };

describe('결정 기록 목록', () => {
  it('제안 먼저, 결정일 최신순, 같은 날은 id 큰 것 먼저', () => {
    const list = [
      d({ id: 1, decidedDate: '2026-10-01T00:00:00' }),
      d({ id: 2, decidedDate: '2026-12-01' }),
      d({ id: 3, status: 'Proposed', decidedDate: null }),
      d({ id: 4, decidedDate: '2026-12-01' }),
    ];
    expect(sortDecisions(list).map((x) => x.id)).toEqual([3, 4, 2, 1]);
  });

  it('기본은 유효한 것만, 유형·검색·제안만·전체', () => {
    const list = [
      d({ id: 1, type: 'Schedule', title: '오픈일' }),
      d({ id: 2, status: 'Withdrawn' }),
      d({ id: 3, status: 'Superseded', type: 'Schedule' }),
      d({ id: 4, status: 'Proposed', decidedDate: null, content: '검색 엔진 도입' }),
    ];
    expect(filterDecisions(list, base, today).map((x) => x.id)).toEqual([4, 1]);
    expect(filterDecisions(list, { ...base, status: 'all' }, today)).toHaveLength(4);
    expect(filterDecisions(list, { ...base, status: 'Proposed' }, today).map((x) => x.id)).toEqual([4]);
    expect(filterDecisions(list, { ...base, status: 'all', type: 'Schedule' }, today).map((x) => x.id)).toEqual([3, 1]);
    expect(filterDecisions(list, { ...base, keyword: '엔진' }, today).map((x) => x.id)).toEqual([4]);
  });

  it('검토일 지남 — 유효한 결정 중 오늘 이하', () => {
    expect(isReviewDue(d({ reviewDate: '2026-12-05T00:00:00' }), today)).toBe(true);
    expect(isReviewDue(d({ reviewDate: '2026-12-06' }), today)).toBe(false);
    expect(isReviewDue(d({ status: 'Withdrawn', reviewDate: '2026-12-01' }), today)).toBe(false);
    expect(isReviewDue(d({}), today)).toBe(false);
    const list = [d({ id: 1, reviewDate: '2026-12-01' }), d({ id: 2 })];
    expect(filterDecisions(list, { ...base, reviewDue: true }, today).map((x) => x.id)).toEqual([1]);
  });

  it('관련 결정 — 유효한 것과 지난 것을 나눈다', () => {
    const s = splitLive([d({ id: 1, status: 'Superseded' }), d({ id: 2 }), d({ id: 3, status: 'Proposed', decidedDate: null })]);
    expect(s.live.map((x) => x.id)).toEqual([3, 2]);
    expect(s.past.map((x) => x.id)).toEqual([1]);
  });
});
