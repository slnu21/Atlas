/**
 * 마크다운 textarea 편집 보조 — 순수 로직.
 *
 * 모든 함수는 (text, 선택 영역) → 새 (text, 선택 영역) 이고, 처리하지 않을 때는 null 을 돌려
 * 브라우저 기본 동작에 양보한다. DOM 적용(Undo 보존)은 `markdownTextarea.ts` 가 맡는다.
 *
 * 표 렌더·폭 계산·목록 정규식은 README.md(md-reader) 편집기 `features/editor/{commands,tables}.ts`
 * 에서 가져왔다(같은 저작자). 그쪽은 CodeMirror 명령이라 문자열 버전으로 옮겼고, 인용 이어쓰기·
 * 중첩 목록 내어쓰기는 원래 CodeMirror 마크다운 확장이 하던 일이라 여기서 새로 구현했다.
 */

export interface EditState {
  text: string;
  selStart: number;
  selEnd: number;
}

const INDENT = '  '; // 들여쓰기 기본 단위 — 글머리 목록의 중첩 폭
const LIST_RE = /^(\s*)(?:([-*+])|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?/;
const QUOTE_RE = /^(\s*>[ ]?)+/;
const FENCE_RE = /^\s*(```|~~~)/;
const URL_RE = /^(?:https?:\/\/|mailto:|www\.)\S+$/i;

// ─── 줄 단위 도우미 ────────────────────────────────────────────────

function lineStartOf(text: string, pos: number): number {
  return text.lastIndexOf('\n', pos - 1) + 1;
}

function lineEndOf(text: string, pos: number): number {
  const i = text.indexOf('\n', pos);
  return i === -1 ? text.length : i;
}

/** pos 가 코드 펜스(``` / ~~~) 안이면 true — 그 안에서는 목록·표 보조를 끈다. */
function inCodeFence(text: string, pos: number): boolean {
  const before = text.slice(0, lineStartOf(text, pos));
  let open = false;
  for (const l of before.split('\n')) if (FENCE_RE.test(l)) open = !open;
  return open;
}

interface ListItem {
  indent: string;
  bullet?: string; // '-' | '*' | '+'
  num?: number;
  delim?: string; // '.' | ')'
  space: string;
  checkbox: boolean;
  checkboxRaw: string; // 원문 그대로(`[x] ` 등) — 들여쓰기 이동 시 보존
  prefixLen: number; // 마커(+체크박스)까지의 길이
}

function parseListItem(line: string): ListItem | null {
  const m = LIST_RE.exec(line);
  if (!m) return null;
  const [full, indent, bullet, num, delim, space, checkbox] = m;
  return {
    indent,
    bullet,
    num: num === undefined ? undefined : parseInt(num, 10),
    delim,
    space,
    checkbox: !!checkbox,
    checkboxRaw: checkbox ?? '',
    prefixLen: full.length,
  };
}

/** 마커 문자열(들여쓰기 제외). 체크박스는 새 항목이면 항상 빈 칸. */
function markerOf(item: ListItem, num?: number): string {
  const head = item.bullet ?? `${num ?? item.num}${item.delim}`;
  return head + item.space + (item.checkbox ? '[ ] ' : '');
}

/** 마커 폭 — 이 항목 아래로 중첩하려면 이만큼 들여써야 한다(CommonMark: `1. ` 이면 3칸). */
function markerWidth(item: ListItem): number {
  const head = item.bullet ?? `${item.num}${item.delim}`;
  return head.length + Math.min(item.space.length, 4);
}

/** idx 줄 위쪽에서, 들여쓰기가 정확히 indentLen 인 가장 가까운 목록 항목(형제). 더 얕은 줄을 만나면 멈춘다. */
function findPrevSibling(lines: string[], idx: number, indentLen: number): ListItem | null {
  for (let i = idx - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.trim() === '') continue;
    const it = parseListItem(l);
    const ind = (l.match(/^\s*/) ?? [''])[0].length;
    if (it && it.indent.length === indentLen) return it;
    if (ind < indentLen) return null;
  }
  return null;
}

