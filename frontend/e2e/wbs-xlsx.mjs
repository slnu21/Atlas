// WBS 엑셀 내보내기 확인 (이슈 #2) — 가짜 WBS(e2e/gantt-harness.tsx)로 간트를 띄우고
// "엑셀" 버튼을 눌러 받은 파일이 올바른 zip/xlsx 인지 자동으로 단언한다. 백엔드·사용자 데이터 불필요.
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort         # 별창
//   node e2e/wbs-xlsx.mjs [출력폴더] [baseUrl]  # 기본 ./e2e-out, http://localhost:5174
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const out = process.argv[2] ?? 'e2e-out';
const base = process.argv[3] ?? 'http://localhost:5174';
mkdirSync(out, { recursive: true });

/** 중앙 디렉터리를 따라 zip 을 푼다(경로 → Buffer). stored/deflate 둘 다. */
function unzip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('zip 끝 레코드 없음');
  const count = buf.readUInt16LE(eocd + 10);
  const size = buf.readUInt32LE(eocd + 12);
  let p = buf.readUInt32LE(eocd + 16);
  if (p + size !== eocd) throw new Error(`중앙 디렉터리 크기 불일치 ${size} vs ${eocd - p}`);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('중앙 디렉터리 손상');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    files.set(name, method === 0 ? raw : inflateRawSync(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = [];
const failures = [];
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) failures.push(msg); };

const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 640 } });
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`${r.status()} ${r.url()}`); });
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
await page.goto(`${base}/e2e/gantt.html`);
await page.waitForSelector('canvas');

const button = page.getByTestId('gantt-export-xlsx');
check(await button.isVisible(), '엑셀 버튼이 보인다');
const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
const name = download.suggestedFilename();
const file = path.join(out, name);
await download.saveAs(file);
console.log(`saved ${file}`);
check(/^E2E 샘플_WBS_\d{8}\.xlsx$/.test(name), `파일 이름 형식: ${name}`);

const buf = readFileSync(file);
check(buf.readUInt32LE(0) === 0x04034b50, 'zip 로컬 헤더로 시작');
const files = unzip(buf);
for (const part of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml']) {
  check(files.has(part), `파트 ${part}`);
}
const sheet = files.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? '';
for (const s of ['E2E 샘플 — WBS', '>1<', '>1.2<', '>1.9<', '설계 검토', '출시 승인', '◆', 'state="frozen"']) {
  check(sheet.includes(s), `sheet1.xml 에 "${s}"`);
}
await context.close();
await browser.close();

if (errors.length) console.log('CONSOLE ERRORS:\n' + errors.join('\n'));
if (failures.length || errors.length) process.exit(1);
console.log(`ok — ${file}`);
