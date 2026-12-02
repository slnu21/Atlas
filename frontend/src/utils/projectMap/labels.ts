// 라벨 겹침 피하기 — 우선순위가 높은 것부터 자리를 잡고, 오른쪽이 막히면 왼쪽, 그래도 막히면 생략.

/** 대략적인 글자 폭(CJK ≈ 1em, 그 밖 ≈ 0.56em). 실제 측정 없이 충분히 쓸 만하다. */
export function textWidth(t: string, fs: number): number {
  let w = 0;
  for (const ch of t) w += ch.charCodeAt(0) > 0x2e80 ? fs * 0.98 : fs * 0.56;
  return w;
}

export type Rect = [number, number, number, number];   // x0, y0, x1, y1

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
