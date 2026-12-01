import { describe, expect, it } from 'vitest';
import type { WbsItem, WbsStatus } from '../../types';
import {
  GROUP_FILL,
  MILESTONE_COLOR,
  STATUS_FILL,
  WBS_FIXED_COLUMNS as FIXED,
  businessDays,
  chooseUnit,
  mondayOf,
  numberWbsTree,
  progressValue,
  rowMark,
  wbsToSheet,
  wbsXlsx,
  xlsxFileName,
  type WbsSheetLabels,
} from './wbsSheet';
import type { Cell } from './workbook';
import { unzipStored } from './zip';

let nextId = 1;
function item(name: string, sortOrder: number, extra: Partial<WbsItem> = {}): WbsItem {
  return {
    id: nextId++, projectId: 1, name, assignee: '', status: 'Planned', kind: 'Task', isMilestone: false,
    importance: 2, notes: '', createdAt: '', updatedAt: '', sortOrder, ...extra,
  };
}

const LABELS: WbsSheetLabels = {
  title: '샘플 — WBS',
  legend: '기준일 2026-01-07',
  columns: ['WBS', '작업명', '담당', '상태', '계획 시작', '계획 종료', '기간(영업일)', '실적 착수', '실적 완료', '진행률'],
  status: { Planned: '예정', Waiting: '대기', InProgress: '진행', Done: '완료', Suspended: '중단' } as Record<WbsStatus, string>,
};

// 2026-01-05 = 월요일. 범위 01-05 ~ 01-16 (12일) → 일 단위.
const sub = item('B 세부', 1, { startDate: '2026-01-12', endDate: '2026-01-13', status: 'InProgress' });
const a = item('A 설계', 2, { startDate: '2026-01-05T00:00:00', endDate: '2026-01-09T00:00:00', status: 'Done', assignee: '홍길동, 김철수', actualStartDate: '2026-01-05', completedDate: '2026-01-09' });
const b = item('B 검토', 1, { startDate: '2026-01-12', endDate: '2026-01-16', status: 'InProgress', children: [sub] });
const ms = item('M 승인', 3, { startDate: '2026-01-16', endDate: '2026-01-16', isMilestone: true });
const group = item('설계 단계', 1, { kind: 'Group', rollupStatus: 'InProgress', rollupProgress: 0.5, children: [a, b, ms] });
const noDates = item('날짜 없음', 1);
const build = item('구현', 2, { children: [noDates] });
const TREE = [build, group]; // 일부러 정렬 안 된 순서

const TODAY = '2026-01-07';
const sheetOf = () => wbsToSheet(TREE, { today: TODAY, labels: LABELS });
const rowOf = (rows: Cell[][], name: string) => rows.find((r) => r[1].v === name)!;
const fills = (row: Cell[]) => row.slice(FIXED).map((c) => c.s?.fill ?? null);
const idx = (row: Cell[], pred: (c: Cell) => boolean) => row.slice(FIXED).flatMap((c, i) => (pred(c) ? [i] : []));

describe('WBS 번호', () => {
  it('형제 정렬(sortOrder) 순서, 깊이 제한 없이 1 · 1.2 · 1.2.3', () => {
    expect(numberWbsTree(TREE).map((r) => `${r.number} ${r.item.name} d${r.depth}`)).toEqual([
      '1 설계 단계 d0',
      '1.1 B 검토 d1',
      '1.1.1 B 세부 d2',
      '1.2 A 설계 d1',
      '1.3 M 승인 d1',
      '2 구현 d0',
      '2.1 날짜 없음 d1',
    ]);
  });
});

