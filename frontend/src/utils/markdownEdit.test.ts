import { describe, expect, it } from 'vitest';
import { continueMarkup, indentOrCell, renderTable, smartPaste, strWidth, tsvToTable, type EditState } from './markdownEdit';
import { diffRange } from './markdownTextarea';

// 표기: ‸ = 커서, ⟦…⟧ = 선택 영역
function st(s: string): EditState {
  const caret = s.indexOf('‸');
  if (caret >= 0) {
    const text = s.replace('‸', '');
    return { text, selStart: caret, selEnd: caret };
  }
  const a = s.indexOf('⟦');
  const b = s.indexOf('⟧');
  const text = s.replace('⟦', '').replace('⟧', '');
  return { text, selStart: a, selEnd: b - 1 };
}
function show(r: EditState | null): string | null {
  if (!r) return null;
  if (r.selStart === r.selEnd) return r.text.slice(0, r.selStart) + '‸' + r.text.slice(r.selStart);
  return r.text.slice(0, r.selStart) + '⟦' + r.text.slice(r.selStart, r.selEnd) + '⟧' + r.text.slice(r.selEnd);
}
const enter = (s: string) => show(continueMarkup(st(s)));
const tab = (s: string) => show(indentOrCell(st(s), false));
const untab = (s: string) => show(indentOrCell(st(s), true));

describe('Enter — 목록 이어쓰기', () => {
  it('글머리 항목 끝에서 다음 항목', () => {
    expect(enter('- 사과‸')).toBe('- 사과\n- ‸');
    expect(enter('* a‸')).toBe('* a\n* ‸');
  });
  it('번호는 +1, 구분자 유지', () => {
    expect(enter('1. a‸')).toBe('1. a\n2. ‸');
    expect(enter('3) a‸')).toBe('3) a\n4) ‸');
  });
  it('체크박스는 새 항목에서 빈 칸', () => {
    expect(enter('- [x] 끝남‸')).toBe('- [x] 끝남\n- [ ] ‸');
  });
  it('들여쓴 항목은 같은 깊이로', () => {
    expect(enter('- a\n  - b‸')).toBe('- a\n  - b\n  - ‸');
  });
  it('항목 중간에서 누르면 뒷부분이 새 항목으로', () => {
    expect(enter('- 사과 배‸')).toBe('- 사과 배\n- ‸');
    expect(enter('- 사과 ‸배')).toBe('- 사과 \n- ‸배');
  });
  it('뒤따르는 번호를 다시 매긴다', () => {
    expect(enter('1. a‸\n2. b\n3. c')).toBe('1. a\n2. ‸\n3. b\n4. c');
  });
  it('하위 내용은 건너뛰고 같은 깊이만 다시 매긴다', () => {
    expect(enter('1. a‸\n2. b\n   - x\n3. c')).toBe('1. a\n2. ‸\n3. b\n   - x\n4. c');
  });
  it('1. 1. 1. 처럼 같은 번호를 쓰는 목록은 그 방식을 따른다', () => {
    expect(enter('1. a‸\n1. b')).toBe('1. a\n1. ‸\n1. b');
  });
  it('최상위 빈 항목에서 Enter → 마커 지우고 목록 종료', () => {
    expect(enter('- a\n- ‸')).toBe('- a\n‸');
    expect(enter('1. a\n2. ‸')).toBe('1. a\n‸');
  });
  it('중첩 빈 항목에서 Enter → 한 단계 내어쓰기', () => {
    expect(enter('- a\n  - ‸')).toBe('- a\n- ‸');
    expect(enter('1. a\n   - ‸')).toBe('1. a\n2. ‸');
  });
  it('마커 안쪽·선택 중·목록 아님이면 처리하지 않음', () => {
    expect(enter('‸- a')).toBeNull();
    expect(enter('⟦- a⟧')).toBeNull();
    expect(enter('그냥 문장‸')).toBeNull();
  });
  it('코드 펜스 안에서는 처리하지 않음', () => {
    expect(enter('```\n- a‸')).toBeNull();
    expect(enter('```\nx\n```\n- a‸')).toBe('```\nx\n```\n- a\n- ‸');
  });
  it('인용 이어쓰기와 빈 인용에서 종료', () => {
    expect(enter('> 인용‸')).toBe('> 인용\n> ‸');
    expect(enter('> a\n> ‸')).toBe('> a\n‸');
  });
});

