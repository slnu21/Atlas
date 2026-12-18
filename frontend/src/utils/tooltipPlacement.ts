// '?' 도움말 말풍선(InfoTip) 위치 — 기본은 아이콘 아래·왼쪽 맞춤.
// 오른쪽이 모자라면 창 안으로 당기고, 아래가 모자라면 아이콘 위로 뒤집는다. 말풍선은 fixed 라 viewport 좌표.

export interface AnchorBox { top: number; bottom: number; left: number; right: number }
export interface TipSize { width: number; height: number }
export interface Viewport { width: number; height: number }

export const TIP_GAP = 4;
export const TIP_MARGIN = 8;

export function placeTooltip(anchor: AnchorBox, tip: TipSize, view: Viewport): { top: number; left: number } {
  const maxLeft = view.width - tip.width - TIP_MARGIN;
  const left = Math.max(TIP_MARGIN, Math.min(anchor.left, maxLeft));
  const below = anchor.bottom + TIP_GAP;
  const fitsBelow = below + tip.height + TIP_MARGIN <= view.height;
  const above = anchor.top - TIP_GAP - tip.height;
  const top = fitsBelow || above < TIP_MARGIN ? below : above;
  return { top, left };
}
