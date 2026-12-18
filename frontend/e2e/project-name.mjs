// 새 프로젝트 창 — 첫 포커스가 필수 칸인 프로젝트명이고(구분 콤보 목록이 이름 칸을 덮지 않음),
// 이름 없이는 저장·템플릿에서 시작이 나가지 않는다. 실제 ProjectList 화면 + /api 가로채기(백엔드 불필요).
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort                 # 별창
//   node e2e/project-name.mjs [출력폴더] [baseUrl]     # 기본 ./e2e-out, http://localhost:5174
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'e2e-out';
const base = process.argv[3] ?? 'http://localhost:5174';
mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : `  — ${detail}`}`);
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = [];

for (const lang of ['ko', 'en']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  await page.addInitScript((l) => localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: l })), lang);
  page.on('pageerror', (e) => errors.push(e.message));
  const posts = [];
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'POST' && p === '/projects') {
      const body = JSON.parse(req.postData() ?? '{}');
      posts.push(body);
      return json({ id: 9, folderPath: '', gitRepoPath: '', createdAt: '2026-01-01T00:00:00', updatedAt: '2026-01-01T00:00:00', ...body }, 201);
    }
    if (p.startsWith('/start-page')) return json({ myOpenItems: [], dueSoonItems: [] });
    return json(req.method() === 'GET' ? [] : {});
  });

  await page.goto(base + '/');
  const newBtn = page.getByRole('button', { name: lang === 'ko' ? '새 프로젝트' : 'New project', exact: true });
  await newBtn.click();
  const dlg = page.locator('[role=dialog]').last();
  await dlg.waitFor();
  await page.waitForTimeout(300); // Modal 초기 포커스는 rAF 뒤

  const nameInput = dlg.locator('input[aria-required="true"]');
  check(`${lang}: 창을 열면 프로젝트명 칸에 포커스`, await nameInput.evaluate((el) => el === document.activeElement));
  check(`${lang}: 구분 콤보 목록이 열려 있지 않다`, (await page.locator('[role=listbox]').count()) === 0);

  // 유형 카드(일정형/상시형) — 설명 길이가 달라도 제목이 카드 위쪽에 같은 높이로 붙는다(세로 가운데 정렬 아님)
  const titleGaps = await dlg.locator('[role=radiogroup] [role=radio]').evaluateAll((cards) =>
    cards.map((c) => Math.round(c.firstElementChild.getBoundingClientRect().top - c.getBoundingClientRect().top)));
  check(`${lang}: 유형 카드 제목이 위쪽 정렬`, titleGaps.length === 2 && titleGaps.every((g) => g === titleGaps[0] && g <= 10), JSON.stringify(titleGaps));
  await dlg.locator('[role=radiogroup]').screenshot({ path: path.join(out, `project-kind-${lang}.png`) });

  // 이름 없이 저장 → 요청이 나가지 않고 안내 + 이름 칸으로 포커스
  await dlg.locator('input').first().focus(); // 다른 칸으로 옮겨 둔다
  await dlg.getByRole('button', { name: lang === 'ko' ? '저장' : 'Save', exact: true }).click();
  await page.waitForTimeout(200);
  const msg = lang === 'ko' ? '프로젝트명을 입력하세요.' : 'Enter a project name.';
  check(`${lang}: 빈 이름 저장 → 요청 없음`, posts.length === 0, `posts=${posts.length}`);
  check(`${lang}: 빈 이름 저장 → 안내 문구`, (await dlg.getByText(msg).count()) === 1);
  check(`${lang}: 빈 이름 저장 → 이름 칸으로 포커스`, await nameInput.evaluate((el) => el === document.activeElement));
  check(`${lang}: aria-invalid`, (await nameInput.getAttribute('aria-invalid')) === 'true');

  // 공백만 → 템플릿에서 시작도 막힘
  await nameInput.fill('   ');
  await dlg.getByRole('button', { name: lang === 'ko' ? '템플릿에서 시작' : 'Start from template', exact: true }).click();
  await page.waitForTimeout(200);
  check(`${lang}: 공백 이름 → 템플릿에서 시작도 요청 없음`, posts.length === 0, `posts=${posts.length}`);
  await page.screenshot({ path: path.join(out, `project-name-${lang}-blocked.png`) });

  // 이름을 넣으면 저장된다
  await nameInput.fill(lang === 'ko' ? '독서 기록 앱' : 'Reading Log');
  check(`${lang}: 안내 문구가 사라진다`, (await dlg.getByText(msg).count()) === 0);
  await dlg.getByRole('button', { name: lang === 'ko' ? '저장' : 'Save', exact: true }).click();
  await page.waitForTimeout(400);
  check(`${lang}: 이름을 넣으면 저장 요청`, posts.length === 1 && posts[0].name === (lang === 'ko' ? '독서 기록 앱' : 'Reading Log'), JSON.stringify(posts));
  await page.close();
}

check('콘솔 pageerror 없음', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(failed ? `\n${failed} FAILED` : `\nALL ${results.length} PASSED`);
process.exit(failed ? 1 : 0);
