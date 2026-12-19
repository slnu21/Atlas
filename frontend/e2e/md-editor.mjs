// 마크다운 textarea 편집 보조의 브라우저 통합 확인 — 실제 키 입력·Ctrl+Z·IME·붙여넣기.
// 백엔드·사용자 데이터 없이 e2e/md-editor.html(편집 핸들러만 붙인 textarea)을 쓴다.
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort     # 별창
//   node e2e/md-editor.mjs [출력폴더] [baseUrl]   # 다른 e2e 와 같은 인자 순서. 출력폴더는 안 쓴다(스크린샷 없음).
//                                                 # 기본 http://localhost:5174. 예전처럼 URL 하나만 줘도 된다.
import { chromium } from 'playwright';

const urlArg = process.argv.slice(2).find((a) => /^https?:\/\//.test(a));
const base = urlArg ?? 'http://localhost:5174';

const results = [];
const check = (name, got, want) => {
  const ok = got === want;
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`}`);
};

// 시스템 Edge(WebView2 와 같은 엔진) — 별도 브라우저 다운로드 불필요
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
await page.goto(`${base}/e2e/md-editor.html`);
const ta = page.locator('#ta');
const val = () => ta.inputValue();
const reactState = () => page.evaluate(() => window.__state);
const reset = async () => { await ta.fill(''); await ta.focus(); };

// 1. 목록 이어쓰기 + React 상태 동기화
await reset();
await page.keyboard.type('- 사과');
await page.keyboard.press('Enter');
await page.keyboard.type('배');
check('Enter 목록 이어쓰기', await val(), '- 사과\n- 배');
check('React 상태 동기화', await reactState(), '- 사과\n- 배');

// 2. Ctrl+Z 가 이어쓰기를 되돌린다
await page.keyboard.press('Control+z'); // '배' 취소
await page.keyboard.press('Control+z'); // 이어쓰기 취소
check('Ctrl+Z 로 이어쓰기 취소', await val(), '- 사과');

// 3. 빈 항목 Enter → 목록 종료
await reset();
await page.keyboard.type('1. a');
await page.keyboard.press('Enter');
await page.keyboard.press('Enter');
await page.keyboard.type('끝');
check('빈 항목 Enter 로 목록 종료', await val(), '1. a\n끝');

// 4. Tab 중첩 / Shift+Tab 해제
await reset();
await page.keyboard.type('- a');
await page.keyboard.press('Enter');
await page.keyboard.type('b');
await page.keyboard.press('Tab');
check('Tab 으로 항목 중첩', await val(), '- a\n  - b');
await page.keyboard.press('Shift+Tab');
check('Shift+Tab 으로 해제', await val(), '- a\n- b');

// 5. 선택 + Tab 은 내용을 지우지 않는다 (기존 버그)
await reset();
await page.keyboard.type('첫 줄\n둘째 줄');
await ta.evaluate((el) => el.setSelectionRange(0, el.value.length));
await page.keyboard.press('Tab');
check('여러 줄 선택 Tab', await val(), '  첫 줄\n  둘째 줄');
await page.keyboard.press('Control+z');
check('Ctrl+Z 로 들여쓰기 취소', await val(), '첫 줄\n둘째 줄');

// 6. 표 Tab 이동 + 정렬
await reset();
await page.keyboard.type('|이름|값|');
await page.keyboard.press('Shift+Enter');
await page.keyboard.type('|-|-|');
await page.keyboard.press('Shift+Enter');
await page.keyboard.type('|a|');
await page.keyboard.press('Tab');
await page.keyboard.type('1');
// 입력 중엔 정렬하지 않고(칸 안에 글자만 들어감), 다음 Tab 에서 정렬된다
check('표 Tab 으로 다음 칸 이동', await val(), '| 이름 | 값  |\n| ---- | --- |\n| a    | 1    |');
await page.keyboard.press('Tab');
check('다음 Tab 에서 정렬 + 새 행', await val(), '| 이름 | 값  |\n| ---- | --- |\n| a    | 1   |\n|      |     |');

// 7. IME 조합 중 Enter 는 건드리지 않는다 (조합 이벤트 흉내)
await reset();
await page.keyboard.type('- 가');
const handled = await ta.evaluate((el) => {
  const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true });
  el.dispatchEvent(ev);
  return ev.defaultPrevented;
});
check('IME 조합 중 Enter 무시', handled, false);

// 8. 붙여넣기: TSV → 표, URL → 링크
await reset();
await ta.evaluate((el) => {
  const dt = new DataTransfer();
  dt.setData('text/plain', '이름\t값\na\t1');
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
});
check('TSV 붙여넣기 → 표', await val(), '| 이름 | 값  |\n| ---- | --- |\n| a    | 1   |');
await reset();
await page.keyboard.type('여기 참고');
await ta.evaluate((el) => {
  el.setSelectionRange(0, 2);
  const dt = new DataTransfer();
  dt.setData('text/plain', 'https://example.com');
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
});
check('URL 붙여넣기 → 링크', await val(), '[여기](https://example.com) 참고');

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
