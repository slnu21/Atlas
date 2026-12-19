import { describe, expect, it } from 'vitest';
import type { Decision } from '../types';
import { buildClockModel, clockAngle, elapsedRatio, packLanes, scheduleGapPoints, stackMarkers, type ClockInput } from './projectClock';
import { wbsTreeProgress } from './wbsProgress';
import { dateDay } from './projectMap/model';
import { change, g, w } from './projectMap/fixtures';

const D = (s: string) => dateDay(s)!;
const decision = (id: number, title: string, extra: Partial<Decision> = {}): Decision =>
  ({ id, projectId: 1, title, status: 'Accepted', decidedDate: '2026-10-20', createdAt: '2026-10-20T01:00:00', fromChangeLogId: null, wbsItems: [], issues: [], devInfoItems: [], ...extra }) as unknown as Decision;

function input(extra: Partial<ClockInput> = {}): ClockInput {
  return {
    wbs: [
      w(1, '기획', {}, [
        w(11, '요구사항', { startDate: '2026-10-05', endDate: '2026-10-14', status: 'Done', estimateHours: 24 }),
        w(12, '화면 흐름', { startDate: '2026-10-10', endDate: '2026-10-20', status: 'Done' }),
        w(13, '범위 확정', { startDate: '2026-10-21', endDate: '2026-10-21', status: 'Done', isMilestone: true }),
      ]),
      g(2, '개발', [
        w(21, '로그인', { startDate: '2026-10-22', endDate: '2026-11-05', status: 'InProgress' }, [
          w(211, '소셜 로그인', { startDate: '2026-10-22', endDate: '2026-10-30', status: 'InProgress' }),
        ]),
        w(22, '검색', { status: 'Planned' }), // 날짜 없음
      ]),
      w(3, '잡무', { startDate: '2026-11-01', endDate: '2026-11-02' }),
    ],
    meetings: [
      { id: 7, date: '2026-10-21', topic: '범위 확정 회의', actionItems: JSON.stringify([{ id: 'a', content: 'x', promotedWbsItemId: 211 }, { id: 'b', content: 'y', promotedWbsItemId: 211 }, { id: 'c', content: 'z' }]) },
      { id: 8, date: '2027-03-01', topic: '범위 밖', actionItems: '' },
    ],
    decisions: [
      decision(31, '소셜 로그인만', { wbsItems: [{ id: 211, title: '', status: null }] }),
      decision(32, '철회됨', { status: 'Withdrawn' }),
      decision(33, '변경이력에서 옮김', { fromChangeLogId: 41, decidedDate: '2026-10-25' }),
    ],
    changes: [
      change(41, '옮겨진 방향 전환', { date: '2026-10-25' }),
      change(42, '## API 를 REST 로\n본문', { date: '2026-10-28', sourceWbsItemId: 211 }),
    ],
    projectStart: '2026-10-05',
    projectEnd: '2026-11-30',
    ungroupedName: '그룹 없음',
    ...extra,
  };
}

describe('clockAngle', () => {
  it('시작일 0시 = 12시(0), 종료일이 끝나면 한 바퀴', () => {
    expect(clockAngle(10, 10, 19)).toBe(0);
    expect(clockAngle(20, 10, 19)).toBeCloseTo(Math.PI * 2);
    expect(clockAngle(15, 10, 19)).toBeCloseTo(Math.PI);
  });
});

describe('elapsedRatio · scheduleGapPoints', () => {
  it('시작 전 0, 종료일 끝 1, 중간은 비율', () => {
    expect(elapsedRatio(5, 10, 19)).toBe(0);
    expect(elapsedRatio(25, 10, 19)).toBe(1);
    expect(elapsedRatio(15, 10, 19)).toBeCloseTo(0.5);
  });
  it('진척 − 경과 퍼센트포인트, 음수면 뒤처짐', () => {
    expect(scheduleGapPoints(0.57, 0.65)).toBe(-8);
    expect(scheduleGapPoints(0.5, 0.4)).toBe(10);
  });
});

