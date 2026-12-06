/**
 * 엑셀 WBS — 실무에서 흔히 쓰는 모양: 왼쪽에 번호·작업·담당·일자 표, 오른쪽에 날짜 칸을 색칠한 간트 (이슈 #2).
 *
 * Cairn `wbsSheet` 의 배치(1행 제목·범례, 2행 월, 3행 머리+날짜, 일/주 단위 자동, 주말 회색, 오늘 머리 빨강,
 * 마일스톤 ◆)를 Atlas WBS 트리에 맞게 옮겼다. Cairn 은 단계→활동 2단 고정이지만 여기는 깊이 제한이 없다.
 *
 * 두 층으로 나눈다:
 * - `wbsToSheet` — 무엇을 어느 칸에 어떤 모양으로 놓을지(순수 모델). 테스트가 여기에 붙는다.
 * - `wbsXlsx` — 그 모델을 `workbook.ts` 로 .xlsx 바이트로.
 *
 * i18n 을 모른다 — 머리글·상태 이름은 호출부가 `labels` 로 넘긴다. 색은 화면 테마와 무관한 고정값(라이트 톤)이다.
 * 표/간트의 필터·접힘은 무시하고 넘겨받은 트리 전체를 쓴다.
 */

import type { WbsItem, WbsStatus } from '../../types';
import { effectiveWbsStatus, isGroupWbs } from '../wbsHelpers';
import { wbsProgressOf } from '../wbsProgress';
import { sortSiblings } from '../wbsSort';
import { holidaysBetween } from '../workCalendar';
import { writeXlsx, type Cell, type Sheet } from './workbook';

// ── 날짜(문자열 `YYYY-MM-DD`, UTC 로 계산해 시간대와 무관) ──────────────────────

const DAY_MS = 86_400_000;

/** API 날짜(`2026-01-05` 또는 `2026-01-05T00:00:00`) → `YYYY-MM-DD`. 없거나 형식이 아니면 undefined. */
export function isoDay(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
}

function toEpochDay(d: string): number {
  const [y, m, da] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, da) / DAY_MS;
}

export function addDays(d: string, n: number): string {
  return new Date((toEpochDay(d) + n) * DAY_MS).toISOString().slice(0, 10);
}

/** 월요일 = 0 … 일요일 = 6. */
export function weekdayIndex(d: string): number {
  return (new Date(toEpochDay(d) * DAY_MS).getUTCDay() + 6) % 7;
}

export function mondayOf(d: string): string {
  return addDays(d, -weekdayIndex(d));
}

function diffDays(a: string, b: string): number {
  return toEpochDay(b) - toEpochDay(a);
}

/** 시작~종료(포함) 사이 영업일 수(월~금 − 근무 달력 공휴일). 순서가 뒤집혀도 같은 값. */
export function businessDays(start: string, end: string): number {
  const [a, b] = start <= end ? [start, end] : [end, start];
  const total = diffDays(a, b) + 1;
  const weeks = Math.floor(total / 7);
  let n = weeks * 5;
  const first = weekdayIndex(a);
  for (let i = 0; i < total - weeks * 7; i++) if ((first + i) % 7 < 5) n++;
  return n - holidaysBetween(a, b);
}

// ── 색(고정 — 앱 라이트 테마 톤. 파일은 테마를 모른다) ───────────────────────────

const HEAD = 'EEF1F5';
const TODAY = 'B91C1C';
const OFFDAY = 'F4F4F4';
const WHITE = 'FFFFFF';
const INK3 = '6B7684';
/** 그룹 행 배경과 그룹 기간 칸 — 앱 accent(#4A6797)를 옅게. */
export const GROUP_FILL = 'D5DCE8';
export const MILESTONE_COLOR = 'A3742D';

