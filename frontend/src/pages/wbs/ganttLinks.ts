/**
 * 간트 의존성 연결선 — 순수 경로 계산.
 *
 * Cairn(`src/app/view/flow/edgePath.ts`, 같은 저작자)의 라우팅을 옮겼다. 그쪽은 SVG marker 가
 * 화살촉 방향을 알아서 잡지만, Atlas 간트는 ECharts canvas 라 **끝점의 진행 방향을 함께 돌려주고
 * 화살촉은 그 방향으로 직접 그린다**(`arrowHead`).
 *
 * 두 가지 불변식:
 *  1. 판정을 간격(px) 하나로 하지 않는다 — 같은 줄 바로 옆 연결까지 우회에 걸린다. 네 갈래로 나눈다.
 *  2. **꺾인 선의 마지막 직선 구간은 화살촉보다 길어야 한다.** 짧으면 화살촉이 모서리 위에 얹혀
 *     "목이 꺾인" 것처럼 보인다(예전 Atlas 의 9px 고정 꺾임이 바로 이 증상이었다).
 */

import type { WbsDependencyType } from '../../types';

/** 막대(또는 마일스톤 마름모)의 픽셀 상자. y·h 는 막대 자체 높이(행 높이 아님). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LinkShape = 'straight' | 'curve' | 'diagonal' | 'detour' | 'start-start' | 'finish-finish' | 'start-finish';

export interface LinkRoute {
  /** SVG 경로 문자열 — ECharts `path` 그래픽의 `shape.pathData` 로 그대로 쓴다. */
  d: string;
  shape: LinkShape;
  /** 화살촉 끝(후행에 닿는 점). */
  end: readonly [number, number];
  /** 끝점에서의 진행 방향(단위 벡터). 화살촉이 이 방향을 향한다. */
  dir: readonly [number, number];
}

/** 화살촉 길이. 아래 상수들은 모두 마지막 직선 구간이 이보다 길도록 잡혀 있다. */
export const ARROW_LENGTH = 7;
const ARROW_HALF_WIDTH = 3.5;
/** 곡선으로 그릴 최소 간격. 이보다 좁으면 마지막 구간이 화살촉을 못 담는다. */
const CURVE_MIN_GAP = 22;
/** 우회할 때 후행 앞에 확보하는 직선 구간. */
const DETOUR_RUN = 22;
/** 우회할 때 선행 뒤로 나가는 거리. */
const DETOUR_OUT = 16;
/** 막대 경계에 딱 붙지 않게 띄우는 여백. */
const START_GAP = 2;
const END_GAP = 2;
/** 괄호 선(SS/FF/SF)이 막대 끝에서 바깥으로 나가는 거리. `BRACKET - CORNER` > 화살촉 길이. */
const BRACKET = 20;
const CORNER = 6;

type Point = readonly [number, number];
const RIGHT: Point = [1, 0];
const LEFT: Point = [-1, 0];

