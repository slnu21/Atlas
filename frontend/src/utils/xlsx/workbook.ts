/**
 * 시트 한 장짜리 .xlsx 작성기 — 손으로 쓴 SpreadsheetML + stored zip. 라이브러리 없음.
 *
 * 출처: Cairn `src/app/core/xlsx.ts` 의 범용 부분(`styleTable`·`cellXml`·`sheetXml`·`wbsXlsx` 의 패키징)을
 * 옮겨 왔다(같은 저자, MIT). 도메인을 모른다 — "무엇을 어느 칸에 어떤 모양으로" 는 호출부(`wbsSheet.ts`)가
 * `Sheet` 모델로 만들어 넘기고, 여기서는 그것을 XML 로 쓰고 zip 으로 묶기만 한다.
 *
 * 날짜는 엑셀 날짜(일련번호)로 넣어 정렬·필터가 된다. 표시 형식은 `yyyy-mm-dd`.
 */

import { zip } from './zip';

// ── 모델 ─────────────────────────────────────────────────────────────────────

/** 칸의 모양. 직렬화할 때 스타일 번호로 바뀐다. 같은 모양은 같은 번호를 쓴다. */
export interface CellStyle {
  /** `RRGGBB`. 없으면 칠하지 않는다. */
  fill?: string;
  bold?: boolean;
  /** 글자색 `RRGGBB`. */
  color?: string;
  date?: boolean;
  /** 0% 형식(값은 0~1). */
  percent?: boolean;
  center?: boolean;
  /** 왼쪽 들여쓰기 단계(엑셀 indent, 0~15). 트리 깊이 표현용. */
  indent?: number;
  /** 아래 얇은 선 — 머리줄. */
  rule?: boolean;
}

/** `{ date: 'YYYY-MM-DD' }` 는 엑셀 날짜로 쓴다. */
export type CellValue = string | number | { date: string } | null;

export interface Cell {
  v: CellValue;
  s?: CellStyle;
}

export interface Sheet {
  /** 행 우선. 모든 행의 길이가 같다. */
  rows: Cell[][];
  /** 열 너비(문자 수). */
  widths: number[];
  /** 고정할 왼쪽 열 수·위쪽 행 수. */
  freeze: { cols: number; rows: number };
}

// ── 보조 ─────────────────────────────────────────────────────────────────────

/** 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** XML 에 넣을 수 없는 제어문자는 지우고 특수문자는 이스케이프. */
export function xmlText(s: string): string {
  return s
    // eslint-disable-next-line no-control-regex -- 제어문자를 지우는 것이 목적이다
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** `YYYY-MM-DD` → 엑셀(1900 체계) 날짜 일련번호. 1970-01-01 = 25569. 시간대와 무관(UTC 로 계산). */
export function excelSerial(date: string): number {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000 + 25569;
}

// ── 스타일 표 ────────────────────────────────────────────────────────────────

const FONT = '<sz val="10"/>';
const FONT_NAME = '<name val="Malgun Gothic"/><family val="2"/>';
const DATE_FMT = 164;
const PERCENT_FMT = 9; // 내장 "0%"

interface StyleTable {
  index(style: CellStyle | undefined): number;
  xml(): string;
}

function styleTable(): StyleTable {
  const fonts = [`<font>${FONT}${FONT_NAME}</font>`];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFB8C0CC"/></bottom><diagonal/></border>',
  ];
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const fontIdx = new Map<string, number>([['', 0]]);
  const fillIdx = new Map<string, number>([['', 0]]);
  const xfIdx = new Map<string, number>();

  const fontOf = (bold?: boolean, color?: string) => {
    const key = `${bold ? 'b' : ''}${color ?? ''}`;
    let i = fontIdx.get(key);
    if (i === undefined) {
      i = fonts.length;
      fonts.push(`<font>${bold ? '<b/>' : ''}${FONT}${color ? `<color rgb="FF${color}"/>` : ''}${FONT_NAME}</font>`);
      fontIdx.set(key, i);
    }
    return i;
  };
  const fillOf = (rgb?: string) => {
    const key = rgb ?? '';
    let i = fillIdx.get(key);
    if (i === undefined) {
      i = fills.length;
      fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`);
      fillIdx.set(key, i);
    }
    return i;
  };

  return {
    index(style) {
      if (!style) return 0;
      const indent = Math.max(0, Math.min(15, Math.round(style.indent ?? 0)));
      const key = JSON.stringify([style.fill, style.bold, style.color, style.date, style.percent, style.center, indent, style.rule]);
      let i = xfIdx.get(key);
      if (i !== undefined) return i;
      const font = fontOf(style.bold, style.color);
      const fill = fillOf(style.fill);
      const border = style.rule ? 1 : 0;
      const numFmt = style.date ? DATE_FMT : style.percent ? PERCENT_FMT : 0;
      const align = style.center
        ? '<alignment horizontal="center" vertical="center"/>'
        : indent
          ? `<alignment horizontal="left" vertical="center" indent="${indent}"/>`
          : '<alignment vertical="center"/>';
      i = xfs.length;
      xfs.push(
        `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"` +
          `${numFmt ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''} applyAlignment="1">${align}</xf>`,
      );
      xfIdx.set(key, i);
      return i;
    },
    xml() {
      return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        `<numFmts count="1"><numFmt numFmtId="${DATE_FMT}" formatCode="yyyy\\-mm\\-dd"/></numFmts>` +
        `<fonts count="${fonts.length}">${fonts.join('')}</fonts>` +
        `<fills count="${fills.length}">${fills.join('')}</fills>` +
        `<borders count="${borders.length}">${borders.join('')}</borders>` +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        '</styleSheet>'
      );
    },
  };
}