/** 작업 막대 색 — 간트 화면(themeColors 라이트)과 같은 계열. 대기는 예정과 같고, 중단은 더 옅은 회색. */
export const STATUS_FILL: Record<WbsStatus, string> = {
  Planned: 'A39D8A',
  Waiting: 'A39D8A',
  InProgress: 'D98A2B',
  Done: '2F9E6E',
  Suspended: 'D6D3CC',
};

/** 표 열 수(번호·작업명 … 진행률). 그 뒤가 간트 칸. */
export const WBS_FIXED_COLUMNS = 10;
/** 기간(달력일)이 이 이하면 일 단위로 칠한다. 넘으면 칸이 너무 많아 주 단위(월요일 시작). */
export const DAY_UNIT_MAX_DAYS = 91;

/** 날짜 열은 12 — 11 이면 맑은 고딕 10pt 에서 yyyy-mm-dd 가 `####` 로 잘린다(엑셀 실측). */
const FIXED_WIDTHS = [7, 36, 12, 8, 12, 12, 10, 12, 12, 8] as const;

// ── 모델 ─────────────────────────────────────────────────────────────────────

export interface WbsSheetLabels {
  /** 1행 A 칸 — 예: `Atlas — WBS`. */
  title: string;
  /** 1행 C 칸 — 범례·기준일 한 줄. */
  legend: string;
  /** 표 머리 10개 — WBS, 작업명, 담당, 상태, 계획 시작, 계획 종료, 기간(영업일), 실적 착수, 실적 완료, 진행률. */
  columns: readonly string[];
  status: Record<WbsStatus, string>;
}

export interface WbsSheetOptions {
  /** 기준일 `YYYY-MM-DD` (로컬 날짜). 오늘 칸 표시용. */
  today: string;
  labels: WbsSheetLabels;
  /** 비우면 기간으로 고른다. */
  unit?: 'day' | 'week';
}

export interface WbsSheet extends Sheet {
  unit: 'day' | 'week';
  /** 간트 첫 칸의 날(주 단위면 그 주 월요일). 날짜가 하나도 없으면 today. */
  timelineStart: string;
  timelineLength: number;
}

/** 트리를 시트 순서로 펼친 한 줄. */
export interface NumberedRow {
  item: WbsItem;
  depth: number;
  /** `1`, `1.2`, `1.2.3` — 형제 정렬(sortSiblings) 기준 순번. */
  number: string;
}

/** 형제를 정렬하며 깊이 우선으로 펼치고 WBS 번호를 붙인다. 접힘·필터는 보지 않는다. */
export function numberWbsTree(items: WbsItem[]): NumberedRow[] {
  const out: NumberedRow[] = [];
  const walk = (nodes: WbsItem[], prefix: string, depth: number) => {
    sortSiblings(nodes).forEach((item, i) => {
      const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      out.push({ item, depth, number });
      if (item.children?.length) walk(item.children, number, depth + 1);
    });
  };
  walk(items, '', 0);
  return out;
}

/** 노드와 모든 자손의 계획 일자 min/max. */
function descendantSpan(item: WbsItem): { start?: string; end?: string } {
  let start: string | undefined;
  let end: string | undefined;
  const visit = (n: WbsItem) => {
    const s = isoDay(n.startDate);
    const e = isoDay(n.endDate);
    if (s && (!start || s < start)) start = s;
    if (e && (!end || e > end)) end = e;
    n.children?.forEach(visit);
  };
  visit(item);
  return { start, end };
}

/** 행의 계획 기간 — 간트 화면과 같은 규칙: 자식이 있으면 자기 값 우선, 없으면 자손 범위. */
export function rowSpan(item: WbsItem): { start?: string; end?: string } {
  const own = { start: isoDay(item.startDate), end: isoDay(item.endDate) };
  if (!item.children?.length) return own;
  const span = descendantSpan(item);
  return { start: own.start ?? span.start, end: own.end ?? span.end };
}

