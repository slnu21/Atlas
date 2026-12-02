import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

export interface Box { x: number; y: number; w: number; h: number }
export interface ZoomView { k: number; cx: number; cy: number }

const K_MIN = 0.6, K_MAX = 8;
const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 프로젝트 맵 확대·축소·이동. 기준 상자(base, 배치 경계)에 대한 배율 k 와 중심(cx, cy).
 * - 휠(포인터 위치 고정)·드래그 이동·더블클릭(Shift=축소)·zoomBy·flyTo·fit.
 * - kSettled: 휠을 멈춘 뒤에만 바뀌는 배율 — 라벨 밀도(의미 확대)처럼 무거운 재계산은 이것에 묶는다.
 * - upp: 화면 1px 당 SVG 단위 — 글자·기호를 화면 크기 기준으로 그릴 때 쓴다.
 */
export function useMapZoom(svgRef: RefObject<SVGSVGElement | null>, base: Box) {
  const center = { k: 1, cx: base.x + base.w / 2, cy: base.y + base.h / 2 };
  const [view, setView] = useState<ZoomView>(center);
  const [kSettled, setKSettled] = useState(1);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const viewRef = useRef(view);
  const baseRef = useRef(base);
  useLayoutEffect(() => { viewRef.current = view; baseRef.current = base; });
  const dragged = useRef(false);
  const anim = useRef(0);

  // 배치가 바뀌면(다른 프로젝트) 전체 보기로
  const baseKey = `${base.x}|${base.y}|${base.w}|${base.h}`;
  useEffect(() => { setView({ k: 1, cx: base.x + base.w / 2, cy: base.y + base.h / 2 }); setKSettled(1); }, [baseKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 800, h: el.clientHeight || 600 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [svgRef]);

  useEffect(() => { const t = setTimeout(() => setKSettled(view.k), 140); return () => clearTimeout(t); }, [view.k]);

  const clampView = useCallback((v: ZoomView): ZoomView => {
    const b = baseRef.current, k = Math.min(K_MAX, Math.max(K_MIN, v.k));
    const mx = b.w * 0.6, my = b.h * 0.6, ox = b.x + b.w / 2, oy = b.y + b.h / 2;
    return { k, cx: Math.min(ox + mx, Math.max(ox - mx, v.cx)), cy: Math.min(oy + my, Math.max(oy - my, v.cy)) };
  }, []);

  const toSvg = useCallback((clientX: number, clientY: number) => {
    const el = svgRef.current, m = el?.getScreenCTM();
    if (!el || !m) return null;
    const p = el.createSVGPoint();
    p.x = clientX; p.y = clientY;
    const q = p.matrixTransform(m.inverse());
    return { x: q.x, y: q.y };
  }, [svgRef]);

  const zoomAt = useCallback((px: number, py: number, f: number) => {
    cancelAnimationFrame(anim.current);
    setView((v) => {
      const k2 = Math.min(K_MAX, Math.max(K_MIN, v.k * f)), r = v.k / k2;
      return clampView({ k: k2, cx: px + (v.cx - px) * r, cy: py + (v.cy - py) * r });
    });
  }, [clampView]);

  const zoomBy = useCallback((f: number) => { const v = viewRef.current; zoomAt(v.cx, v.cy, f); }, [zoomAt]);

  const flyTo = useCallback((x: number, y: number, k: number) => {
    cancelAnimationFrame(anim.current);
    const a = viewRef.current, b = clampView({ k, cx: x, cy: y });
    if (reduceMotion()) { setView(b); return; }
    const t0 = performance.now(), dur = 420;
    const step = (ts: number) => {
      const u = Math.min(1, (ts - t0) / dur), e = 1 - Math.pow(1 - u, 3);
      setView({ k: a.k * Math.pow(b.k / a.k, e), cx: a.cx + (b.cx - a.cx) * e, cy: a.cy + (b.cy - a.cy) * e });
      if (u < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }, [clampView]);

  const fit = useCallback(() => { const b = baseRef.current; flyTo(b.x + b.w / 2, b.y + b.h / 2, 1); }, [flyTo]);

  /** 화면 안쪽에 충분히 크게 보이면 그대로, 아니면 그 자리로 날아간다. */
  const reveal = useCallback((x: number, y: number) => {
    const v = viewRef.current, b = baseRef.current, w = b.w / v.k, h = b.h / v.k;
    const inView = Math.abs(x - v.cx) < w * 0.36 && Math.abs(y - v.cy) < h * 0.36;
    if (inView && v.k >= 1.6) return;
    flyTo(x, y, Math.max(v.k, 2));
  }, [flyTo]);

  // 휠은 passive:false 로 직접 붙여야 페이지 스크롤을 막을 수 있다
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = toSvg(e.clientX, e.clientY);
      if (p) zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));   // ctrlKey = 트랙패드 핀치
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [svgRef, toSvg, zoomAt]);

  // 드래그 이동 — 4px 넘게 움직이면 이동으로 보고, 그 직후의 click 은 무시(선택 안 됨)
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; u: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const m = svgRef.current?.getScreenCTM();
    if (!m) return;
    cancelAnimationFrame(anim.current);
    drag.current = { x: e.clientX, y: e.clientY, cx: viewRef.current.cx, cy: viewRef.current.cy, u: 1 / m.a };
    dragged.current = false;
  }, [svgRef]);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!dragged.current && Math.hypot(dx, dy) < 4) return;
      if (!dragged.current) { dragged.current = true; setPanning(true); }
      setView((v) => clampView({ k: v.k, cx: d.cx - dx * d.u, cy: d.cy - dy * d.u }));
    };
    const up = () => { drag.current = null; setPanning(false); setTimeout(() => { dragged.current = false; }, 0); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [clampView]);

  const onDoubleClick = useCallback((e: React.MouseEvent) => {
    const p = toSvg(e.clientX, e.clientY);
    if (p) zoomAt(p.x, p.y, e.shiftKey ? 0.5 : 2);
  }, [toSvg, zoomAt]);

  useEffect(() => () => cancelAnimationFrame(anim.current), []);

  const w = base.w / view.k, h = base.h / view.k;
  const box: Box = { x: view.cx - w / 2, y: view.cy - h / 2, w, h };
  const upp = Math.max(w / size.w, h / size.h);
  const uppSettled = Math.max(base.w / kSettled / size.w, base.h / kSettled / size.h);
  return {
    view, box, viewBox: `${box.x.toFixed(2)} ${box.y.toFixed(2)} ${box.w.toFixed(2)} ${box.h.toFixed(2)}`,
    k: view.k, kSettled, upp, uppSettled, panning,
    zoomBy, zoomAt, flyTo, fit, reveal, wasDrag: () => dragged.current,
    handlers: { onPointerDown, onDoubleClick },
  };
}
