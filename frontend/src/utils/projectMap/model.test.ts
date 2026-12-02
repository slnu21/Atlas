import { describe, expect, it } from 'vitest';
import { attentionItems, blockedTasks, buildModel, dayOf, doneAt, formatDay, heat, journey, lastActivity, phaseState, searchNodes } from './model';
import { sampleInput, w } from './fixtures';

const D = (s: string) => dayOf(s)!;

describe('dayOf', () => {
  it('날짜만 있으면 그날 0시 정수', () => {
    expect(Number.isInteger(D('2026-12-01'))).toBe(true);
    expect(formatDay(D('2026-12-01'))).toBe('12/1');
  });
  it('시각이 있으면 같은 날 안의 소수', () => {
    const d = dayOf('2026-12-01T12:00:00')!;   // 오프셋 없는 서버 값은 UTC 로 본다
    expect(d).toBeGreaterThan(D('2026-11-30'));
    expect(d).toBeLessThan(D('2026-12-03'));
  });
  it('빈 값·잘못된 값은 null', () => {
    expect(dayOf(null)).toBeNull();
    expect(dayOf('nope-xx-yy')).toBeNull();
  });
});

describe('buildModel', () => {
  const m = buildModel(sampleInput());

  it('자식 있는 최상위 = 단계, 자식 없는 최상위는 "그룹 없음" 단계로', () => {
    expect(m.phases.map((p) => p.name)).toEqual(['기획', '구현', '그룹 없음']);
    expect(m.nodes.get('wbs-3')!.phase).toBe('phase-none');
  });
  it('그룹은 지점이 아니고, 깊은 작업도 최상위 단계에 속한다', () => {
    expect(m.nodes.has('wbs-1')).toBe(false);
    expect(m.nodes.has('wbs-23')).toBe(false);
    expect(m.nodes.get('wbs-231')!.phase).toBe('phase-2');
  });
  it('상위 작업 → 하위 작업은 child 간선', () => {
    expect(m.edges.some((e) => e.kind === 'child' && e.s === 'wbs-22' && e.t === 'wbs-221')).toBe(true);
  });
  it('없는 작업을 가리키는 선후행은 버린다', () => {
    expect(m.edges.filter((e) => e.kind === 'dep')).toHaveLength(3);
  });
  it('이슈 링크 Blocks → blocks, 나머지 → relates', () => {
    expect(m.edges.find((e) => e.s === 'issue-1')!.kind).toBe('blocks');
    expect(m.edges.find((e) => e.s === 'issue-3')!.kind).toBe('relates');
  });
  it('작업 아닌 항목은 연결된 작업의 단계, 연결이 없으면 null', () => {
    expect(m.nodes.get('dev-1')!.phase).toBe('phase-2');
    expect(m.nodes.get('dev-2')!.phase).toBeNull();
    expect(m.nodes.get('change-1')!.phase).toBe('phase-2');   // 출처 이슈 경유
    expect(m.nodes.get('change-2')!.phase).toBeNull();
  });
  it('변경이력 이름은 본문 첫 줄(마크다운 머리 기호 제거)', () => {
    expect(m.nodes.get('change-1')!.name).toBe('범위 축소');
  });
  it('완료일은 실적 완료일 우선', () => {
    expect(m.nodes.get('wbs-12')!.doneDay).toBe(D('2026-09-21'));
  });
  it('모르는 엔티티 활동은 무시하고, 실적일을 보정 점으로 넣는다', () => {
    expect([...m.pulse.keys()].some((k) => k.startsWith('meeting'))).toBe(false);
    expect(lastActivity(m, 'wbs-11', D('2026-12-01'))).toBe(D('2026-09-09') + 0.5);
  });
});

describe('시간 질의', () => {
  const m = buildModel(sampleInput());
  const today = D('2026-12-01');

  it('lastActivity 는 c 이전만 본다', () => {
    expect(lastActivity(m, 'wbs-21', D('2026-11-01'))).toBe(-Infinity);
    expect(lastActivity(m, 'wbs-21', today)).toBeGreaterThan(D('2026-11-25'));
  });
  it('heat 는 최근일수록 크다', () => {
    expect(heat(m, 'wbs-21', today)).toBeGreaterThan(heat(m, 'wbs-11', today));
    expect(heat(m, 'wbs-221', today)).toBe(0);
  });
  it('doneAt 은 시점 기준', () => {
    const n = m.nodes.get('wbs-12')!;
    expect(doneAt(n, D('2026-09-20'))).toBe(false);
    expect(doneAt(n, D('2026-09-21'))).toBe(true);
  });
  it('phaseState: 전부 완료 / 진행 / 가중 진척', () => {
    expect(phaseState(m, 'phase-1', today).state).toBe('done');
    const s = phaseState(m, 'phase-2', today);
    expect(s.state).toBe('active');
    expect(s.nDone).toBe(0);
    expect(phaseState(m, 'phase-1', D('2026-08-01')).state).toBe('plain');
  });
  it('blockedTasks 는 열린 막음 이슈만', () => {
    expect([...blockedTasks(m)]).toEqual(['wbs-22']);
  });
  it('주의 큐: 지연 › 막힘 › 오래 조용 › 외톨이 이슈', () => {
    const a = attentionItems(m, today);
    expect(a.map((x) => [x.id, x.reason])).toEqual([
      ['wbs-21', 'overdue'], ['wbs-22', 'blocked'], ['wbs-231', 'cold'], ['issue-2', 'orphan'],
    ]);
    expect(a[0].days).toBe(today - D('2026-11-20'));
  });
  it('journey: 완료 순서 + 가장 최근에 손댄 열린 작업', () => {
    const j = journey(m, today);
    expect(j.done.map((n) => n.id)).toEqual(['wbs-11', 'wbs-12']);
    expect(j.current!.id).toBe('wbs-21');
    expect(journey(m, D('2026-08-01')).current).toBeNull();
  });
  it('searchNodes 는 대소문자 무시 부분 일치', () => {
    expect(searchNodes(m, 'api')).toEqual(expect.arrayContaining(['wbs-21', 'dev-1']));
    expect(searchNodes(m, '  ')).toEqual([]);
  });
  it('완료인데 실적일이 없으면 계획 종료일로', () => {
    const m2 = buildModel({ ...sampleInput(), wbs: [w(5, 'x', { status: 'Done', endDate: '2026-10-03' })] });
    expect(m2.nodes.get('wbs-5')!.doneDay).toBe(D('2026-10-03'));
  });
});

describe('dateDay', () => {
  it('시각이 붙은 계획일도 그날 0시 정수 — D-10.375 같은 소수가 나오지 않게', async () => {
    const { dateDay } = await import('./model');
    expect(dateDay('2026-12-12T00:00:00')).toBe(D('2026-12-12'));
    expect(Number.isInteger(dateDay('2026-12-12T15:30:00'))).toBe(true);
    expect(dateDay(undefined)).toBeNull();
  });
  it('모델의 계획·실적일은 정수', () => {
    const m = buildModel({ ...sampleInput(), wbs: [w(7, 'x', { startDate: '2026-12-01T00:00:00', endDate: '2026-12-12T00:00:00', completedDate: '2026-12-11T09:00:00', status: 'Done' })] });
    const n = m.nodes.get('wbs-7')!;
    expect([n.start, n.end, n.doneDay].every((v) => Number.isInteger(v))).toBe(true);
  });
});
