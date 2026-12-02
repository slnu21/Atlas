import { describe, expect, it } from 'vitest';
import {
  cellKey, chaikin, computeLayout, computeLayoutFresh, growRegions, hash2, HDIR, hexCenter, hexRound, phaseAnchors, regionLoops, roundPolyPath,
} from './layout';
import { buildModel } from './model';
import { change, g, meetingInput, sampleInput, w } from './fixtures';

describe('육각 좌표', () => {
  it('칸 중심 ↔ 반올림이 서로 되돌린다', () => {
    for (const [q, r] of [[0, 0], [3, -2], [-4, 5], [7, 1]]) {
      const c = hexCenter(q, r);
      expect(hexRound(c.x, c.y)).toEqual([q, r]);
      expect(hexRound(c.x + 3, c.y - 2)).toEqual([q, r]);   // 칸 안쪽 아무 점이나
    }
  });
  it('이웃 여섯 칸은 중심 거리가 모두 같다', () => {
    const d = HDIR.map(([q, r]) => { const c = hexCenter(q, r); return Math.round(Math.hypot(c.x, c.y) * 1000); });
    expect(new Set(d).size).toBe(1);
  });
  it('hash2 는 0..1', () => {
    for (const s of ['a', 'wbs-1', '한글']) for (const v of hash2(s)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
  it('phaseAnchors 개수·겹침 없음', () => {
    expect(phaseAnchors(0, 300)).toEqual([]);
    expect(phaseAnchors(1, 300)).toEqual([{ x: 0, y: 0 }]);
    const a = phaseAnchors(9, 300);
    expect(new Set(a.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)).size).toBe(9);
  });
});

const connected = (cells: Map<string, string>, pid: string) => {
  const mine = [...cells].filter(([, o]) => o === pid).map(([k]) => k);
  const seen = new Set([mine[0]]), q = [mine[0]];
  while (q.length) {
    const [a, b] = q.pop()!.split(',').map(Number);
    for (const [dq, dr] of HDIR) { const k = cellKey(a + dq, b + dr); if (cells.get(k) === pid && !seen.has(k)) { seen.add(k); q.push(k); } }
  }
  return seen.size === mine.length;
};

describe('growRegions', () => {
  it('필요한 칸 수만큼, 구역마다 이어져 있다', () => {
    const need = [{ id: 'a', n: 30, anchor: { x: -120, y: 0 } }, { id: 'b', n: 12, anchor: { x: 0, y: 0 } }, { id: 'c', n: 25, anchor: { x: 120, y: 40 } }];
    const cells = growRegions(need);
    for (const p of need) {
      expect([...cells.values()].filter((o) => o === p.id)).toHaveLength(p.n);
      expect(connected(cells, p.id)).toBe(true);
    }
  });
  it('0개인 단계는 칸이 없다', () => {
    expect(growRegions([{ id: 'z', n: 0, anchor: { x: 0, y: 0 } }]).size).toBe(0);
  });
});

describe('regionLoops · 판 외곽', () => {
  it('칸 하나는 꼭짓점 6개 고리 하나', () => {
    const loops = regionLoops(new Map([['0,0', 'p']]), 'p');
    expect(loops).toHaveLength(1);
    expect(loops[0]).toHaveLength(6);
  });
  it('가운데가 빈 고리 모양 구역은 고리 둘(바깥·안)', () => {
    const cells = new Map(HDIR.map(([q, r]) => [cellKey(q, r), 'p']));
    expect(regionLoops(cells, 'p')).toHaveLength(2);
  });
  it('chaikin 은 점 수를 두 배씩, roundPolyPath 는 꼭짓점마다 곡선', () => {
    const tri = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    expect(chaikin(tri, 2)).toHaveLength(12);
    expect(roundPolyPath(tri, 0.2).match(/Q/g)).toHaveLength(3);
  });
});

describe('computeLayout — 타일 지도', () => {
  const m = buildModel(meetingInput());
  const L = computeLayoutFresh(m);
  const tasks = [...m.nodes.values()].filter((n) => n.type === 'task');

  it('작업마다 서로 다른 칸 하나', () => {
    const keys = tasks.map((t) => { const p = L.pos.get(t.id)!; return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; });
    expect(new Set(keys).size).toBe(tasks.length);
    expect(L.cells.size).toBe(tasks.length);
  });
  it('같은 데이터면 같은 자리(결정적) · 캐시는 같은 객체', () => {
    const L2 = computeLayoutFresh(buildModel(meetingInput()));
    for (const [id, p] of L.pos) expect(L2.pos.get(id)).toEqual(p);
    expect(computeLayout(buildModel(sampleInput()))).toBe(computeLayout(buildModel(sampleInput())));
  });
  it('작업은 제 단계 구역 칸에 놓인다', () => {
    for (const t of tasks) { const p = L.pos.get(t.id)!, [q, r] = hexRound(p.x, p.y); expect(L.cells.get(cellKey(q, r))).toBe(t.phase); }
  });
  it('곁가지는 연결된 작업 칸 자리, 연결이 없으면 자리 없음', () => {
    expect(L.pos.get('issue-1')).toEqual(L.pos.get('wbs-22'));
    expect(L.pos.get('dev-1')).toEqual(L.pos.get('wbs-21'));
    expect(L.pos.get('change-1')).toEqual(L.pos.get('wbs-22'));   // 이슈 1 을 거쳐
    expect(L.pos.has('issue-2')).toBe(false);
    expect(L.pos.has('change-2')).toBe(false);
  });
  it('길 위 회의는 그 무렵 작업 칸', () => {
    const tr = m.nodes.get('meet-1')!.trail!;
    expect(L.pos.get('meet-1')).toEqual(L.pos.get(tr.t < 0.5 ? tr.a! : tr.b!));
  });
  it('판 외곽이 단계마다 있고, 경계 안에 모든 자리가 든다', () => {
    for (const p of m.phases) if (tasks.some((t) => t.phase === p.id)) expect(L.loops.get(p.id)!.length).toBeGreaterThan(0);
    for (const p of L.pos.values()) {
      expect(p.x).toBeGreaterThan(L.bounds.x); expect(p.x).toBeLessThan(L.bounds.x + L.bounds.w);
      expect(p.y).toBeGreaterThan(L.bounds.y); expect(p.y).toBeLessThan(L.bounds.y + L.bounds.h);
    }
  });
});

describe('규모', () => {
  const tasks = Array.from({ length: 300 }, (_, i) => w(1000 + i, `t${i}`, { startDate: `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}` }));
  const m = buildModel({ ...sampleInput(), wbs: [g(1, 'A', tasks.slice(0, 120)), g(2, 'B', tasks.slice(120, 200)), g(3, 'C', tasks.slice(200))], changes: Array.from({ length: 100 }, (_, i) => change(i + 1, `c${i}`)) });
  const L = computeLayoutFresh(m);
  it('300 작업 — 칸 300, 구역 셋 모두 이어짐, 주석 레일 여백 있음', () => {
    expect(L.cells.size).toBe(300);
    for (const p of ['phase-1', 'phase-2', 'phase-3']) expect(connected(L.cells, p)).toBe(true);
    expect(L.rail).toBeGreaterThan(0);
  });
  it('구역 안에서는 일찍 시작한 작업이 가운데 쪽', () => {
    const a = L.anchors.get('phase-1')!, d = (id: string) => { const p = L.pos.get(id)!; return Math.hypot(p.x - a.x, p.y - a.y); };
    const sorted = [...m.nodes.values()].filter((n) => n.phase === 'phase-1').sort((x, y) => x.start! - y.start! || x.refId - y.refId);
    expect(d(sorted[0].id)).toBeLessThan(d(sorted.at(-1)!.id));
  });
});
