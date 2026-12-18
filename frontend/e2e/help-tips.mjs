// 설명 문구 → '?' 도움말(InfoTip). 화면에 펼쳐 두던 설명이 접혀 있고, ? 에 마우스·키보드 포커스를 주면
// 말풍선이 창 안에 뜨며(오른쪽·아래 끝에서도), 모달 위에도 보인다. 실제 화면 + /api 가로채기(백엔드 불필요).
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort                 # 별창
//   node e2e/help-tips.mjs [출력폴더] [baseUrl]        # 기본 ./e2e-out, http://localhost:5174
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

const LABELS = { started: '시작', inProgress: '진행', waiting: '대기', completed: '완료', newIssue: '신규', directionChange: '방향 전환', task: '작업', issue: '이슈', subtask: '세부', todo: 'TODO' };
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const errors = [];

/** 말풍선이 떠 있고 창 안에 들어오는지 — 열린 말풍선의 경계 상자를 돌려준다 */
async function tipBox(page) {
  const tip = page.locator('[role=tooltip]');
  await tip.waitFor({ state: 'visible', timeout: 2000 });
  return tip.boundingBox();
}
const inside = (b, vw, vh) => b && b.x >= 0 && b.y >= 0 && b.x + b.width <= vw && b.y + b.height <= vh;

for (const lang of ['ko', 'en']) {
  const vw = 1280, vh = 820;
  const page = await browser.newPage({ viewport: { width: vw, height: vh } });
  await page.addInitScript((l) => localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: l })), lang);
  page.on('pageerror', (e) => errors.push(`${lang}: ${e.message}`));
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (p === '/settings/worklog-labels') return json({ labels: LABELS, isDefault: true });
    if (p.startsWith('/start-page')) return json({ myOpenItems: [], dueSoonItems: [] });
    return json(req.method() === 'GET' ? [] : {});
  });

  // ── 설정 › 기본 동작: 입력 칸 아래 설명이 사라지고 라벨 옆 ? 로
  await page.goto(base + '/settings');
  await page.getByRole('button', { name: lang === 'ko' ? '동작' : 'Behavior', exact: true }).first().click().catch(() => {});
  await page.waitForTimeout(300);
  const langHint = lang === 'ko' ? '메뉴·버튼 등 화면 텍스트의 표시 언어입니다.' : null;
  if (langHint) check(`${lang}: 설정 — 언어 설명이 펼쳐져 있지 않다`, (await page.getByText(langHint, { exact: true }).count()) === 0);
  const helps = page.getByRole('button', { name: lang === 'ko' ? '도움말' : 'Help' });
  const nHelp = await helps.count();
  check(`${lang}: 설정 — ? 아이콘이 여럿 있다`, nHelp >= 5, `count=${nHelp}`);

  // 마우스를 올리면 말풍선, 떼면 닫힘
  await helps.first().hover();
  const b1 = await tipBox(page);
  check(`${lang}: hover → 말풍선이 창 안에`, inside(b1, vw, vh), JSON.stringify(b1));
  await page.mouse.move(5, 5);
  await page.waitForTimeout(100);
  check(`${lang}: 마우스를 떼면 닫힘`, (await page.locator('[role=tooltip]').count()) === 0);

  // 키보드 포커스로도 열리고 Esc 로 닫힘, 열린 동안 aria-describedby 연결
  await helps.nth(1).focus();
  await tipBox(page);
  const described = await helps.nth(1).getAttribute('aria-describedby');
  const tipId = await page.locator('[role=tooltip]').getAttribute('id');
  check(`${lang}: focus → 말풍선 + aria-describedby`, !!described && described === tipId, `${described} vs ${tipId}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check(`${lang}: Esc → 닫힘`, (await page.locator('[role=tooltip]').count()) === 0);
  await page.screenshot({ path: path.join(out, `settings-${lang}.png`), fullPage: false });

  // 창 오른쪽 끝 — 좁은 창에서 가장 오른쪽 ? 의 말풍선도 창 안으로 당겨진다
  await page.setViewportSize({ width: 700, height: vh });
  await page.waitForTimeout(200);
  const xs = await helps.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y })));
  const idx = xs.reduce((best, r, i) => (r.y > 0 && r.y < vh - 40 && r.x > (xs[best]?.x ?? -1) ? i : best), 0);
  await helps.nth(idx).hover();
  const bR = await tipBox(page);
  check(`${lang}: 좁은 창 가장 오른쪽 ? → 말풍선이 창 안`, inside(bR, 700, vh), JSON.stringify({ icon: xs[idx], tip: bR }));
  await page.mouse.move(5, 5);
  await page.setViewportSize({ width: vw, height: vh });

  // ── 모달 안: 새 프로젝트 창의 '실제 완료일' ? → 말풍선이 모달 위에 보인다(가려지지 않음)
  await page.goto(base + '/');
  await page.getByRole('button', { name: lang === 'ko' ? '새 프로젝트' : 'New project', exact: true }).click();
  const dlg = page.locator('[role=dialog]').last();
  await dlg.waitFor();
  const completedHint = lang === 'ko' ? '완료(Done) 처리 시 자동 기록됩니다.' : null;
  if (completedHint) check(`${lang}: 프로젝트 창 — 완료일 설명이 펼쳐져 있지 않다`, (await dlg.getByText(completedHint).count()) === 0);
  const dHelp = dlg.getByRole('button', { name: lang === 'ko' ? '도움말' : 'Help' }).first();
  await dHelp.hover();
  const bM = await tipBox(page);
  // 말풍선은 pointer-events:none 이라 elementFromPoint 가 건너뛴다 — 판정하는 동안만 잠시 켠다
  const topEl = await page.evaluate(({ x, y }) => {
    const tip = document.querySelector('[role=tooltip]');
    tip.style.pointerEvents = 'auto';
    const hit = document.elementFromPoint(x, y)?.closest('[role=tooltip]') === tip;
    tip.style.pointerEvents = '';
    return hit;
  }, { x: bM.x + bM.width / 2, y: bM.y + bM.height / 2 });
  check(`${lang}: 모달 안 ? → 말풍선이 맨 위에 보인다`, topEl && inside(bM, vw, vh), JSON.stringify(bM));
  await page.screenshot({ path: path.join(out, `project-form-tip-${lang}.png`) });
  await page.close();
}

check('콘솔 pageerror 없음', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(failed ? `\n${failed} FAILED` : `\nALL ${results.length} PASSED`);
process.exit(failed ? 1 : 0);