/** idx 줄 위쪽에서 들여쓰기가 indentLen 보다 얕은 가장 가까운 목록 항목(부모). */
function findParentItem(lines: string[], idx: number, indentLen: number): ListItem | null {
  for (let i = idx - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.trim() === '') continue;
    const it = parseListItem(l);
    if (it && it.indent.length < indentLen) return it;
    if (!it && (l.match(/^\s*/) ?? [''])[0].length === 0) return null; // 목록 밖 문단
  }
  return null;
}

function splitLines(text: string): { lines: string[]; starts: number[] } {
  const lines = text.split('\n');
  const starts: number[] = [];
  let o = 0;
  for (const l of lines) {
    starts.push(o);
    o += l.length + 1;
  }
  return { lines, starts };
}

function lineIndexAt(starts: number[], pos: number): number {
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= pos) i++;
  return i;
}

// ─── Enter: 목록·인용 이어쓰기 ─────────────────────────────────────

/**
 * Enter. 목록 항목이면 다음 마커를 만들고(번호 +1, 체크박스는 빈 칸), 빈 항목이면 목록을 빠져나간다
 * (중첩 항목은 한 단계 내어쓰기). 인용(`>`)도 같은 방식. 선택이 있거나 목록·인용이 아니면 null.
 */
export function continueMarkup(s: EditState): EditState | null {
  const { text, selStart, selEnd } = s;
  if (selStart !== selEnd) return null;
  if (inCodeFence(text, selStart)) return null;
  const ls = lineStartOf(text, selStart);
  const le = lineEndOf(text, selStart);
  const line = text.slice(ls, le);
  const col = selStart - ls;

  const item = parseListItem(line);
  if (item) {
    if (col < item.prefixLen) return null; // 마커 안쪽에서는 기본 개행
    const rest = line.slice(item.prefixLen);
    if (rest.trim() === '') return exitListItem(s, item, ls, le);

    const after = text.slice(selStart, le);
    const moved = after.replace(/^[ \t]+/, '');
    const { lines, starts } = splitLines(text);
    const idx = lineIndexAt(starts, ls);

    let nextNum = item.num !== undefined ? item.num + 1 : undefined;
    let renumber = item.num !== undefined;
    if (item.num !== undefined) {
      // 다음 형제가 같은 번호면(1. 1. 1. 처럼 게으른 번호) 그 방식을 따른다.
      const nextSib = lines[idx + 1] !== undefined ? parseListItem(lines[idx + 1]) : null;
      if (nextSib && nextSib.num === item.num && nextSib.indent.length === item.indent.length) {
        nextNum = item.num;
        renumber = false;
      }
    }
    const marker = item.indent + markerOf(item, nextNum);
    let tail = text.slice(le);
    if (renumber && nextNum !== undefined) tail = renumberFollowing(tail, item.indent.length, nextNum + 1);
    const nextText = text.slice(0, selStart) + '\n' + marker + moved + tail;
    const cursor = selStart + 1 + marker.length;
    return { text: nextText, selStart: cursor, selEnd: cursor };
  }

  const q = QUOTE_RE.exec(line);
  if (q) {
    const prefix = q[0];
    if (col < prefix.length) return null;
    if (line.slice(prefix.length).trim() === '') {
      // 빈 인용 줄에서 Enter → 인용 종료
      const nextText = text.slice(0, ls) + text.slice(le);
      return { text: nextText, selStart: ls, selEnd: ls };
    }
    const after = text.slice(selStart, le).replace(/^[ \t]+/, '');
    const marker = prefix.endsWith(' ') ? prefix : prefix + ' ';
    const nextText = text.slice(0, selStart) + '\n' + marker + after + text.slice(le);
    const cursor = selStart + 1 + marker.length;
    return { text: nextText, selStart: cursor, selEnd: cursor };
  }
  return null;
}