/** FS — 선행 오른쪽 끝 → 후행 왼쪽 끝. 직선 / 곡선 / 사선 / 우회 네 갈래. */
export function finishToStart(from: Box, to: Box, rowHeight: number): LinkRoute {
  const x1 = from.x + from.w + START_GAP;
  const y1 = from.y + from.h / 2;
  const x2 = to.x - END_GAP;
  const y2 = to.y + to.h / 2;
  const dy = y2 - y1;
  const end: Point = [x2, y2];

  if (Math.abs(dy) < 3 && x2 > x1) {
    return { shape: 'straight', d: `M${x1},${y1} H${x2}`, end, dir: RIGHT };
  }

  if (x2 - x1 >= CURVE_MIN_GAP) {
    // 제어점을 간격의 절반 미만으로 묶어 곡선이 뒤로 부풀지 않게 한다. 끝 접선은 수평.
    const dx = Math.max(10, Math.min(56, (x2 - x1) * 0.45));
    return { shape: 'curve', d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`, end, dir: RIGHT };
  }

  if (x2 > x1) {
    const len = Math.hypot(x2 - x1, dy);
    return { shape: 'diagonal', d: `M${x1},${y1} L${x2},${y2}`, end, dir: [(x2 - x1) / len, dy / len] };
  }

  // 후행이 선행 끝보다 왼쪽(겹침·같은 날) — 행 사이 틈으로 돌아 후행 앞에 직선 구간을 확보한다.
  const ax = x1 + DETOUR_OUT;
  const bx = x2 - DETOUR_RUN;
  const my = Math.abs(dy) < 4 ? y1 + rowHeight * 0.46 : (y1 + y2) / 2;
  return {
    shape: 'detour',
    d: orthoPath([[x1, y1], [ax, y1], [ax, my], [bx, my], [bx, y2], [x2, y2]]),
    end,
    dir: RIGHT,
  };
}

/**
 * 연결 유형별 선. 선이 붙는 쪽이 곧 유형이다 — 왼쪽 끝은 시작, 오른쪽 끝은 종료.
 * (예전 Atlas 는 유형과 상관없이 FS 로 그려 SS 가 막대를 가로지르는 우회선이 됐다.)
 * 같은 줄이면 괄호가 막대를 가로지르지 않게 막대 아래 틈으로 돈다.
 */
export function linkRoute(from: Box, to: Box, type: WbsDependencyType, rowHeight: number): LinkRoute {
  if (type === 'FinishToStart') return finishToStart(from, to, rowHeight);

  const y1 = from.y + from.h / 2;
  const y2 = to.y + to.h / 2;
  const sameRow = Math.abs(y2 - y1) < 3;
  // 같은 줄일 때 도는 높이 — 막대 아래, 다음 줄과의 틈 가운데
  const under = Math.max(from.y + from.h, to.y + to.h) + (rowHeight - Math.max(from.h, to.h)) / 2;
  const fromLeft = from.x - START_GAP;
  const toLeft = to.x - END_GAP;
  const fromRight = from.x + from.w + START_GAP;
  const toRight = to.x + to.w + END_GAP;

  if (type === 'StartToStart') {
    const pts: Point[] = sameRow
      ? [[fromLeft, y1], [from.x - BRACKET, y1], [from.x - BRACKET, under], [to.x - BRACKET, under], [to.x - BRACKET, y2], [toLeft, y2]]
      : (() => {
          const x = Math.min(from.x, to.x) - BRACKET;
          return [[fromLeft, y1], [x, y1], [x, y2], [toLeft, y2]] as Point[];
        })();
    return { shape: 'start-start', d: orthoPath(pts), end: [toLeft, y2], dir: RIGHT };
  }

  if (type === 'FinishToFinish') {
    const pts: Point[] = sameRow
      ? (() => {
          const a = from.x + from.w + BRACKET;
          const b = to.x + to.w + BRACKET;
          return [[fromRight, y1], [a, y1], [a, under], [b, under], [b, y2], [toRight, y2]] as Point[];
        })()
      : (() => {
          const x = Math.max(from.x + from.w, to.x + to.w) + BRACKET;
          return [[fromRight, y1], [x, y1], [x, y2], [toRight, y2]] as Point[];
        })();
    return { shape: 'finish-finish', d: orthoPath(pts), end: [toRight, y2], dir: LEFT };
  }

  // SF — 선행의 왼쪽(시작)에서 나와 후행의 오른쪽(종료)으로 들어간다
  const left = from.x - BRACKET;
  const right = to.x + to.w + BRACKET;
  const mid = sameRow ? under : (y1 + y2) / 2;
  return {
    shape: 'start-finish',
    d: orthoPath([[fromLeft, y1], [left, y1], [left, mid], [right, mid], [right, y2], [toRight, y2]]),
    end: [toRight, y2],
    dir: LEFT,
  };
}

/** 화살촉 삼각형 — 끝점(tip)에서 진행 방향 반대로 ARROW_LENGTH 만큼 물러난 밑변. */
export function arrowHead(route: Pick<LinkRoute, 'end' | 'dir'>): [number, number][] {
  const [tx, ty] = route.end;
  const [ux, uy] = route.dir;
  const bx = tx - ux * ARROW_LENGTH;
  const by = ty - uy * ARROW_LENGTH;
  // 진행 방향에 수직인 벡터
  const px = -uy * ARROW_HALF_WIDTH;
  const py = ux * ARROW_HALF_WIDTH;
  return [
    [round(tx), round(ty)],
    [round(bx + px), round(by + py)],
    [round(bx - px), round(by - py)],
  ];
}

/** 꺾인 선을 모서리만 둥글게. 같은 자리·한 직선 위에 놓인 점은 먼저 걸러 낸다. */
export function orthoPath(points: readonly Point[], radius = CORNER): string {
  const pts: Point[] = [];
  for (const p of points) {
    const last = pts[pts.length - 1];
    if (last && last[0] === p[0] && last[1] === p[1]) continue;
    const prev = pts[pts.length - 2];
    if (prev && last && ((prev[0] === last[0] && last[0] === p[0]) || (prev[1] === last[1] && last[1] === p[1]))) pts.pop();
    pts.push(p);
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[i + 1];
    const inLen = Math.hypot(cx - px, cy - py);
    const outLen = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r < 1) {
      d += ` L${cx},${cy}`;
      continue;
    }
    const ax = cx - ((cx - px) / inLen) * r;
    const ay = cy - ((cy - py) / inLen) * r;
    const bx = cx + ((nx - cx) / outLen) * r;
    const by = cy + ((ny - cy) / outLen) * r;
    d += ` L${round(ax)},${round(ay)} Q${cx},${cy} ${round(bx)},${round(by)}`;
  }
  const end = pts[pts.length - 1];
  return `${d} L${end[0]},${end[1]}`;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * 마지막 직선 구간 길이 — 경로 문자열의 마지막 두 좌표 사이(곡선이면 마지막 제어점~끝).
 * 테스트용: "마지막 구간 > 화살촉" 불변식 확인.
 */
export function lastRunLength(d: string): number {
  const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (/H-?[\d.]+$/.test(d)) {
    // `M x,y H x2` — 직선
    const x2 = nums[nums.length - 1];
    const x1 = nums[nums.length - 3];
    return Math.abs(x2 - x1);
  }
  const n = nums.length;
  return Math.hypot(nums[n - 2] - nums[n - 4], nums[n - 1] - nums[n - 3]);
}
