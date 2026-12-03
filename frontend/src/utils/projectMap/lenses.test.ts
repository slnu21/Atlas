import { describe, expect, it } from 'vitest';
import {
  badgeR, badgeState, convexHull, foldedChanges, hops, hostOf, hubOf, LENS_IDS, lensLayout, peopleOf, progressOf, relations, shortestPath, statusGroup,
  type LensText,
} from './lenses';
import { blockedTasks, buildModel, dateDay } from './model';
import { change, g, meetingInput, sampleInput, w } from './fixtures';

const text: LensText = {
  ring: { direct: 'D', two: 'T', rest: 'R' }, loose: 'L', noOwner: 'NO', noPerson: 'NP', others: 'O', undated: 'U', today: 'TD',
  status: { attn: 'a', active: 'b', plan: 'c', end: 'd', none: 'e' },
  type: { task: 't', issue: 'i', doc: 'd', change: 'c', meeting: 'm' },
  month: (d) => String(d),
};
const today = dateDay('2026-12-03')!;
const m = buildModel(meetingInput());
const rel = relations(m);
const blocked = blockedTasks(m);
const opts = (center: string | null = null) => ({ center, today, blocked, rel, text });

describe('상태 · 크기', () => {
  it('작업 배지 상태', () => {
    const s = (id: string) => badgeState(m.nodes.get(id)!, today, blocked);
    expect(s('wbs-11')).toBe('done');
    expect(s('wbs-21')).toBe('over');          // 11/20 마감, 진행 중
    expect(s('wbs-22')).toBe('blocked');       // 열린 '막음' 이슈 #1
    expect(s('wbs-231')).toBe('wait');
    expect(s('wbs-3')).toBe('susp');
    expect(s('issue-1')).toBe('open');
    expect(s('issue-3')).toBe('closed');
    expect(s('meet-3')).toBe('soon');          // 12/10 회의
  });
  it('상태 무리', () => {
    expect(statusGroup('over')).toBe('attn');
    expect(statusGroup('open')).toBe('attn');
    expect(statusGroup('wait')).toBe('active');
    expect(statusGroup('soon')).toBe('plan');
    expect(statusGroup('susp')).toBe('end');
    expect(statusGroup('none')).toBe('none');
  });
  it('진행 정도는 0..1, 완료 1 · 시작 전 0', () => {
    const n = m.nodes.get('wbs-231')!;   // 11/10 ~ 12/30
    const p = progressOf(n, 'wait', today);
    expect(p).toBeGreaterThan(0.3); expect(p).toBeLessThan(0.5);
    expect(progressOf(m.nodes.get('wbs-11')!, 'done', today)).toBe(1);
    expect(progressOf(m.nodes.get('wbs-221')!, 'plan', today)).toBe(0);
  });
  it('배지 크기는 연결 수에 따라 커지되 상한이 있다', () => {
    expect(badgeR(0)).toBeLessThan(badgeR(3));
    expect(badgeR(50)).toBe(badgeR(100));
  });
});

describe('관계', () => {
  it('연결 없는 회의는 그 무렵 작업과 near 로 이어진다', () => {
    const near = [...rel.get('meet-1')!.entries()];
    expect(near).toHaveLength(1);
    expect(near[0][1]).toBe('near');
    expect(rel.get(near[0][0])!.get('meet-1')).toBe('near');
  });
  it('최단 경로 · 거리', () => {
    expect(shortestPath(rel, 'change-1', 'wbs-22')).toEqual(['change-1', 'issue-1', 'wbs-22']);
    expect(shortestPath(rel, 'change-2', 'wbs-22')).toEqual([]);     // 독립 변경
    expect(hops(rel, 'change-1').get('wbs-22')).toBe(2);
  });
  it('허브는 연결이 가장 많은 기록', () => {
    const h = hubOf(m, rel)!;
    const max = Math.max(...[...rel.values()].map((x) => x.size));
    expect(rel.get(h)!.size).toBe(max);
  });
  it('곁가지가 기대는 작업', () => {
    expect(hostOf(m, m.nodes.get('issue-1')!)).toBe('wbs-22');
    expect(hostOf(m, m.nodes.get('change-1')!)).toBe('wbs-22');    // 이슈 1 경유
    expect(hostOf(m, m.nodes.get('change-2')!)).toBeNull();
  });
  it('회의 참석자는 사람 목록', () => {
    expect(peopleOf(m.nodes.get('meet-1')!)).toEqual(['김', '이']);
  });
});

