import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

export interface Box { x: number; y: number; w: number; h: number }
export interface ZoomView { k: number; cx: number; cy: number }

const K_MIN = 0.6, K_MAX = 8, SETTLE_MS = 140;
const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 화면 1px 당 SVG 단위(preserveAspectRatio meet). */
const uppOf = (b: Box, v: ZoomView, s: { w: number; h: number }) => Math.max(b.w / v.k / s.w, b.h / v.k / s.h);

const boxOf = (base: Box, v: ZoomView): Box => { const w = base.w / v.k, h = base.h / v.k; return { x: v.cx - w / 2, y: v.cy - h / 2, w, h }; };

/**
 * 프로젝트 맵 확대·축소·이동. 기준 상자(base, 배치 경계)에 대한 배율 k 와 중심(cx, cy).
 * - 휠(포인터 위치 고정)·드래그 이동·더블클릭(Shift=축소)·zoomBy·flyTo·fit.
 * - 성능(2026-12-02, 실데이터 433 지점): 확대 중 매 프레임 viewBox 를 바꾸면 브라우저가 땅 필터(흐림)까지 통째로 다시 그려
 *   프레임이 100~300ms 씩 멈췄다. → 확대·날아가기 중에는 **이미 그린 그림을 CSS transform 으로만** 늘리고(합성 단계, GPU),
 *   멈춘 뒤(SETTLE_MS) viewBox 를 확정해 한 번만 다시 그린다. 드래그 이동은 다시 그려도 가벼워(필터 크기 불변) 바로 확정.
 * - view = 지금 보이는 자리(실시간), committed = SVG 가 실제로 그려진 자리. style = 둘의 차이를 메우는 transform.
 * - kSettled·uppSettled: 확정된 배율 — 라벨 밀도(의미 확대)처럼 무거운 재계산은 이것에 묶는다.
 * - insetRight: 오른쪽이 서랍에 가려진 폭(px). 전체 보기·날아가기·보이게 하기는 가려지지 않은 왼쪽 영역을 화면으로 본다.
 *   폭이 바뀌면(서랍 열림·닫힘) 보이는 영역의 가운데가 그대로 있도록 중심을 옮긴다.
 */