describe('단위 선택', () => {
  it('달력 91일 이하 일, 넘으면 주', () => {
    expect(chooseUnit('2026-01-01', '2026-04-01')).toBe('day'); // 91일
    expect(chooseUnit('2026-01-01', '2026-04-02')).toBe('week'); // 92일
    expect(chooseUnit('2026-01-05', '2026-01-05')).toBe('day');
  });

  it('짧은 WBS 는 일 단위 — 첫 칸 = 가장 이른 시작일, 칸 수 = 달력일', () => {
    const s = sheetOf();
    expect(s.unit).toBe('day');
    expect(s.timelineStart).toBe('2026-01-05');
    expect(s.timelineLength).toBe(12);
    expect(s.widths).toHaveLength(FIXED + 12);
    expect(s.rows.every((r) => r.length === FIXED + 12)).toBe(true);
  });

  it('긴 WBS 는 주 단위 — 첫 칸은 그 주 월요일, 주말 회색 없음', () => {
    const long = [item('긴 작업', 1, { startDate: '2026-01-07', endDate: '2026-06-30', status: 'InProgress' })];
    const s = wbsToSheet(long, { today: TODAY, labels: LABELS });
    expect(s.unit).toBe('week');
    expect(s.timelineStart).toBe('2026-01-05');
    expect(mondayOf('2026-01-11')).toBe('2026-01-05');
    const row = rowOf(s.rows, '긴 작업');
    expect(fills(row).every((f) => f === STATUS_FILL.InProgress)).toBe(true);
    expect(s.rows[2][FIXED].v).toBe('1/5');
  });
});

describe('색칠 결정', () => {
  it('rowMark — 그룹/마일스톤/작업/날짜 없음', () => {
    expect(rowMark(group)).toEqual({ kind: 'group', start: '2026-01-05', end: '2026-01-16', fill: GROUP_FILL });
    expect(rowMark(ms)).toEqual({ kind: 'milestone', date: '2026-01-16', color: MILESTONE_COLOR });
    expect(rowMark(a)).toEqual({ kind: 'bar', start: '2026-01-05', end: '2026-01-09', fill: STATUS_FILL.Done });
    expect(rowMark(noDates)).toEqual({ kind: 'none' });
    expect(rowMark(build)).toEqual({ kind: 'none' }); // 자손에도 날짜가 없다
    expect(rowMark(item('끝만', 1, { endDate: '2026-01-09' }))).toEqual({ kind: 'none' });
  });

  it('작업 막대는 시작~종료 칸만 상태색, 나머지 주말은 회색', () => {
    const s = sheetOf();
    const row = rowOf(s.rows, 'A 설계');
    expect(idx(row, (c) => c.s?.fill === STATUS_FILL.Done)).toEqual([0, 1, 2, 3, 4]);
    expect(idx(row, (c) => c.s?.fill === 'F4F4F4')).toEqual([5, 6]); // 01-10 토, 01-11 일
    const bRow = rowOf(s.rows, 'B 검토');
    expect(idx(bRow, (c) => c.s?.fill === STATUS_FILL.InProgress)).toEqual([7, 8, 9, 10, 11]);
  });

  it('그룹은 굵게 + 옅은 배경, 자손 범위 전체를 칠한다', () => {
    const row = rowOf(sheetOf().rows, '설계 단계');
    expect(row[1].s).toMatchObject({ bold: true, fill: GROUP_FILL, indent: 0 });
    expect(idx(row, (c) => c.s?.fill === GROUP_FILL)).toEqual([...Array(12).keys()]);
    expect(row[3].v).toBe('진행'); // rollupStatus
    expect(row[9].v).toBe(0.5); // rollupProgress
    expect(row[2].v).toBeNull(); // 그룹은 담당 비움
  });

  it('마일스톤은 종료일 칸에 ◆ 하나, 칠하지 않는다', () => {
    const row = rowOf(sheetOf().rows, 'M 승인');
    expect(idx(row, (c) => c.v === '◆')).toEqual([11]);
    expect(idx(row, (c) => !!c.s?.fill && c.s.fill !== 'F4F4F4')).toEqual([]);
  });

  it('날짜 없는 작업은 막대 없음(주말 회색만)', () => {
    const row = rowOf(sheetOf().rows, '날짜 없음');
    expect(idx(row, (c) => !!c.s?.fill && c.s.fill !== 'F4F4F4')).toEqual([]);
    expect(row[4].v).toBeNull();
    expect(row[6].v).toBeNull();
  });

  it('오늘 칸 머리는 빨강 하나', () => {
    const head = sheetOf().rows[2].slice(FIXED);
    expect(head.filter((c) => c.s?.fill === 'B91C1C').map((c) => c.v)).toEqual([7]);
  });
});

