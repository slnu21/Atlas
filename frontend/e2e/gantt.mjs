// 간트 연결선 화면 확인 — 가짜 WBS(e2e/gantt-harness.tsx)로 간트를 띄워 스크린샷을 남긴다.
// 백엔드·사용자 데이터 불필요. 판정은 사람이 스크린샷으로(캔버스라 DOM 단언 불가) — 콘솔 오류만 자동 확인.
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort         # 별창
//   node e2e/gantt.mjs [출력폴더] [baseUrl]    # 기본 ./e2e-out, http://localhost:5174
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'e2e-out';
const base = process.argv[3] ?? 'http://localhost:5174';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = [];
// 테마는 앱 설정(localStorage)을 따르므로 기본 테마 한 장만 찍는다.
for (const theme of ['default']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 640 } });
  page.on('pageerror', (e) => errors.push(`${theme}: ${e.message}`));
  // 리소스 404 는 URL 로 판단(favicon 은 하네스에 없어 무시)
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`${theme}: ${r.status()} ${r.url()}`); });
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(`${theme}: ${m.text()}`); });
  await page.goto(`${base}/e2e/gantt.html`);
  await page.waitForSelector('canvas');
  await page.waitForTimeout(800);
  const file = path.join(out, `gantt-${theme}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log(`saved ${file}`);
  await page.close();
}
await browser.close();
if (errors.length) {
  console.log('ERRORS:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('no console errors');