// ── 직렬화 ───────────────────────────────────────────────────────────────────

function cellXml(ref: string, cell: Cell, styleIndex: number): string {
  const s = styleIndex ? ` s="${styleIndex}"` : '';
  const v = cell.v;
  if (v === null || v === undefined) return styleIndex ? `<c r="${ref}"${s}/>` : '';
  if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : styleIndex ? `<c r="${ref}"${s}/>` : '';
  if (typeof v === 'string') return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlText(v)}</t></is></c>`;
  return `<c r="${ref}"${s}><v>${excelSerial(v.date)}</v></c>`;
}

function sheetXml(sheet: Sheet, styles: StyleTable): string {
  const cols = sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rows = sheet.rows
    .map((row, r) => {
      const cells = row.map((cell, c) => cellXml(`${columnName(c)}${r + 1}`, cell, styles.index(cell.s))).join('');
      return `<row r="${r + 1}"${r === 0 ? ' ht="20" customHeight="1"' : ''}>${cells}</row>`;
    })
    .join('');
  const top = `${columnName(sheet.freeze.cols)}${sheet.freeze.rows + 1}`;
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheetViews><sheetView workbookViewId="0" zoomScale="90" zoomScaleNormal="90"><pane xSplit="${sheet.freeze.cols}" ySplit="${sheet.freeze.rows}" topLeftCell="${top}" activePane="bottomRight" state="frozen"/>` +
    `<selection pane="bottomRight" activeCell="${top}" sqref="${top}"/></sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="16.5"/>' +
    (cols ? `<cols>${cols}</cols>` : '') +
    `<sheetData>${rows}</sheetData>` +
    '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
    '<pageSetup orientation="landscape" paperSize="9" fitToHeight="0"/>' +
    '</worksheet>'
  );
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** 시트 이름 — 엑셀 금지 문자 `[]:*?/\` 를 빼고 31자로 자른다. */
export function safeSheetName(name: string): string {
  const s = name.replace(/[[\]:*?/\\]/g, '').trim().slice(0, 31);
  return s || 'Sheet1';
}

/** 시트 한 장을 .xlsx 바이트로. 최소 구성 6파트. */
export function writeXlsx(sheet: Sheet, sheetName: string): Uint8Array<ArrayBuffer> {
  const styles = styleTable();
  const sheetBody = sheetXml(sheet, styles); // 스타일 번호가 여기서 정해진다 — styles.xml 보다 먼저
  return zip([
    {
      path: '[Content_Types].xml',
      data:
        XML_HEAD +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>',
    },
    {
      path: '_rels/.rels',
      data:
        XML_HEAD +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    },
    {
      path: 'xl/workbook.xml',
      data:
        XML_HEAD +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets><sheet name="${xmlText(safeSheetName(sheetName))}" sheetId="1" r:id="rId1"/></sheets>` +
        '</workbook>',
    },
    {
      path: 'xl/_rels/workbook.xml.rels',
      data:
        XML_HEAD +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>',
    },
    { path: 'xl/worksheets/sheet1.xml', data: sheetBody },
    { path: 'xl/styles.xml', data: styles.xml() },
  ]);
}