export function useMapZoom(svgRef: RefObject<SVGSVGElement | null>, base: Box, insetRight = 0) {
  const [view, setView] = useState<ZoomView>(() => ({ k: 1, cx: base.x + base.w / 2, cy: base.y + base.h / 2 }));
  const [committed, setCommitted] = useState<ZoomView>(view);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const viewRef = useRef(view);
  const baseRef = useRef(base);
  const sizeRef = useRef(size);
  const insetRef = useRef(insetRight);
  useLayoutEffect(() => { viewRef.current = view; baseRef.current = base; sizeRef.current = size; insetRef.current = insetRight; });
  const dragged = useRef(false);
  const anim = useRef(0);
  const instant = useRef(false);   // 다음 view 변경을 곧바로 확정(드래그 이동)

  /** 가려진 오른쪽 폭을 뺀 영역에 기준 상자가 꼭 맞는 자리. */
  const fitView = useCallback((): ZoomView => {
    const b = baseRef.current, s = sizeRef.current, inset = Math.min(insetRef.current, s.w * 0.6);
    const u1 = Math.max(b.w / s.w, b.h / s.h), u = Math.max(b.w / Math.max(1, s.w - inset - (inset ? 24 : 0)), b.h / s.h);
    return { k: u1 / u, cx: b.x + b.w / 2 + (inset / 2) * u, cy: b.y + b.h / 2 };
  }, []);

  // 배치가 바뀌면(다른 프로젝트·렌즈) 전체 보기로, 가려진 폭만 바뀌면(서랍) 보이는 영역 가운데를 유지
  const baseKey = `${base.x}|${base.y}|${base.w}|${base.h}`;
  const prev = useRef({ baseKey, inset: insetRight });
  useEffect(() => {
    const p = prev.current;
    prev.current = { baseKey, inset: insetRight };
    if (p.baseKey !== baseKey || p.inset === insetRight) {
      insetRef.current = insetRight;
      const v = fitView();
      setView(v); setCommitted(v);
      return;
    }
    const d = insetRight - p.inset;
    instant.current = true;
    setView((v) => ({ ...v, cx: v.cx + (d / 2) * uppOf(baseRef.current, v, sizeRef.current) }));
  }, [baseKey, insetRight, fitView]);

  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 800, h: el.clientHeight || 600 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [svgRef]);

  // 확정: 드래그는 즉시, 그 밖(휠·날아가기)은 멈춘 뒤
  useEffect(() => {
    if (view === committed) return;
    if (instant.current) { instant.current = false; setCommitted(view); return; }
    const t = setTimeout(() => setCommitted(view), SETTLE_MS);
    return () => clearTimeout(t);
  }, [view, committed]);

  const clampView = useCallback((v: ZoomView): ZoomView => {
    const b = baseRef.current, k = Math.min(K_MAX, Math.max(K_MIN, v.k));
    const mx = b.w * 0.6, my = b.h * 0.6, ox = b.x + b.w / 2, oy = b.y + b.h / 2;
    return { k, cx: Math.min(ox + mx, Math.max(ox - mx, v.cx)), cy: Math.min(oy + my, Math.max(oy - my, v.cy)) };
  }, []);


  /** 화면 좌표 → SVG 좌표. transform 이 걸려 있어도 맞도록 getScreenCTM 대신 실시간 view 로 직접 계산. */
  const toSvg = useCallback((clientX: number, clientY: number) => {
    const el = svgRef.current?.parentElement;
    if (!el) return null;
    const r = el.getBoundingClientRect(), v = viewRef.current, u = uppOf(baseRef.current, v, sizeRef.current);
    return { x: v.cx + (clientX - (r.left + r.width / 2)) * u, y: v.cy + (clientY - (r.top + r.height / 2)) * u };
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

  const fit = useCallback(() => { const v = fitView(); flyTo(v.cx, v.cy, v.k); }, [flyTo, fitView]);

  /** 점이 가려지지 않은 영역 안(여백 margin px)에 있나. */
  const visibleAt = (x: number, y: number, v: ZoomView, margin: number) => {
    const s = sizeRef.current, u = uppOf(baseRef.current, v, s);
    const sx = s.w / 2 + (x - v.cx) / u, sy = s.h / 2 + (y - v.cy) / u;
    return sx >= margin && sx <= s.w - insetRef.current - margin && sy >= margin && sy <= s.h - margin;
  };
  /** (x, y) 를 배율 k 에서 보이는 영역 가운데에 두는 중심. */
  const centerFor = (x: number, y: number, k: number): ZoomView => {
    const b = baseRef.current, s = sizeRef.current, u = Math.max(b.w / s.w, b.h / s.h) / k;
    return { k, cx: x + (insetRef.current / 2) * u, cy: y };
  };

  /** 보이는 영역 안에 충분히 크게 보이면 그대로, 아니면 그 자리로 날아간다(확대 포함). */
  const reveal = useCallback((x: number, y: number) => {
    const v = viewRef.current;
    if (visibleAt(x, y, v, 80) && v.k >= 1.6) return;
    const c = centerFor(x, y, Math.max(v.k, 2));
    flyTo(c.cx, c.cy, c.k);
  }, [flyTo]);

  /** 배율은 그대로, 보이는 영역 밖(서랍 밑 등)이면 보이는 가운데로 옮긴다. */
  const ensureVisible = useCallback((x: number, y: number) => {
    const v = viewRef.current;
    if (visibleAt(x, y, v, 60)) return;
    const c = centerFor(x, y, v.k);
    flyTo(c.cx, c.cy, c.k);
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
    cancelAnimationFrame(anim.current);
    const v = viewRef.current;
    drag.current = { x: e.clientX, y: e.clientY, cx: v.cx, cy: v.cy, u: uppOf(baseRef.current, v, sizeRef.current) };
    dragged.current = false;
  }, []);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!dragged.current && Math.hypot(dx, dy) < 4) return;
      if (!dragged.current) { dragged.current = true; setPanning(true); }
      instant.current = true;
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

  const box = boxOf(base, view), cbox = boxOf(base, committed);
  const upp = uppOf(base, view, size), uppSettled = uppOf(base, committed, size);
  // committed 로 그린 그림을 view 로 보이게: 화면 중심 기준 배율 s, 이동 = 두 중심의 차이(확정 그림의 px 단위) × s
  // will-change 는 늘 켜 둔다 — 제스처 때만 켜면 그 순간 레이어를 새로 만들며 통째로 다시 그린다.
  const style: CSSProperties = { transformOrigin: '50% 50%', willChange: 'transform' };
  if (view !== committed) {
    const s = view.k / committed.k, tx = -(view.cx - committed.cx) / uppSettled * s, ty = -(view.cy - committed.cy) / uppSettled * s;
    style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${s.toFixed(4)})`;
  }
  return {
    view, box, viewBox: `${cbox.x.toFixed(2)} ${cbox.y.toFixed(2)} ${cbox.w.toFixed(2)} ${cbox.h.toFixed(2)}`, style,
    k: view.k, kSettled: committed.k, upp, uppSettled, panning,
    zoomBy, zoomAt, flyTo, fit, reveal, ensureVisible, wasDrag: () => dragged.current,
    handlers: { onPointerDown, onDoubleClick },
  };
}