describe('Tab / Shift+Tab', () => {
  it('일반 줄: Tab 은 공백 2칸, Shift+Tab 은 줄 앞 공백 제거', () => {
    expect(tab('ab‸c')).toBe('ab  ‸c');
    expect(untab('  ab‸c')).toBe('ab‸c');
    expect(untab('ab‸c')).toBe('ab‸c');
  });
  it('선택이 있으면 선택 내용을 지우지 않고 그 줄을 들여쓴다 (기존 버그)', () => {
    expect(tab('a ⟦bc⟧ d')).toBe('  a ⟦bc⟧ d');
  });
  it('여러 줄 선택: 모든 줄 들여쓰기 / 내어쓰기, 빈 줄은 그대로', () => {
    expect(tab('⟦a\n\nb⟧')).toBe('⟦  a\n\n  b⟧');
    expect(untab('⟦  a\n b\nc⟧')).toBe('⟦a\nb\nc⟧');
  });
  it('선택 끝이 줄 맨 앞이면 그 줄은 제외', () => {
    expect(tab('⟦a\n⟧b')).toBe('⟦  a\n⟧b');
  });
  it('글머리 항목: 커서 위치와 상관없이 항목을 중첩', () => {
    expect(tab('- a\n- b‸')).toBe('- a\n  - b‸');
    expect(tab('- a\n- ‸')).toBe('- a\n  - ‸');
  });
  it('번호 항목: 부모 마커 폭만큼 들여쓰고 번호는 1 부터', () => {
    expect(tab('1. a\n2. b‸')).toBe('1. a\n   1. b‸');
  });
  it('Shift+Tab: 부모 깊이로 내어쓰고 번호를 잇는다', () => {
    expect(untab('1. a\n   1. b‸')).toBe('1. a\n2. b‸');
    expect(untab('- a\n  - b‸')).toBe('- a\n- b‸');
  });
  it('체크박스 상태는 들여쓰기 이동에서 보존', () => {
    expect(tab('- [ ] a\n- [x] b‸')).toBe('- [ ] a\n  - [x] b‸');
  });
  it('최상위 항목 Shift+Tab 은 변화 없음', () => {
    expect(untab('- a‸')).toBe('- a‸');
  });
});

describe('표', () => {
  it('Tab: 다음 셀로 이동하며 파이프 정렬', () => {
    expect(tab('|이름|값|\n|-|-|\n|a‸|1|')).toBe('| 이름 | 값  |\n| ---- | --- |\n| a    | 1‸   |');
  });
  it('닫는 파이프 뒤의 커서는 그 앞 칸 — 막 친 행에서 Tab 은 다음 칸으로', () => {
    expect(tab('|이름|값|\n|-|-|\n|a|‸')).toBe('| 이름 | 값  |\n| ---- | --- |\n| a    | ‸    |');
    expect(tab('| a | b |\n|---|---|\n| 1 | 2 |‸')).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| ‸    |     |');
  });
  it('마지막 셀 Tab → 새 행', () => {
    expect(tab('| a | b |\n|---|---|\n| 1 | 2‸ |')).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| ‸    |     |');
  });
  it('Shift+Tab: 이전 셀로, 행 첫 셀이면 윗행 마지막 셀', () => {
    expect(untab('| a | b |\n|---|---|\n| 1 | 2‸ |')).toBe('| a   | b   |\n| --- | --- |\n| 1‸   | 2   |');
    expect(untab('| a | b |\n|---|---|\n| 1‸ | 2 |')).toBe('| a   | b‸   |\n| --- | --- |\n| 1   | 2   |');
  });
  it('정렬 지정 유지, 한글은 두 칸으로 계산', () => {
    expect(renderTable([['가', 'b'], ['x', 'yy']], ['right', 'center'])).toBe('|  가 |  b  |\n| --: | :-: |\n|   x | yy  |');
    expect(strWidth('한a')).toBe(3);
  });
  it('구분행이 없으면 표가 아니다 → 일반 Tab', () => {
    expect(tab('a | b‸')).toBe('a | b  ‸');
  });
});

describe('붙여넣기', () => {
  it('엑셀 TSV → 표', () => {
    expect(tsvToTable('이름\t값\r\na\t1\r\n')).toBe('| 이름 | 값  |\n| ---- | --- |\n| a    | 1   |');
    expect(tsvToTable('한 줄\t뿐')).toBeNull();
    expect(tsvToTable('탭 없음\n둘째 줄')).toBeNull();
  });
  it('문단 뒤에 붙이면 표 앞에 빈 줄을 확보', () => {
    expect(show(smartPaste(st('문장‸'), 'a\tb\n1\t2'))).toBe('문장\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |‸');
    expect(show(smartPaste(st('문장\n‸'), 'a\tb\n1\t2'))).toBe('문장\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |‸');
  });
  it('셀 안의 | 는 이스케이프', () => {
    expect(tsvToTable('a|b\tc\n1\t2')).toContain('a\\|b');
  });
  it('선택 위에 URL → 링크, 선택 없으면 기본 붙여넣기', () => {
    expect(show(smartPaste(st('문서 ⟦여기⟧ 참고'), 'https://example.com/x'))).toBe('문서 [여기](https://example.com/x)‸ 참고');
    expect(smartPaste(st('문서‸'), 'https://example.com')).toBeNull();
    expect(smartPaste(st('⟦a\nb⟧'), 'https://example.com')).toBeNull();
    expect(smartPaste(st('⟦글⟧'), '그냥 텍스트')).toBeNull();
  });
});

describe('diffRange — 최소 교체 구간', () => {
  it('공통 앞뒤를 걷어 낸다', () => {
    expect(diffRange('- a\n', '- a\n- ')).toEqual({ from: 4, to: 4, insert: '- ' });
    expect(diffRange('  a', 'a')).toEqual({ from: 0, to: 2, insert: '' });
    expect(diffRange('abc', 'abc')).toEqual({ from: 3, to: 3, insert: '' });
  });
});