/** 빈 항목에서 Enter — 중첩이면 한 단계 내어쓰고, 최상위면 마커를 지워 목록을 끝낸다. */
function exitListItem(s: EditState, item: ListItem, ls: number, le: number): EditState {
  const { text } = s;
  if (item.indent.length === 0) {
    const nextText = text.slice(0, ls) + text.slice(le);
    return { text: nextText, selStart: ls, selEnd: ls };
  }
  const { lines, starts } = splitLines(text);
  const idx = lineIndexAt(starts, ls);
  const parent = findParentItem(lines, idx, item.indent.length);
  const newIndent = parent ? parent.indent : '';
  // 새 깊이의 바로 앞 형제(대개 부모 자신)의 마커 종류·번호를 잇는다.
  const sib = findPrevSibling(lines, idx, newIndent.length);
  const like = sib ?? item;
  const num = like.num !== undefined ? (sib ? like.num + 1 : 1) : undefined;
  const newLine = newIndent + markerOf({ ...like, checkbox: item.checkbox }, num);
  const nextText = text.slice(0, ls) + newLine + text.slice(le);
  const cursor = ls + newLine.length;
  return { text: nextText, selStart: cursor, selEnd: cursor };
}

/**
 * tail(새 항목 다음 줄부터)의 같은 깊이 번호 항목을 start 부터 차례로 다시 매긴다.
 * 더 깊은 줄(하위 내용)은 건너뛰고, 빈 줄·더 얕은 줄·다른 종류를 만나면 멈춘다.
 */
function renumberFollowing(tail: string, indentLen: number, start: number): string {
  // tail 은 '\n...' 으로 시작하거나 빈 문자열
  const parts = tail.split('\n');
  let n = start;
  for (let i = 1; i < parts.length; i++) {
    const l = parts[i];
    if (l.trim() === '') break;
    const ind = (l.match(/^\s*/) ?? [''])[0].length;
    if (ind > indentLen) continue;
    const it = parseListItem(l);
    if (!it || ind < indentLen || it.num === undefined) break;
    parts[i] = it.indent + `${n}${it.delim}` + l.slice(it.indent.length + `${it.num}${it.delim}`.length);
    n++;
  }
  return parts.join('\n');
}

// ─── Tab / Shift+Tab ──────────────────────────────────────────────

/**
 * Tab(shift=false) / Shift+Tab(shift=true). 우선순위:
 *  1. 커서가 표 안이면 다음/이전 셀로(표를 정렬하며, 마지막 셀에서 Tab 은 새 행).
 *  2. 선택이 있으면 선택이 걸친 모든 줄을 들여쓰기/내어쓰기.
 *  3. 커서 줄이 목록 항목이면 그 항목을 한 단계 중첩/해제(번호 목록 폭 고려).
 *  4. 그 밖에는 Tab = 공백 2칸 삽입, Shift+Tab = 줄 앞 공백 최대 2칸 제거.
 * 항상 처리한다(Tab 이 포커스를 빼앗지 않도록) — null 을 돌려주지 않는다.
 */
export function indentOrCell(s: EditState, shift: boolean): EditState {
  const { text, selStart, selEnd } = s;
  if (selStart === selEnd && !inCodeFence(text, selStart)) {
    const cell = moveTableCell(s, shift);
    if (cell) return cell;
  }
  if (selStart !== selEnd) return shiftLines(s, shift);

  const ls = lineStartOf(text, selStart);
  const le = lineEndOf(text, selStart);
  const line = text.slice(ls, le);
  const item = inCodeFence(text, selStart) ? null : parseListItem(line);
  if (item) return shiftListItem(s, item, ls, le, shift);

  if (shift) return shiftLines(s, true);
  const next = text.slice(0, selStart) + INDENT + text.slice(selEnd);
  const c = selStart + INDENT.length;
  return { text: next, selStart: c, selEnd: c };
}