/** 기간(달력일, 포함)으로 일/주 단위를 고른다. */
export function chooseUnit(start: string, end: string): 'day' | 'week' {
  return diffDays(start, end) + 1 <= DAY_UNIT_MAX_DAYS ? 'day' : 'week';
}

/**
 * 한 행이 간트 칸에 그리는 것.
 * - group: 기간 전체를 옅은 그룹색으로
 * - milestone: 종료일(없으면 시작일) 칸에 ◆
 * - bar: 시작~종료를 상태색으로
 * - none: 날짜가 모자라 그리지 않음
 */
export type RowMark =
  | { kind: 'group'; start: string; end: string; fill: string }
  | { kind: 'milestone'; date: string; color: string }
  | { kind: 'bar'; start: string; end: string; fill: string }
  | { kind: 'none' };

export function rowMark(item: WbsItem): RowMark {
  const { start, end } = rowSpan(item);
  if (isGroupWbs(item)) {
    return start && end ? { kind: 'group', start: start <= end ? start : end, end: start <= end ? end : start, fill: GROUP_FILL } : { kind: 'none' };
  }
  if (item.isMilestone) {
    const date = end ?? start;
    return date ? { kind: 'milestone', date, color: MILESTONE_COLOR } : { kind: 'none' };
  }
  if (!start || !end) return { kind: 'none' };
  return { kind: 'bar', start: start <= end ? start : end, end: start <= end ? end : start, fill: STATUS_FILL[item.status] ?? STATUS_FILL.Planned };
}

/** 진행률 칸 값(0~1). 서브태스크·자손 롤업이 있으면 그것, 없는 작업은 완료 100% · 중단 빈칸 · 그 외 0%. */
export function progressValue(item: WbsItem): number | null {
  const p = wbsProgressOf(item);
  if (p != null) return p;
  if (isGroupWbs(item)) return null;
  if (item.status === 'Done') return 1;
  if (item.status === 'Suspended') return null;
  return 0;
}

