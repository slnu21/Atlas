import { describe, expect, it } from 'vitest';
import { businessDaysInclusive, wbsWeightOf } from './wbsWeight';
import { wbsProgressOf } from './wbsProgress';
import type { WbsItem } from '../types';

describe('businessDaysInclusive — 월~금, 양끝 포함', () => {
  it('하루짜리 평일 = 1, 주말 하루 = 0', () => {
    expect(businessDaysInclusive('2026-12-01', '2026-12-01')).toBe(1); // 화
    expect(businessDaysInclusive('2026-12-05', '2026-12-05')).toBe(0); // 토
  });
  it('월~금 = 5, 월~다음 월 = 6, 2주 = 10', () => {
    expect(businessDaysInclusive('2026-11-30', '2026-12-04')).toBe(5);
    expect(businessDaysInclusive('2026-11-30', '2026-12-07')).toBe(6);
    expect(businessDaysInclusive('2026-11-30', '2026-12-13')).toBe(10);
  });
  it('금~월 = 2 (주말 건너뜀), 역순 = 0', () => {
    expect(businessDaysInclusive('2026-12-04', '2026-12-07')).toBe(2);
    expect(businessDaysInclusive('2026-12-07', '2026-12-04')).toBe(0);
  });
  it('시간 성분이 붙은 ISO 문자열도 날짜로', () => {
    expect(businessDaysInclusive('2026-11-30T00:00:00', '2026-12-04T00:00:00')).toBe(5);
  });
});

describe('wbsWeightOf — 공수 → (상위 작업 1) → 영업일 → 1', () => {
  it('공수가 있으면 공수 ÷ 8', () => {
    expect(wbsWeightOf({ estimateHours: 16, startDate: '2026-11-30', endDate: '2026-12-31' })).toBe(2);
  });
  it('공수 없으면 영업일', () => {
    expect(wbsWeightOf({ startDate: '2026-11-30', endDate: '2026-12-04' })).toBe(5);
  });
  it('주말에만 걸친 작업도 최소 1', () => {
    expect(wbsWeightOf({ startDate: '2026-12-05', endDate: '2026-12-06' })).toBe(1);
  });
  it('날짜 없으면 1, 상위 작업(자식 있음)은 공수 없으면 1', () => {
    expect(wbsWeightOf({})).toBe(1);
    expect(wbsWeightOf({ startDate: '2026-11-30', endDate: '2026-12-31' }, true)).toBe(1);
    expect(wbsWeightOf({ estimateHours: 24 }, true)).toBe(3);
  });
});

describe('wbsProgressOf — 로컬 폴백도 가중', () => {
  const t = (id: number, status: WbsItem['status'], start?: string, end?: string, extra: Partial<WbsItem> = {}): WbsItem => ({
    id, projectId: 1, name: `t${id}`, assignee: '', status, kind: 'Task', isMilestone: false, importance: 2,
    notes: '', createdAt: '', updatedAt: '', sortOrder: id, startDate: start, endDate: end, ...extra,
  });
  it('「폴더 정리 1일 완료」 + 「개발 10일 진행」 → 건수 50% 가 아니라 1/11', () => {
    const parent = t(1, 'InProgress', undefined, undefined, {
      kind: 'Group',
      children: [t(2, 'Done', '2026-12-01', '2026-12-01'), t(3, 'InProgress', '2026-11-30', '2026-12-11')],
    });
    expect(wbsProgressOf(parent)).toBeCloseTo(1 / 11);
  });
  it('마일스톤·중단·그룹은 분모에서 제외', () => {
    const parent = t(1, 'InProgress', undefined, undefined, {
      kind: 'Group',
      children: [
        t(2, 'Done', '2026-12-01', '2026-12-02'),
        t(3, 'Suspended', '2026-11-30', '2026-12-11'),
        t(4, 'Planned', '2026-12-02', '2026-12-02', { isMilestone: true }),
      ],
    });
    expect(wbsProgressOf(parent)).toBe(1);
  });
  it('서버 rollupProgress 가 있으면 그것을 쓴다', () => {
    expect(wbsProgressOf(t(1, 'InProgress', undefined, undefined, { rollupProgress: 0.42, children: [t(2, 'Done')] }))).toBe(0.42);
  });
});
