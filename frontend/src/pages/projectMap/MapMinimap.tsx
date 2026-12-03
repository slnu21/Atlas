import { memo, useRef } from 'react';
import type { Box as LBox, Pt } from '../../utils/projectMap/layout';

type Placed = { bounds: LBox; pos: Map<string, Pt> };
import type { MapModel } from '../../utils/projectMap/model';
import type { MapPalette } from '../../utils/projectMap/palette';
import type { Box } from './useMapZoom';

interface Props {
  model: MapModel;
  layout: Placed;
  pal: MapPalette;
  view: Box;
  sel: string | null;
  label: string;
  offsetRight?: number;   // 오른쪽 서랍이 가린 폭(px)
  onJump: (x: number, y: number) => void;
}

/** 확대했을 때만 보이는 미니맵 — 전체 지점과 지금 보는 영역. 누르면 그곳으로. */
function MapMinimapImpl({ model, layout, pal: C, view, sel, label, offsetRight = 0, onJump }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const B = layout.bounds, s = Math.max(B.w, B.h) / 120;
  const jump = (e: React.MouseEvent) => {
    const el = ref.current, m = el?.getScreenCTM();
    if (!el || !m) return;
    const p = el.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(m.inverse());
    onJump(q.x, q.y);
  };
  return (
    <svg ref={ref} viewBox={`${B.x} ${B.y} ${B.w} ${B.h}`} onClick={jump} role="img" aria-label={label}
      style={{ right: 56 + offsetRight }} className="absolute bottom-3 w-[120px] h-[120px] rounded-lg border border-default bg-surface shadow-lg cursor-pointer z-10">
      <rect x={B.x} y={B.y} width={B.w} height={B.h} fill={C.sea} />
      <Dots model={model} layout={layout} pal={C} s={s} />
      {sel && layout.pos.get(sel) && <circle cx={layout.pos.get(sel)!.x} cy={layout.pos.get(sel)!.y} r={4 * s} fill="none" stroke={C.accent} strokeWidth={1.2 * s} />}
      <rect x={view.x} y={view.y} width={view.w} height={view.h} fill={C.accent} fillOpacity={0.1} stroke={C.accent} strokeWidth={1.6 * s} rx={2 * s} />
    </svg>
  );
}

/** 지점 점들 — 보는 영역이 움직일 때마다 수백 개를 다시 만들지 않게 따로 메모. */
const Dots = memo(function Dots({ model, layout, pal: C, s }: { model: MapModel; layout: Placed; pal: MapPalette; s: number }) {
  return <>{[...model.nodes.values()].filter((n) => n.type === 'task' && layout.pos.has(n.id)).map((n) => {
    const p = layout.pos.get(n.id)!;
    const fill = n.type !== 'task' ? C.done : n.status === 'Done' ? C.ok : n.status === 'InProgress' || n.status === 'Waiting' ? C.accent : C.inkSoft;
    return <circle key={n.id} cx={p.x} cy={p.y} r={(n.type === 'task' ? 2.2 : 1.5) * s} fill={fill} opacity={0.85} />;
  })}</>;
});

export const MapMinimap = memo(MapMinimapImpl);