export function wbsToSheet(items: WbsItem[], opts: WbsSheetOptions): WbsSheet {
  const { labels } = opts;
  const lines = numberWbsTree(items);
  const marks = lines.map((l) => rowMark(l.item));

  // 타임라인 범위 — 그려지는 것들의 min/max
  let min: string | undefined;
  let max: string | undefined;
  for (const m of marks) {
    const [s, e] = m.kind === 'none' ? [] : m.kind === 'milestone' ? [m.date, m.date] : [m.start, m.end];
    if (s && (!min || s < min)) min = s;
    if (e && (!max || e > max)) max = e;
  }

  const hasRange = !!(min && max);
  const unit = opts.unit ?? (hasRange ? chooseUnit(min!, max!) : 'day');
  let timelineStart = opts.today;
  let timelineLength = 0;
  if (hasRange) {
    timelineStart = unit === 'day' ? min! : mondayOf(min!);
    const timelineEnd = unit === 'day' ? max! : addDays(mondayOf(max!), 6);
    timelineLength = Math.floor(diffDays(timelineStart, timelineEnd) / (unit === 'day' ? 1 : 7)) + 1;
  }
  const step = unit === 'day' ? 1 : 7;
  const slots = Array.from({ length: timelineLength }, (_, i) => addDays(timelineStart, i * step));
  const slotEnd = (from: string) => (unit === 'day' ? from : addDays(from, 6));
  const todaySlot = slots.findIndex((d) => d <= opts.today && opts.today <= slotEnd(d));
  const offday = (d: string) => unit === 'day' && weekdayIndex(d) >= 5;

  const width = WBS_FIXED_COLUMNS + timelineLength;
  const blank = (): Cell => ({ v: null });

  // 1행 — 제목·범례
  const title: Cell[] = Array.from({ length: width }, blank);
  title[0] = { v: labels.title, s: { bold: true } };
  if (width > 2) title[2] = { v: labels.legend, s: { color: INK3 } };

  // 2행 — 월(간트 위), 3행 — 머리(왼쪽) + 날짜(간트)
  const months: Cell[] = Array.from({ length: width }, () => ({ v: null, s: { fill: HEAD } }));
  const head: Cell[] = Array.from({ length: WBS_FIXED_COLUMNS }, (_, i) => ({
    v: labels.columns[i] ?? '',
    s: { bold: true, fill: HEAD, rule: true },
  }));
  slots.forEach((d, i) => {
    if (i === 0 || slots[i - 1].slice(0, 7) !== d.slice(0, 7)) {
      months[WBS_FIXED_COLUMNS + i] = { v: `${Number(d.slice(0, 4))}.${Number(d.slice(5, 7))}`, s: { bold: true, fill: HEAD } };
    }
    head.push({
      v: unit === 'day' ? Number(d.slice(8, 10)) : `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`,
      s: i === todaySlot
        ? { bold: true, fill: TODAY, color: WHITE, center: true, rule: true }
        : { fill: HEAD, center: true, rule: true },
    });
  });

  const rows: Cell[][] = [title, months, head];

  lines.forEach(({ item, depth, number }, idx) => {
    const group = isGroupWbs(item);
    const fill = group ? GROUP_FILL : undefined;
    const bold = group || undefined;
    const { start, end } = rowSpan(item);
    const status = effectiveWbsStatus(item);
    const actualStart = group ? undefined : isoDay(item.actualStartDate);
    const actualEnd = group ? undefined : isoDay(item.completedDate);
    const progress = progressValue(item);
    const row: Cell[] = [
      { v: number, s: { fill, bold } },
      { v: item.name, s: { fill, bold, indent: depth } },
      { v: group ? null : item.assignee?.trim() || null, s: { fill } },
      { v: labels.status[status] ?? status, s: { fill, bold } },
      { v: start ? { date: start } : null, s: { fill, bold, date: true } },
      { v: end ? { date: end } : null, s: { fill, bold, date: true } },
      { v: start && end ? businessDays(start, end) : null, s: { fill, bold, center: true } },
      { v: actualStart ? { date: actualStart } : null, s: { fill, date: true } },
      { v: actualEnd ? { date: actualEnd } : null, s: { fill, date: true } },
      { v: progress, s: { fill, bold, percent: true } },
    ];

    const m = marks[idx];
    slots.forEach((d) => {
      const e = slotEnd(d);
      const off = offday(d) ? { v: null, s: { fill: OFFDAY } } : blank();
      if (m.kind === 'milestone') {
        row.push(d <= m.date && m.date <= e ? { v: '◆', s: { color: m.color, center: true, bold: true } } : off);
      } else if ((m.kind === 'bar' || m.kind === 'group') && d <= m.end && e >= m.start) {
        row.push({ v: null, s: { fill: m.fill } });
      } else {
        row.push(off);
      }
    });
    rows.push(row);
  });

  return {
    rows,
    widths: [...FIXED_WIDTHS, ...slots.map(() => (unit === 'day' ? 3.2 : 5))],
    freeze: { cols: 2, rows: 3 },
    unit,
    timelineStart,
    timelineLength,
  };
}

export function wbsXlsx(items: WbsItem[], opts: WbsSheetOptions): Uint8Array<ArrayBuffer> {
  return writeXlsx(wbsToSheet(items, opts), 'WBS');
}

/** `<프로젝트>_WBS_<yyyymmdd>.xlsx`. 파일 이름에 못 쓰는 문자는 뺀다. 이름이 비면 `WBS_<yyyymmdd>.xlsx`. */
export function xlsxFileName(projectName: string | null | undefined, today: string): string {
  const safe = (projectName ?? '').replace(/[\\/:*?"<>|]/g, '').trim();
  const stamp = today.slice(0, 10).replace(/-/g, '');
  return safe ? `${safe}_WBS_${stamp}.xlsx` : `WBS_${stamp}.xlsx`;
}