/** 선택이 걸친 줄 전부를 들여쓰기/내어쓰기. 끝이 줄 맨 앞이면 그 줄은 제외(관례). 빈 줄은 건드리지 않는다. */
function shiftLines(s: EditState, outdent: boolean): EditState {
  const { text, selStart, selEnd } = s;
  const { lines, starts } = splitLines(text);
  const first = lineIndexAt(starts, selStart);
  let last = lineIndexAt(starts, selEnd);
  if (selEnd > selStart && last > first && starts[last] === selEnd) last--;

  // 줄별 변경: 들여쓰기 = 줄 앞에 삽입(+n), 내어쓰기 = 줄 앞에서 n 글자 제거(-n).
  const changes: { ls: number; delta: number }[] = [];
  for (let i = first; i <= last; i++) {
    const l = lines[i];
    if (outdent) {
      const m = /^( {1,2}|\t)/.exec(l);
      if (!m) continue;
      lines[i] = l.slice(m[0].length);
      changes.push({ ls: starts[i], delta: -m[0].length });
    } else if (l.trim() !== '') {
      lines[i] = INDENT + l;
      changes.push({ ls: starts[i], delta: INDENT.length });
    }
  }

  // 원래 위치 p 를 새 텍스트 위치로. 선택 시작이 줄 맨 앞이면 들여쓴 공백까지 선택에 포함한다.
  const map = (p: number, isStart: boolean): number => {
    let acc = 0;
    for (const { ls, delta } of changes) {
      if (p < ls) break;
      if (delta > 0) {
        if (p > ls || !isStart) acc += delta;
      } else {
        acc -= Math.min(-delta, p - ls);
      }
    }
    return p + acc;
  };
  const ns = map(selStart, true);
  return { text: lines.join('\n'), selStart: ns, selEnd: Math.max(ns, map(selEnd, false)) };
}

/** 커서 줄의 목록 항목을 한 단계 중첩(Tab) / 해제(Shift+Tab). 번호 목록은 새 깊이에 맞춰 번호를 다시 붙인다. */
function shiftListItem(s: EditState, item: ListItem, ls: number, le: number, outdent: boolean): EditState {
  const { text, selStart } = s;
  const { lines, starts } = splitLines(text);
  const idx = lineIndexAt(starts, ls);
  const cur = item.indent.length;

  let newIndentLen: number;
  if (outdent) {
    if (cur === 0) return s;
    const parent = findParentItem(lines, idx, cur);
    newIndentLen = parent ? parent.indent.length : Math.max(0, cur - INDENT.length);
  } else {
    // 같은 깊이의 바로 앞 형제 아래로 들어간다 — 번호 항목이면 그 마커 폭만큼.
    const sib = findPrevSibling(lines, idx, cur);
    newIndentLen = cur + (sib ? markerWidth(sib) : INDENT.length);
  }

  let num = item.num;
  if (item.num !== undefined) {
    const sibAtNew = findPrevSibling(lines, idx, newIndentLen);
    num = sibAtNew?.num !== undefined ? sibAtNew.num + 1 : outdent ? item.num : 1;
  }
  const body = text.slice(ls + item.prefixLen, le);
  const marker = item.bullet ?? `${num}${item.delim}`;
  const newLine = ' '.repeat(newIndentLen) + marker + item.space + item.checkboxRaw + body;
  const nextText = text.slice(0, ls) + newLine + text.slice(le);
  // 커서는 본문 기준 같은 자리(마커 안쪽이었으면 본문 시작).
  const bodyOffset = Math.max(0, selStart - (ls + item.prefixLen));
  const c = ls + (newLine.length - body.length) + bodyOffset;
  return { text: nextText, selStart: c, selEnd: c };
}

// ─── 표 ───────────────────────────────────────────────────────────

export type Align = 'none' | 'left' | 'center' | 'right';

/** 모노스페이스 표시 폭. 한글 등 CJK 는 두 칸 — 글자 수로 세면 한글 표의 파이프가 어긋난다. */
function charWidth(cp: number): number {
  return (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
    ? 2
    : 1;
}

export function strWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0)!);
  return w;
}

function pad(s: string, w: number, a: Align = 'none'): string {
  const gap = Math.max(0, w - strWidth(s));
  if (a === 'right') return ' '.repeat(gap) + s;
  if (a === 'center') {
    const l = Math.floor(gap / 2);
    return ' '.repeat(l) + s + ' '.repeat(gap - l);
  }
  return s + ' '.repeat(gap);
}