describe('packLanes', () => {
  it('겹치면 다음 레인, 끝난 다음 날부터는 같은 레인', () => {
    expect(packLanes([{ start: 0, end: 5 }, { start: 3, end: 8 }, { start: 6, end: 9 }])).toEqual([0, 1, 0]);
  });
  it('같은 날 끝나고 시작하면 겹친다(끝 날 포함)', () => {
    expect(packLanes([{ start: 0, end: 5 }, { start: 5, end: 6 }])).toEqual([0, 1]);
  });
  it('입력 순서가 섞여 있어도 시작일 순으로 배정해 입력 순서대로 돌려준다', () => {
    expect(packLanes([{ start: 6, end: 9 }, { start: 0, end: 5 }])).toEqual([0, 0]);
  });
});

describe('stackMarkers', () => {
  it('간격이 좁으면 바깥 층으로, 넓으면 기본 층', () => {
    expect(stackMarkers([0, 0.5, 10], 1)).toEqual([0, 1, 0]);
  });
  it('층이 다 차면 가장 오래 비어 있던 층에 겹친다', () => {
    expect(stackMarkers([0, 0.1, 0.2, 0.3], 1, 3)).toEqual([0, 1, 2, 0]);
  });
});

describe('buildClockModel', () => {
  const m = buildClockModel(input())!;

  it('단계 = 자식 있는 최상위(그룹 포함), 자식 없는 최상위는 맨 끝 "그룹 없음"', () => {
    expect(m.phases.map((p) => p.name)).toEqual(['기획', '개발', '그룹 없음']);
  });
  it('자식 있는 작업(상위 작업)은 그리지 않고 자식만 그린다', () => {
    const dev = m.phases[1].tasks.map((t) => t.id);
    expect(dev).toEqual([211]);
  });
  it('날짜 없는 작업은 빠지고 개수만 센다', () => {
    expect(m.undated).toBe(1);
  });
  it('겹치는 작업은 다른 레인, 레인 수는 최댓값 + 1', () => {
    const plan = m.phases[0];
    expect(plan.tasks.find((t) => t.id === 11)!.lane).toBe(0);
    expect(plan.tasks.find((t) => t.id === 12)!.lane).toBe(1);
    expect(plan.tasks.find((t) => t.id === 13)!.lane).toBe(0);
    expect(plan.lanes).toBe(2);
  });
  it('범위 = 프로젝트 기간', () => {
    expect(m.start).toBe(D('2026-10-05'));
    expect(m.end).toBe(D('2026-11-30'));
  });
  it('작업이 기간 밖으로 나가면 범위를 넓힌다', () => {
    const wide = buildClockModel(input({ projectEnd: '2026-10-31' }))!;
    expect(wide.end).toBe(D('2026-11-02')); // 그리는 작업 중 가장 늦은 끝(잡무). 상위 작업 '로그인'(11/5)은 그리지 않는다.
  });
  it('기간도 작업 날짜도 없으면 그릴 수 없다(null)', () => {
    expect(buildClockModel({ ...input(), wbs: [w(9, '날짜 없음')], projectStart: null, projectEnd: null })).toBeNull();
  });

  it('회의록 = 승격한 작업(중복 제거), 범위 밖 회의는 버린다', () => {
    const meet = m.markers.filter((x) => x.kind === 'meeting');
    expect(meet.map((x) => x.refId)).toEqual([7]);
    expect(meet[0].wbsIds).toEqual([211]);
  });
  it('결정 = 연결 작업, 철회는 뺀다', () => {
    const dec = m.markers.filter((x) => x.kind === 'decision');
    expect(dec.map((x) => x.refId).sort()).toEqual([31, 33]);
    expect(dec.find((x) => x.refId === 31)!.wbsIds).toEqual([211]);
  });
  it('결정 기록으로 옮긴 변경이력은 한 번만(결정 쪽), 제목은 첫 줄에서 머리표 제거', () => {
    const ch = m.markers.filter((x) => x.kind === 'change');
    expect(ch.map((x) => x.refId)).toEqual([42]);
    expect(ch[0].title).toBe('API 를 REST 로');
    expect(ch[0].wbsIds).toEqual([211]);
  });
  it('회의록 줄과 결정 줄은 따로 쌓는다 — 같은 날이어도 다른 줄이면 층 0', () => {
    const sameDay = buildClockModel(input({ decisions: [decision(31, 'x', { decidedDate: '2026-10-21' })] }))!;
    expect(sameDay.markers.filter((x) => x.day === D('2026-10-21')).map((x) => x.stack)).toEqual([0, 0]);
  });

  it('작업이 많으면 단계마다 호 하나로 묶고 완료 비중을 센다', () => {
    const r = buildClockModel(input({ rollupThreshold: 2 }))!;
    expect(r.rolledUp).toBe(true);
    const plan = r.phases[0];
    expect(plan.tasks).toEqual([]);
    expect(plan.rollup).toEqual({ start: D('2026-10-05'), end: D('2026-10-21'), done: plan.rollup!.total, total: plan.rollup!.total });
    expect(plan.rollup!.total).toBeGreaterThan(0);
  });
  it('묶음: 마일스톤만 있는 단계는 개수로 센다(다 끝났으면 100%)', () => {
    const r = buildClockModel(input({ rollupThreshold: 1, wbs: [
      w(5, '릴리즈 기록', {}, [
        w(51, 'v1', { startDate: '2026-10-05', endDate: '2026-10-05', status: 'Done', isMilestone: true }),
        w(52, 'v2', { startDate: '2026-10-20', endDate: '2026-10-20', status: 'Done', isMilestone: true }),
      ]),
    ] }))!;
    expect(r.rolledUp).toBe(true);
    expect(r.phases[0].rollup).toMatchObject({ done: 2, total: 2 });
  });
  it('묶음: 중단은 빼고 센다 — 완료 + 중단만 남으면 100%(진척률과 같게)', () => {
    const r = buildClockModel(input({ rollupThreshold: 1, wbs: [
      w(6, '기능', {}, [
        w(61, '끝남', { startDate: '2026-10-05', endDate: '2026-10-09', status: 'Done' }),
        w(62, '접음', { startDate: '2026-10-12', endDate: '2026-10-16', status: 'Suspended' }),
      ]),
    ] }))!;
    const ro = r.phases[0].rollup!;
    expect(ro.done).toBe(ro.total);
    expect(ro.total).toBeGreaterThan(0);
  });
  it('묶음: 전부 중단이면 0/0 — 완료로 칠하지 않는다', () => {
    const r = buildClockModel(input({ rollupThreshold: 1, wbs: [
      w(7, '보류', {}, [w(71, 'x', { startDate: '2026-10-05', endDate: '2026-10-09', status: 'Suspended' }),
        w(72, 'y', { startDate: '2026-10-12', endDate: '2026-10-16', status: 'Suspended' })]),
    ] }))!;
    expect(r.phases[0].rollup).toMatchObject({ done: 0, total: 0 });
  });
});

describe('wbsTreeProgress', () => {
  it('그룹·마일스톤·중단 제외, 공수 가중 완료율', () => {
    const roots = [
      w(1, 'A', { status: 'Done', estimateHours: 8 }),
      w(2, 'B', { status: 'InProgress', estimateHours: 24 }),
      w(3, 'M', { status: 'Planned', isMilestone: true }),
      w(4, 'S', { status: 'Suspended', estimateHours: 80 }),
      g(5, 'G', [w(51, 'C', { status: 'Done', estimateHours: 8 })]),
    ];
    expect(wbsTreeProgress(roots)).toBeCloseTo(2 / 5);
  });
  it('작업이 없으면 null', () => {
    expect(wbsTreeProgress([])).toBeNull();
  });
});
