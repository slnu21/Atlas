// 설정 › 업무일지 › 자동 기록 문구 — 프리셋·직접 입력 감지·검증(저장 막힘)·저장 요청 본문,
// 그리고 첫 실행 규칙(문구를 저장한 적 없고 UI 가 영어일 때만 English 를 한 번 저장).
// 실제 화면 + /api 가로채기(백엔드 불필요).
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort                  # 별창
//   node e2e/worklog-labels.mjs [출력폴더] [baseUrl]     # 기본 ./e2e-out, http://localhost:5174
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'e2e-out';
const base = process.argv[3] ?? 'http://localhost:5174';
mkdirSync(out, { recursive: true });

const KO = { started: '시작', inProgress: '진행', waiting: '대기', completed: '완료', newIssue: '신규', directionChange: '방향 전환', task: '작업', issue: '이슈', subtask: '세부', todo: 'TODO' };
const EN = { started: 'Started', inProgress: 'In progress', waiting: 'Waiting', completed: 'Done', newIssue: 'New', directionChange: 'Direction change', task: 'Task', issue: 'Issue', subtask: 'Subtask', todo: 'To-do' };

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : `  — ${detail}`}`);
};
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = [];

async function open(lang, server) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.addInitScript((l) => localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: l })), lang);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p === '/settings/worklog-labels') {
      if (req.method() === 'GET') return json({ labels: server.labels, isDefault: server.isDefault });
      if (req.method() === 'PUT') {
        const body = JSON.parse(req.postData() ?? '{}');
        server.puts.push(body);
        server.labels = body;
        server.isDefault = false;
        return json({ labels: body, isDefault: false });
      }
    }
    if (p === '/system/ping') return json({ ok: true, server: 'atlas', apiVersion: 1, version: 'test' });
    if (p.startsWith('/start-page')) return json({ myOpenItems: [], dueSoonItems: [] });
    return json(req.method() === 'GET' ? [] : {});
  });
  return page;
}

// ---- 첫 실행 규칙 ----
for (const [lang, isDefault, expectPut] of [['en', true, true], ['ko', true, false], ['en', false, false]]) {
  const server = { labels: KO, isDefault, puts: [] };
  const page = await open(lang, server);
  await page.goto(base + '/');
  await page.waitForTimeout(1500);
  const putEn = server.puts.length === 1 && JSON.stringify(server.puts[0]) === JSON.stringify(EN);
  check(`첫 실행 ${lang}·저장한 적 ${isDefault ? '없음' : '있음'} → ${expectPut ? 'English 저장' : '그대로'}`,
    expectPut ? putEn : server.puts.length === 0, JSON.stringify(server.puts));
  await page.close();
}

// ---- 설정 화면 ----
{
  const server = { labels: KO, isDefault: false, puts: [] };
  const page = await open('ko', server);
  await page.goto(base + '/settings');
  await page.getByRole('button', { name: '동작' }).first().click();
  const field = page.locator('div').filter({ has: page.getByText('자동 기록 문구', { exact: true }) }).filter({ has: page.locator('input[data-field="completed"]') }).last();
  await field.scrollIntoViewIfNeeded();
  const pressed = async () => (await field.locator('[role=group] button[aria-pressed="true"]').allInnerTexts()).join(',');
  const save = field.getByRole('button', { name: '저장', exact: true });
  const preview = field.getByTestId('worklog-labels-preview');

  check('불러온 값 = 한국어 프리셋 표시', (await pressed()) === '한국어', await pressed());
  check('변경 없으면 저장 비활성', await save.isDisabled());

  await field.getByRole('button', { name: 'English', exact: true }).click();
  check('English 프리셋 → 칸이 채워짐', (await field.locator('input[data-field="completed"]').inputValue()) === 'Done');
  check('미리보기 반영', (await preview.innerText()).includes('[Done] (Task)'));

  await field.locator('input[data-field="completed"]').fill('Finished');
  check('한 칸 고치면 직접 입력', (await pressed()) === '직접 입력', await pressed());

  await field.locator('input[data-field="task"]').fill('(Task)');
  check('괄호 → 안내', (await field.getByRole('alert').innerText()).includes('[ ] ( )'));
  check('괄호 → 저장 비활성', await save.isDisabled());
  check('괄호 → 칸에 aria-invalid', (await field.locator('input[data-field="task"]').getAttribute('aria-invalid')) === 'true');
  await field.locator('input[data-field="task"]').fill('   ');
  check('빈 칸 → 안내', (await field.getByRole('alert').innerText()).includes('비어 있는'));

  await field.locator('input[data-field="task"]').fill('  Task  ');
  await page.screenshot({ path: path.join(out, 'worklog-labels-ko-custom.png'), fullPage: true });
  await save.click();
  await page.waitForTimeout(400);
  const body = server.puts[0] ?? {};
  check('저장 요청 1건 · 공백 걷음 · 고친 값', server.puts.length === 1 && body.task === 'Task' && body.completed === 'Finished' && body.started === 'Started', JSON.stringify(server.puts));
  check('저장 후 다시 비활성', await save.isDisabled());

  await field.getByRole('button', { name: '한국어', exact: true }).click();
  await field.getByRole('button', { name: '되돌리기', exact: true }).click();
  check('되돌리기 → 저장된 값으로', (await field.locator('input[data-field="completed"]').inputValue()) === 'Finished');
  await page.close();
}

check('콘솔 pageerror 없음', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(failed ? `\n${failed} FAILED` : `\nALL ${results.length} PASSED`);
process.exit(failed ? 1 : 0);
