import type { ClipboardEvent, KeyboardEvent } from 'react';
import { continueMarkup, indentOrCell, smartPaste, type EditState } from './markdownEdit';

/**
 * 마크다운 textarea 에 편집 보조를 붙이는 핸들러 묶음.
 *
 *   <textarea value={v} onChange={(e) => setV(e.target.value)} {...markdownEditHandlers(setV)} />
 *
 * - Enter: 목록·인용 이어쓰기 (Shift+Enter 는 그냥 줄바꿈)
 * - Tab / Shift+Tab: 표 셀 이동 → 선택 줄 들여쓰기 → 목록 중첩 → 공백 2칸
 * - 붙여넣기: 엑셀 TSV → 표, 선택 위 URL → 링크
 *
 * 값 반영은 `execCommand('insertText')` 로 한다 — 브라우저 실행 취소 기록을 타므로 Ctrl+Z 가 그대로
 * 동작하고, 입력 이벤트가 나가 기존 onChange 가 상태를 갱신한다. 지원되지 않는 환경에서만 setValue 로
 * 직접 넣는다(이때는 Ctrl+Z 가 이 편집을 되돌리지 못한다).
 */
export function markdownEditHandlers(setValue: (next: string) => void) {
  return {
    onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => {
      // 한글 등 IME 조합 중 Enter 는 조합 확정용 — 건드리면 마지막 글자가 깨진다.
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const ta = e.currentTarget;
      let next: EditState | null = null;
      if (e.key === 'Tab') next = indentOrCell(stateOf(ta), e.shiftKey);
      else if (e.key === 'Enter' && !e.shiftKey) next = continueMarkup(stateOf(ta));
      if (!next) return;
      e.preventDefault();
      applyEdit(ta, next, setValue);
    },
    onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const clip = e.clipboardData.getData('text/plain');
      if (!clip) return;
      const ta = e.currentTarget;
      const next = smartPaste(stateOf(ta), clip);
      if (!next) return;
      e.preventDefault();
      applyEdit(ta, next, setValue);
    },
  };
}

function stateOf(ta: HTMLTextAreaElement): EditState {
  return { text: ta.value, selStart: ta.selectionStart, selEnd: ta.selectionEnd };
}

/** 바뀐 구간만 골라 insertText 로 교체하고 선택을 맞춘다. */
export function applyEdit(ta: HTMLTextAreaElement, next: EditState, setValue: (v: string) => void): void {
  const prev = ta.value;
  if (prev !== next.text) {
    const { from, to, insert } = diffRange(prev, next.text);
    ta.setSelectionRange(from, to);
    let ok: boolean;
    try {
      ok = insert === ''
        ? document.execCommand('delete', false)
        : document.execCommand('insertText', false, insert);
    } catch {
      ok = false;
    }
    if (!ok || ta.value !== next.text) {
      setValue(next.text);
      requestAnimationFrame(() => ta.setSelectionRange(next.selStart, next.selEnd));
      return;
    }
  }
  ta.setSelectionRange(next.selStart, next.selEnd);
}

/** 두 문자열의 공통 앞·뒤를 걷어 낸 최소 교체 구간. */
export function diffRange(prev: string, next: string): { from: number; to: number; insert: string } {
  let a = 0;
  const max = Math.min(prev.length, next.length);
  while (a < max && prev[a] === next[a]) a++;
  let b = 0;
  while (b < max - a && prev[prev.length - 1 - b] === next[next.length - 1 - b]) b++;
  return { from: a, to: prev.length - b, insert: next.slice(a, next.length - b) };
}