/** 이스케이프되지 않은 `|` 로 셀 분리. 바깥 파이프는 선택 사항(GFM). */
export function splitRow(row: string): string[] {
  const t = row.trim().replace(/^\|/, '').replace(/(?<!\\)\|\s*$/, '');
  return t.split(/(?<!\\)\|/).map((c) => c.trim());
}

/** 구분행인가(`|---|:--:|`). */
export function isDelimiter(row: string): boolean {
  const t = row.trim();
  if (!t.includes('-') || !t.includes('|')) return false;
  return splitRow(t).every((c) => /^:?-+:?$/.test(c));
}

function alignOf(cell: string): Align {
  const l = cell.startsWith(':');
  const r = cell.endsWith(':');
  return l && r ? 'center' : l ? 'left' : r ? 'right' : 'none';
}

/** 표를 파이프가 맞춰진 텍스트로. 열 수는 가장 긴 행에 맞춘다. 폭 하한 3(구분행 `---`). */
export function renderTable(rows: string[][], aligns: Align[]): string {
  const cols = Math.max(...rows.map((r) => r.length), aligns.length, 1);
  const grid = rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ''));
  const al = Array.from({ length: cols }, (_, i) => aligns[i] ?? 'none');
  const widths = al.map((_, i) => Math.max(3, ...grid.map((r) => strWidth(r[i]))));
  const line = (cells: string[]) => '| ' + cells.map((c, i) => pad(c, widths[i], al[i])).join(' | ') + ' |';
  const delim = al.map((a, i) => {
    const w = widths[i];
    if (a === 'center') return ':' + '-'.repeat(w - 2) + ':';
    if (a === 'left') return ':' + '-'.repeat(w - 1);
    if (a === 'right') return '-'.repeat(w - 1) + ':';
    return '-'.repeat(w);
  });
  return [line(grid[0]), '| ' + delim.join(' | ') + ' |', ...grid.slice(1).map(line)].join('\n');
}

interface TableAt {
  first: number; // 헤더 줄 인덱스
  last: number;
  rows: string[][]; // 구분행 제외
  aligns: Align[];
  row: number; // 커서 행(구분행 제외, 헤더=0)
  col: number;
}

function findTableAt(lines: string[], idx: number, colText: string): TableAt | null {
  const hasPipe = (i: number) => i >= 0 && i < lines.length && lines[i].includes('|');
  if (!hasPipe(idx)) return null;
  let first = idx;
  while (first > 0 && hasPipe(first - 1)) first--;
  if (first + 1 >= lines.length || !isDelimiter(lines[first + 1])) return null;
  let last = first + 1;
  while (last + 1 < lines.length && hasPipe(last + 1) && !isDelimiter(lines[last + 1])) last++;
  if (idx > last) return null;

  const aligns = splitRow(lines[first + 1]).map(alignOf);
  const rows: string[][] = [];
  for (let i = first; i <= last; i++) if (i !== first + 1) rows.push(splitRow(lines[i]));
  let col = -1;
  for (let i = 0; i < colText.length; i++) if (colText[i] === '|' && (i === 0 || colText[i - 1] !== '\\')) col++;
  // 줄 끝의 닫는 파이프 뒤(`|a|‸`)는 그 앞 칸에 있는 것으로 본다 — 행을 막 친 뒤 Tab 이 다음 칸으로 가도록.
  const restOfLine = lines[idx].slice(colText.length);
  if (restOfLine.trim() === '' && /(?<!\\)\|\s*$/.test(colText) && col > 0) col--;
  // 바깥 파이프 없는 표(`a | b`)는 첫 셀이 파이프 앞이라 -1 → 0
  const row = idx === first ? 0 : idx === first + 1 ? 0 : idx - first - 1;
  return { first, last, rows, aligns, row, col: Math.max(0, col) };
}