describe('렌즈 배치', () => {
  it('렌즈마다 모든 기록이 (보이든 아니든) 자리를 가지고, 좌표는 유한하다', () => {
    for (const l of LENS_IDS) {
      const L = lensLayout(m, l, opts('wbs-21'));
      for (const n of m.nodes.values()) {
        const p = L.pos.get(n.id);
        expect(p, `${l} ${n.id}`).toBeDefined();
        expect(Number.isFinite(p!.x) && Number.isFinite(p!.y)).toBe(true);
      }
      expect(L.bounds.w).toBeGreaterThan(0);
    }
  });
  it('연결: 가운데 = 고른 기록, 직접 연결은 안쪽 궤도, 무관한 것은 흐린 가장자리', () => {
    const L = lensLayout(m, 'link', opts('wbs-21'));
    expect(L.center).toBe('wbs-21');
    expect(L.pos.get('wbs-21')).toMatchObject({ x: 0, y: 0 });
    const r = (id: string) => { const p = L.pos.get(id)!; return Math.hypot(p.x / 1.25, p.y); };
    expect(r('dev-1')).toBeLessThan(r('change-1'));      // dev-1 직접, change-1 은 멀다
    expect(L.pos.get('change-2')!.far).toBe(true);
  });
  it('연결: 고른 게 없으면 허브가 가운데', () => {
    expect(lensLayout(m, 'link', opts(null)).center).toBe(hubOf(m, rel));
  });
  it('구조: 작업은 단계 판, 곁가지는 붙은 작업 곁, 연결 없는 기록은 따로 무리', () => {
    const L = lensLayout(m, 'struct', opts());
    const h = L.pos.get('wbs-22')!, i1 = L.pos.get('issue-1')!;
    expect(i1.sat).toBe(true);
    expect(Math.hypot(i1.x - h.x, i1.y - h.y)).toBeLessThan(20);
    expect(L.groups.find((g) => g.id === 'loose')!.ids).toContain('change-2');
    expect(L.groups.find((g) => g.id === 'phase-2')!.loops!.length).toBeGreaterThan(0);
  });
  it('구조: 한 작업에 곁가지가 넷 이상이면 셋만 보이고 +N', () => {
    const input = { ...sampleInput(), changes: [1, 2, 3, 4, 5].map((i) => change(i, `c${i}`, { sourceWbsItemId: 11 })) };
    const L = lensLayout(buildModel(input), 'struct', { ...opts(), rel: relations(buildModel(input)) });
    const more = L.guides.find((x) => x.t === 'more');
    expect(more).toMatchObject({ host: 'wbs-11', n: 2 });
    expect([1, 2, 3, 4, 5].filter((i) => (L.pos.get(`change-${i}`)!.o ?? 1) > 0)).toHaveLength(3);
  });
  it('시간: 날짜가 늦을수록 오른쪽, 작업은 기간 막대 반폭이 있다', () => {
    const L = lensLayout(m, 'time', opts());
    expect(L.pos.get('wbs-11')!.x).toBeLessThan(L.pos.get('wbs-21')!.x);
    expect(L.pos.get('wbs-21')!.hw).toBeGreaterThan(0);
    expect(L.groups.find((g) => g.id === 'undated')!.ids).toContain('wbs-3');
    expect(L.guides.some((x) => x.t === 'today')).toBe(true);
  });
  it('사람: 담당별 무리, 회의는 참석자 무리 사이', () => {
    const input = {
      ...meetingInput(),
      wbs: [g(1, 'A', [w(11, 'x', { assignee: '김' }), w(12, 'y', { assignee: '이' }), w(13, 'z', { assignee: '김' })])],
      deps: [], issueLinks: [], docLinks: [],
    };
    const mm = buildModel(input), L = lensLayout(mm, 'people', { ...opts(), rel: relations(mm), blocked: new Set<string>() });
    const kim = L.groups.find((x) => x.id === 'p:김')!, lee = L.groups.find((x) => x.id === 'p:이')!;
    expect(kim.ids).toEqual(expect.arrayContaining(['wbs-11', 'wbs-13']));
    expect(lee.ids).toEqual(['wbs-12']);
    const c = (ids: string[]) => { const ps = ids.map((id) => L.pos.get(id)!); return { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length }; };
    const a = c(kim.ids), b = c(lee.ids), mt = L.pos.get('meet-1')!;
    // 회의는 두 무리를 잇는 선분 근처(양 끝보다 가운데에 가깝다)
    expect(Math.hypot(mt.x - (a.x + b.x) / 2, mt.y - (a.y + b.y) / 2)).toBeLessThan(Math.hypot(a.x - b.x, a.y - b.y) / 2);
    expect(L.guides.filter((x) => x.t === 'tether').length).toBeGreaterThanOrEqual(2);
  });
  it('상태: 주의 무리가 가장 왼쪽', () => {
    const L = lensLayout(m, 'status', opts());
    expect(L.groups[0].id).toBe('attn');
    const xs = L.groups.map((g) => Math.min(...g.ids.map((id) => L.pos.get(id)!.x)));
    expect([...xs].sort((x, y) => x - y)).toEqual(xs);
  });
});

describe('연결 없는 변경이력 접기', () => {
  it('연결이 하나도 없는 변경이력만 접힌다', () => {
    expect(foldedChanges(m, rel)).toEqual(['change-2']);
  });
  it('접으면 시간 렌즈 밖에서는 자리가 없고, 시간 렌즈엔 남는다 · 고른 기록은 접지 않는다', () => {
    const fold = foldedChanges(m, rel);
    expect(lensLayout(m, 'struct', { ...opts(), fold }).pos.has('change-2')).toBe(false);
    expect(lensLayout(m, 'status', { ...opts(), fold }).pos.has('change-2')).toBe(false);
    expect(lensLayout(m, 'time', { ...opts(), fold }).pos.has('change-2')).toBe(true);
    expect(lensLayout(m, 'link', { ...opts('change-2'), fold }).center).toBe('change-2');
  });
});

it('convexHull — 사각형 안쪽 점은 빠진다', () => {
  const h = convexHull([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 5, y: 5 }]);
  expect(h).toHaveLength(4);
});
