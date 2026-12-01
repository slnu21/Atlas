import { describe, expect, it } from 'vitest';
import { columnName, excelSerial, safeSheetName, writeXlsx, xmlText, type Sheet } from './workbook';
import { unzipStored } from './zip';

describe('xlsx 작성기 — 보조', () => {
  it('열 이름 · 엑셀 날짜', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(excelSerial('1970-01-01')).toBe(25569);
    expect(excelSerial('2026-11-30')).toBe(46356);
    expect(excelSerial('2026-11-30T00:00:00')).toBe(46356);
  });

  it('XML 이스케이프 — 특수문자, 넣을 수 없는 제어문자는 지운다', () => {
    expect(xmlText('a<b>&"c"\u0001')).toBe('a&lt;b&gt;&amp;&quot;c&quot;');
  });

  it('시트 이름 — 금지 문자 제거, 31자, 비면 Sheet1', () => {
    expect(safeSheetName('a/b:c*?[d]')).toBe('abcd');
    expect(safeSheetName('x'.repeat(40))).toHaveLength(31);
    expect(safeSheetName('//')).toBe('Sheet1');
  });
});

describe('xlsx 작성기 — 파일', () => {
  const sheet: Sheet = {
    rows: [
      [{ v: '제목 <1>', s: { bold: true } }, { v: null }, { v: null }],
      [{ v: 3 }, { v: { date: '2026-01-05' }, s: { date: true } }, { v: 0.5, s: { percent: true, fill: 'D5DCE8', indent: 2 } }],
    ],
    widths: [6, 12, 5],
    freeze: { cols: 2, rows: 1 },
  };

  it('최소 구성 6파트, 쓰인 스타일 번호는 전부 styles.xml 안에 있다', () => {
    const files = unzipStored(writeXlsx(sheet, 'WBS'));
    expect([...files.keys()].sort()).toEqual(
      ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'].sort(),
    );
    const dec = new TextDecoder();
    const body = dec.decode(files.get('xl/worksheets/sheet1.xml'));
    const styles = dec.decode(files.get('xl/styles.xml'));
    const xfCount = Number(/<cellXfs count="(\d+)">/.exec(styles)![1]);
    expect((styles.match(/<xf numFmtId="\d+" fontId="\d+" fillId="\d+" borderId="\d+" xfId="0"/g) ?? []).length).toBe(xfCount);
    const used = [...body.matchAll(/ s="(\d+)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...used)).toBeLessThan(xfCount);

    expect(body).toContain('제목 &lt;1&gt;');
    expect(body).toContain('<c r="B2" s="'); // 날짜 칸
    expect(body).toContain(`<v>${excelSerial('2026-01-05')}</v>`);
    expect(body).toContain('xSplit="2" ySplit="1" topLeftCell="C2"');
    expect(body).toContain('state="frozen"');
    expect(body).toContain('orientation="landscape"');
    expect(styles).toContain('numFmtId="9"'); // 백분율
    expect(styles).toContain('indent="2"');
    expect(styles).toContain('FFD5DCE8');
    expect(dec.decode(files.get('xl/workbook.xml'))).toContain('name="WBS"');
  });
});