function moveTableCell(s: EditState, back: boolean): EditState | null {
  const { text, selStart } = s;
  const { lines, starts } = splitLines(text);
  const idx = lineIndexAt(starts, selStart);
  const t = findTableAt(lines, idx, text.slice(starts[idx], selStart));
  if (!t) return null;

  const cols = Math.max(...t.rows.map((r) => r.length), t.aligns.length);
  const rows = t.rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ''));
  let nr = t.row;
  let nc = t.col + (back ? -1 : 1);
  if (!back && nc >= cols) {
    nr++;
    nc = 0;
    if (nr >= rows.length) rows.push(Array.from({ length: cols }, () => '')); // 마지막 셀 → 새 행
  } else if (back && nc < 0) {
    if (t.row === 0) nc = 0;
    else {
      nr = t.row - 1;
      nc = cols - 1;
    }
  }

  const rendered = renderTable(rows, t.aligns);
  const from = starts[t.first];
  const to = starts[t.last] + lines[t.last].length;
  const nextText = text.slice(0, from) + rendered + text.slice(to);

  const rLines = rendered.split('\n');
  const li = nr === 0 ? 0 : nr + 1; // 구분행 건너뛰기
  const target = rLines[li];
  let idxInLine = 2;
  let seen = -1;
  for (let i = 0; i < target.length; i++) {
    if (target[i] === '|' && (i === 0 || target[i - 1] !== '\\')) {
      seen++;
      if (seen === nc) {
        idxInLine = i + 2; // "| " 뒤 = 셀 내용 시작
        break;
      }
    }
  }
  const lineOffset = rLines.slice(0, li).reduce((n, l) => n + l.length + 1, 0);
  // 커서는 셀 내용 끝 — 이어 쓰기. 오른쪽·가운데 정렬은 앞 패딩을 건너뛴다.
  const rest = target.slice(idxInLine);
  const leadPad = rows[nr][nc] === '' ? 0 : rest.length - rest.trimStart().length;
  const c = from + lineOffset + idxInLine + leadPad + rows[nr][nc].length;
  return { text: nextText, selStart: c, selEnd: c };
}

// ─── 붙여넣기 ─────────────────────────────────────────────────────

/** TSV(엑셀 등에서 복사) → 마크다운 표 텍스트. 표가 아니면 null. 첫 행이 헤더. */
export function tsvToTable(clip: string): string | null {
  if (!clip.includes('\t')) return null;
  const lines = clip.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  if (lines.length < 2) return null; // 한 줄짜리는 그냥 텍스트
  const rows = lines.map((l) => l.split('\t').map((c) => c.trim().replace(/\|/g, '\\|')));
  const cols = Math.max(...rows.map((r) => r.length));
  if (cols < 2) return null;
  return renderTable(rows, Array.from({ length: cols }, () => 'none' as Align));
}

/**
 * 붙여넣기 보조. 처리하면 새 상태, 아니면 null(기본 붙여넣기).
 *  - 스프레드시트 TSV → 마크다운 표(표가 문단에 붙지 않도록 앞에 빈 줄을 확보)
 *  - 한 줄 선택 위에 URL → `[선택](url)` 링크
 */
export function smartPaste(s: EditState, clip: string): EditState | null {
  const { text, selStart, selEnd } = s;
  const table = inCodeFence(text, selStart) ? null : tsvToTable(clip);
  if (table) {
    const ls = lineStartOf(text, selStart);
    const before = text.slice(0, selStart);
    let lead = '';
    if (selStart > ls) lead = '\n\n';
    else if (ls > 0 && text.slice(lineStartOf(text, ls - 1), ls - 1).trim() !== '') lead = '\n';
    const after = text.slice(selEnd);
    const trail = after.length > 0 && !after.startsWith('\n') ? '\n' : '';
    const insert = lead + table + trail;
    const c = before.length + lead.length + table.length;
    return { text: before + insert + after, selStart: c, selEnd: c };
  }

  const url = clip.trim();
  if (selStart !== selEnd && URL_RE.test(url)) {
    const sel = text.slice(selStart, selEnd);
    if (sel.includes('\n') || URL_RE.test(sel.trim())) return null;
    const insert = `[${sel}](${url})`;
    const c = selStart + insert.length;
    return { text: text.slice(0, selStart) + insert + text.slice(selEnd), selStart: c, selEnd: c };
  }
  return null;
}
