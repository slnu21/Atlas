// 라벨 겹침 피하기 — 우선순위가 높은 것부터 자리를 잡고, 오른쪽이 막히면 왼쪽, 그래도 막히면 생략.

/** 대략적인 글자 폭(CJK ≈ 1em, 그 밖 ≈ 0.56em). 실제 측정 없이 충분히 쓸 만하다. */
export function textWidth(t: string, fs: number): number {
  let w = 0;
  for (const ch of t) w += ch.charCodeAt(0) > 0x2e80 ? fs * 0.98 : fs * 0.56;
  return w;
}

export type Rect = [number, number, number, number];   // x0, y0, x1, y1

// ── 렌즈 장면의 무리 이름표 자리 ──
// 이름표·배지는 배치 단위(world) 상자로 다룬다. 이름표는 화면 px 크기라 호출자가 upp(화면 1px 당 단위)로 환산해 넘긴다.

export interface Box { x0: number; y0: number; x1: number; y1: number }

export const boxAround = (cx: number, cy: number, w: number, h: number): Box => ({ x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 });

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** 배지 이름표 글자 — 28자 넘으면 줄인다(LensScene 의 Badge 와 같은 규칙). */
export const nodeLabelText = (name: string) => (name.length > 28 ? name.slice(0, 27) + '…' : name);

/** 배지 위 이름표 상자. 배지 중심 (x, y), 화면상 반지름 r·s, 이름표는 화면 px 크기(폭 = 글자 + 14, 높이 16). */
export function nodeLabelBox(x: number, y: number, r: number, s: number, name: string, upp: number): Box {
  const w = (textWidth(nodeLabelText(name), 10.5) + 14) * upp;
  return boxAround(x, y - (r * s + 4) - 9, w, 16 * upp);
}

export interface ChipRequest {
  id: string;
  w: number; h: number;     // 이름표 크기(배치 단위)
  gap: number;              // 무리 윤곽과 띄울 거리
  area: Box;                // 무리가 차지한 범위(배지 중심들)
}

/**
 * 무리 이름표 자리 — 위 › 아래 › 왼쪽 › 오른쪽 › 한 칸 더 위 › 한 칸 더 아래 순으로,
 * 장애물(배지·보이는 작업 이름표)과 먼저 놓은 무리 이름표에 안 겹치는 첫 자리. 다 막히면 겹침 넓이가 가장 작은 자리.
 * (전엔 무리 이름표끼리만 피하고, 막히면 무리 한가운데 = 남의 배지 위에 놓였다.)
 */
export function placeGroupChips(reqs: ChipRequest[], obstacles: Box[]): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  const taken: Box[] = [];
  for (const q of reqs) {
    const { area: a, w, h, gap } = q, cx = (a.x0 + a.x1) / 2, cy = (a.y0 + a.y1) / 2;
    const above = a.y0 - gap - h / 2, below = a.y1 + gap + h / 2;
    const cands: [number, number][] = [
      [cx, above], [cx, below],
      [a.x0 - gap - w / 2, cy], [a.x1 + gap + w / 2, cy],
      [cx, above - h * 1.2], [cx, below + h * 1.2],
    ];
    let best = cands[0], bestCost = Infinity;
    for (const [x, y] of cands) {
      const b = boxAround(x, y, w, h);
      let cost = 0;
      for (const o of taken) cost += overlapArea(b, o) * 4;   // 이름표끼리 겹침은 더 나쁘다
      for (const o of obstacles) cost += overlapArea(b, o);
      if (cost < bestCost) { best = [x, y]; bestCost = cost; }
      if (cost === 0) break;
    }
    out.set(q.id, { x: best[0], y: best[1] });
    taken.push(boxAround(best[0], best[1], w, h));
  }
  return out;
}

export class Labeler {
  private boxes: Rect[] = [];
  private pad: number;
  constructor(pad = 2) { this.pad = pad; }
  /** (x, 기준선 y) 에 폭 w·높이 h 글자를 놓을 수 있으면 자리를 잡고 true. force 면 겹쳐도 놓는다. */
  place(x: number, y: number, w: number, h: number, force = false): boolean {
    const p = this.pad, b: Rect = [x - p, y - h, x + w + p, y + p * 1.5];
    if (!force && this.boxes.some((o) => !(b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3]))) return false;
    this.boxes.push(b);
    return true;
  }
  /** 오른쪽 → 왼쪽 순으로 시도. 놓은 x 를 돌려주고, 못 놓으면 null. */
  placeBeside(rightX: number, leftX: number, y: number, w: number, h: number, force = false): number | null {
    if (this.place(rightX, y, w, h, force)) return rightX;
    if (this.place(leftX - w, y, w, h)) return leftX - w;
    return null;
  }
}
