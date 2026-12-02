import { describe, expect, it } from 'vitest';
import { computeLayout, GAP, hash2, phaseAnchors, trailPoint } from './layout';
import { buildModel } from './model';
import { change, g, meetingInput, sampleInput, w } from './fixtures';

describe('phaseAnchors', () => {
  it('개수만큼, 1개면 가운데', () => {
    expect(phaseAnchors(0, 300)).toEqual([]);
    expect(phaseAnchors(1, 300)).toEqual([{ x: 0, y: 0 }]);
    expect(phaseAnchors(4, 300)).toHaveLength(4);
    expect(phaseAnchors(12, 300)).toHaveLength(12);
  });
  it('5개 이하는 좌→우로 흐른다', () => {
    const a = phaseAnchors(4, 300);
    for (let i = 1; i < a.length; i++) expect(a[i].x).toBeGreaterThan(a[i - 1].x);
  });
  it('격자는 서로 겹치지 않는다', () => {
    const a = phaseAnchors(9, 300), keys = new Set(a.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`));
    expect(keys.size).toBe(9);
  });
});

describe('computeLayout', () => {
  const m = buildModel(sampleInput());
  const L = computeLayout(m);

  it('같은 데이터면 같은 자리(결정적)', () => {
    const L2 = computeLayout(buildModel(sampleInput()));
    for (const [id, p] of L.pos) expect(L2.pos.get(id)).toEqual(p);
  });
  it('모든 지점이 유한한 좌표, 경계 안', () => {
    for (const p of L.pos.values()) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(L.bounds.x);
      expect(p.y).toBeLessThanOrEqual(L.bounds.y + L.bounds.h);
    }
    expect(L.pos.size).toBe(m.nodes.size);
  });
  it('작업은 남의 단계보다 제 단계 중심에 더 가깝다', () => {
    for (const n of m.nodes.values()) {
      if (n.type !== 'task' || !n.phase) continue;
      const p = L.pos.get(n.id)!, own = L.anchors.get(n.phase)!;
      const dOwn = Math.hypot(p.x - own.x, p.y - own.y);
      for (const [pid, a] of L.anchors) if (pid !== n.phase) expect(dOwn).toBeLessThan(Math.hypot(p.x - a.x, p.y - a.y) + 1);
    }
  });
  it('연결 없는 항목은 바깥으로 밀린다', () => {
    const r = (id: string) => Math.hypot(L.pos.get(id)!.x, L.pos.get(id)!.y);
    expect(r('dev-2')).toBeGreaterThan(r('dev-1'));
    expect(r('issue-2')).toBeGreaterThan(r('issue-1'));
  });
  it('hash2 는 0..1', () => {
    for (const s of ['a', 'wbs-1', '한글']) for (const v of hash2(s)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});

describe('간격과 회의 자리', () => {
  const m = buildModel(meetingInput());
  const L = computeLayout(m);
  const ell = (a: string, b: string) => { const p = L.pos.get(a)!, q = L.pos.get(b)!; return Math.hypot((p.x - q.x) / GAP.xStretch, p.y - q.y); };

  it('어떤 두 지점도 최소 간격보다 가깝지 않다(작업끼리는 더 넓게)', () => {
    const ids = [...m.nodes.keys()];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const both = m.nodes.get(ids[i])!.type === 'task' && m.nodes.get(ids[j])!.type === 'task';
      expect(ell(ids[i], ids[j])).toBeGreaterThan((both ? GAP.task : GAP.other) - 1.5);
    }
  });
  it('회의도 배치된다 — 날짜로 놓인 회의는 앞뒤 작업 근처', () => {
    expect(L.pos.size).toBe(m.nodes.size);
    const p = L.pos.get('meet-1')!, a = L.pos.get('wbs-11')!, b = L.pos.get('wbs-12')!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, span = Math.hypot(a.x - b.x, a.y - b.y);
    expect(Math.hypot(p.x - mid.x, p.y - mid.y)).toBeLessThan(span / 2 + 70);
  });
  it('trailPoint: 앞뒤가 있으면 둘 사이에서 길 옆으로 30 만큼', () => {
    const pos = new Map([['a', { x: 0, y: 0 }], ['b', { x: 100, y: 0 }]]);
    const p = trailPoint({ a: 'a', b: 'b', t: 0.5 }, pos, 'meet-9');
    expect(p.x).toBeCloseTo(50);
    expect(Math.abs(p.y)).toBeCloseTo(30);
  });
});

describe('규모', () => {
  it('같은 데이터면 다시 계산하지 않는다(캐시)', () => {
    const a = computeLayout(buildModel(sampleInput())), b = computeLayout(buildModel(sampleInput()));
    expect(b).toBe(a);
  });
  it('지점 400개도 겹침 없이(격자 이웃만 계산해도 최소 간격 유지)', () => {
    const tasks = Array.from({ length: 300 }, (_, i) => w(1000 + i, `t${i}`));
    const m = buildModel({ ...sampleInput(), wbs: [g(1, 'A', tasks.slice(0, 150)), g(2, 'B', tasks.slice(150))], changes: Array.from({ length: 100 }, (_, i) => change(i + 1, `c${i}`)) });
    const L = computeLayout(m), ps = [...m.nodes.values()];
    let bad = 0;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const p = L.pos.get(ps[i].id)!, q = L.pos.get(ps[j].id)!, both = ps[i].type === 'task' && ps[j].type === 'task';
      if (Math.hypot((p.x - q.x) / GAP.xStretch, p.y - q.y) < (both ? GAP.task : GAP.other) * 0.8) bad++;
    }
    expect(bad).toBe(0);
  });
});