describe('표 칸', () => {
  it('왼쪽 10열 — 번호·이름 들여쓰기·담당·상태·날짜·영업일·실적·진행률', () => {
    const s = sheetOf();
    expect(s.rows[2].slice(0, FIXED).map((c) => c.v)).toEqual(LABELS.columns);
    expect(s.freeze).toEqual({ cols: 2, rows: 3 });
    const row = rowOf(s.rows, 'A 설계');
    expect(row.slice(0, FIXED).map((c) => c.v)).toEqual([
      '1.2', 'A 설계', '홍길동, 김철수', '완료',
      { date: '2026-01-05' }, { date: '2026-01-09' }, 5,
      { date: '2026-01-05' }, { date: '2026-01-09' }, 1,
    ]);
    expect(row[1].s?.indent).toBe(1);
    expect(rowOf(s.rows, 'B 세부')[1].s?.indent).toBe(2);
  });

  it('영업일 — 주말 제외, 순서 무관', () => {
    expect(businessDays('2026-01-05', '2026-01-09')).toBe(5);
    expect(businessDays('2026-01-05', '2026-01-12')).toBe(6);
    expect(businessDays('2026-01-10', '2026-01-11')).toBe(0);
    expect(businessDays('2026-01-30', '2026-01-01')).toBe(22);
  });

  it('진행률 — 롤업/서브태스크 우선, 없으면 완료 100% · 중단 빈칸 · 그 외 0%', () => {
    expect(progressValue(item('x', 1, { status: 'Done' }))).toBe(1);
    expect(progressValue(item('x', 1, { status: 'Suspended' }))).toBeNull();
    expect(progressValue(item('x', 1, { status: 'InProgress' }))).toBe(0);
    expect(progressValue(item('x', 1, { status: 'InProgress', subtaskTotal: 4, subtaskDone: 1 }))).toBe(0.25);
  });

  it('날짜가 하나도 없으면 간트 칸 없이 표만', () => {
    const s = wbsToSheet([item('혼자', 1)], { today: TODAY, labels: LABELS });
    expect(s.timelineLength).toBe(0);
    expect(s.rows.every((r) => r.length === FIXED)).toBe(true);
  });
});

describe('엑셀 파일', () => {
  it('xlsx 파트와 시트 내용 — 번호·작업명·제목', () => {
    const files = unzipStored(wbsXlsx(TREE, { today: TODAY, labels: LABELS }));
    for (const p of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/styles.xml']) expect(files.has(p)).toBe(true);
    const body = new TextDecoder().decode(files.get('xl/worksheets/sheet1.xml'));
    expect(body).toContain('>1.2<');
    expect(body).toContain('>1.1.1<');
    expect(body).toContain('A 설계');
    expect(body).toContain('샘플 — WBS');
    expect(body).toContain('◆');
  });

  it('파일 이름 — <프로젝트>_WBS_<yyyymmdd>.xlsx, 금지 문자 제거', () => {
    expect(xlsxFileName('Atlas', '2026-12-01')).toBe('Atlas_WBS_20261201.xlsx');
    expect(xlsxFileName('a/b:c', '2026-12-01')).toBe('abc_WBS_20261201.xlsx');
    expect(xlsxFileName('', '2026-12-01')).toBe('WBS_20261201.xlsx');
  });
});
