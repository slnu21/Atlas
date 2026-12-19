// 대시보드 프로젝트 시계(일정형 상단 히어로) — 실제 Dashboard 화면을 띄우고 /api 는 playwright 로 가로채 가짜 응답을 준다
// (백엔드·사용자 데이터 불필요). 날짜는 오늘 기준 상대값이라 언제 돌려도 같은 모양이다.
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort                    # 별창
//   node e2e/dashboard-clock.mjs [출력폴더] [baseUrl]     # 기본 ./e2e-out, http://localhost:5174
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'e2e-out';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5174';
mkdirSync(out, { recursive: true });

const iso = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
const at = (offset) => `${iso(offset)}T00:00:00`;

const project = {
  id: 1, name: '독서 기록 앱', category: '과제', description: '', goal: '첫 릴리스', status: 'InProgress', kind: 'Scheduled',
  participants: '', deliverables: '', relatedLinks: '', folderPath: '', gitRepoPath: '',
  startDate: at(-40), endDate: at(40), createdAt: at(-40), updatedAt: at(-1),
};
let seq = 0;
const w = (id, name, extra = {}, children = []) => ({
  id, projectId: 1, name, assignee: '', status: 'Planned', kind: 'Task', isMilestone: false, importance: 2, notes: '',
  createdAt: at(-40), updatedAt: at(-1), sortOrder: seq++, children, ...extra,
});
const wbs = [
  w(1, '기획', { kind: 'Group' }, [
    w(11, '요구사항', { startDate: at(-40), endDate: at(-30), status: 'Done', estimateHours: 16 }),
    w(12, '화면 흐름', { startDate: at(-35), endDate: at(-25), status: 'Done', estimateHours: 16 }),
    w(13, '범위 확정', { startDate: at(-24), endDate: at(-24), status: 'Done', isMilestone: true }),
  ]),
  w(2, '개발', { kind: 'Group' }, [
    w(21, '로그인', { startDate: at(-20), endDate: at(-5), status: 'InProgress', estimateHours: 16 }),   // 지연
    w(22, '검색', { startDate: at(-10), endDate: at(4), status: 'InProgress', estimateHours: 16 }),     // 임박
    w(23, '통계', { startDate: at(5), endDate: at(25), status: 'Planned', estimateHours: 16 }),
    w(24, '날짜 없는 작업', { status: 'Planned' }),
  ]),
];
const dashboard = {
  project, upcomingMilestones: [], recentChanges: [], recentMeetings: [], recentDevInfo: [], recentIssues: [],
  thisWeekWorkLog: { projectId: 1, projectName: project.name, days: [
    { date: iso(-4), done: '- x', plan: '', issues: '' }, { date: iso(-3), done: '', plan: '', issues: '' },
    { date: iso(-2), done: '- y', plan: '', issues: '' }, { date: iso(-1), done: '', plan: '- z', issues: '' }, { date: iso(0), done: '', plan: '', issues: '' }] },
  riskSignals: { overdueWbs: [wbs[1].children[0]], dueSoonWbs: [wbs[1].children[1]], highPriorityOpenIssues: [] },
};
const meetings = [{ id: 7, projectId: 1, date: iso(-24), topic: '범위 확정 회의', category: 'Regular', attendees: '', decisions: '', discussion: '',
  actionItems: JSON.stringify([{ id: 'a', content: '로그인 범위', promotedWbsItemId: 21 }]), createdAt: at(-24), updatedAt: at(-24) }];
const decisions = [
  { id: 31, projectId: 1, title: '소셜 로그인만', status: 'Accepted', decidedDate: iso(-18), createdAt: at(-18), fromChangeLogId: null,
    wbsItems: [{ id: 21, title: '로그인', status: null }, { id: 22, title: '검색', status: null }], issues: [], devInfoItems: [] },
];
const changes = [{ id: 41, projectId: 1, date: iso(-8), content: '## 검색은 서버에서\n본문', impact: 'Medium', relatedDocLinks: '', sourceWbsItemId: 22,
  createdBy: '', updatedBy: '', createdAt: at(-8), updatedAt: at(-8) }];
const issues = [
  { id: 1, projectId: 1, title: 'a', status: 'Open', priority: 'High' }, { id: 2, projectId: 1, title: 'b', status: 'InProgress', priority: 'Low' },
  { id: 3, projectId: 1, title: 'c', status: 'Resolved', priority: 'High' },
];

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : `  — ${detail}`}`);
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.addInitScript(() => {
  if (!localStorage.getItem('pm-hub-settings')) localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: 'ko' }));
});
const errors = [];
// 경로가 /api/ 로 시작하는 요청만 — glob '**/api/**' 는 Vite 가 서빙하는 소스 모듈 /src/api/*.ts 까지 잡는다.
await context.route((u) => u.pathname.startsWith('/api/'), async (route) => {
  const req = route.request();
  const p = new URL(req.url()).pathname.replace(/^\/api/, '');
  const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  if (p === '/projects') return json([project]);
  if (p === '/projects/1') return json(project);
  if (p === '/projects/1/dashboard') return json(dashboard);
  if (p === '/projects/1/wbs') return json(wbs);
  if (p === '/projects/1/meetings') return json(meetings);
  if (p === '/projects/1/decisions') return json(decisions);
  if (p === '/projects/1/changelogs') return json(changes);
  if (p === '/projects/1/issues') return json(issues);
  if (p.startsWith('/start-page')) return json({ myOpenItems: [], dueSoonItems: [] });
  return json(req.method() === 'GET' ? [] : {});
});
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message + ' @' + page.url() + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));

await page.goto(`${base}/projects/1/dashboard`);
const svg = page.locator('svg[role="img"][aria-label^="프로젝트 시계"]');
await svg.waitFor({ timeout: 15000 });
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(out, 'dashboard-clock.png') });

const taskEls = svg.locator('g[style*="cursor: pointer"], path[style*="cursor: pointer"]:not([role])');
check('작업 6개(호 5 + 마일스톤 1) — 날짜 없는 작업 제외', await taskEls.count() === 6, String(await taskEls.count()));
check('날짜 없는 작업 안내', await page.locator('text=날짜 없는 작업 1건은 시계에서 빠졌습니다').count() === 1);
check('표식: 회의록 1·결정 1·방향 전환 1',
  await svg.locator('[aria-label^="회의록 · "]').count() === 1 && await svg.locator('[aria-label^="결정 · "]').count() === 1
  && await svg.locator('[aria-label^="방향 전환 · "]').count() === 1);

// 진척률: 완료 공수 (2+2) / (2·5 + 날짜 없는 작업 1) = 36%  — 날짜 없는 작업도 진척에는 들어간다(가중치 1)
const kpi = (label) => page.locator('div.rounded-lg.border.bg-surface-2', { hasText: label }).first();
check('진척률 36%', (await kpi('진척률').locator('.kpi-value').innerText()).trim() === '36%', await kpi('진척률').innerText());
check('경과 49% · 13%p 뒤처짐', /일정 경과 49% · 13%p 뒤처짐/.test(await kpi('진척률').innerText()), await kpi('진척률').innerText());
check('열린 이슈 2 · 높음 1', (await kpi('열린 이슈').locator('.kpi-value').innerText()).trim() === '2' && (await kpi('열린 이슈').innerText()).includes('높음 1'));
check('이번 주 업무일지 3/5', (await kpi('이번 주 업무일지').locator('.kpi-value').innerText()).replace(/\s/g, '') === '3/5');

const lit = () => svg.locator('g[style*="cursor: pointer"]:not([opacity="0.15"]), path[style*="cursor: pointer"]:not([role]):not([opacity="0.15"])').count();
// 결정 표식에 올리면 연결 작업 2개만 밝다
await svg.locator('[aria-label="결정 · 소셜 로그인만"]').hover();
await page.waitForTimeout(150);
check('결정 hover → 연결 작업 2개만 밝음', await lit() === 2, String(await lit()));
check('결정 툴팁에 연결 개수', (await page.locator('div.fixed.z-50').innerText()).includes('연결된 작업 2개'));
await page.locator('svg[role="img"]').screenshot({ path: path.join(out, 'dashboard-clock-hover.png') });
// 방향 전환(변경이력 sourceWbsItemId) → 1개
await svg.locator('[aria-label="방향 전환 · 검색은 서버에서"]').hover();
await page.waitForTimeout(150);
check('방향 전환 hover → 1개만 밝음(제목은 첫 줄, 머리표 제거)', await lit() === 1, String(await lit()));
await page.mouse.move(5, 5);
await page.waitForTimeout(100);
check('벗어나면 모두 밝음', await lit() === 6, String(await lit()));

// KPI 칸 hover
await kpi('지연된 WBS').hover();
await page.waitForTimeout(150);
check('지연 칸 hover → 지연 작업 1개만 밝음', await lit() === 1, String(await lit()));
await kpi('진척률').hover();
await page.waitForTimeout(150);
check('진척률 칸 hover → 완료 작업 3개만 밝음', await lit() === 3, String(await lit()));
await page.mouse.move(5, 5);

// 키보드: 표식에 포커스 → 연결 작업 강조, Enter → 열기
await svg.locator('[aria-label="결정 · 소셜 로그인만"]').focus();
await page.waitForTimeout(100);
check('표식 포커스 → 연결 작업 강조', await lit() === 2, String(await lit()));
await page.keyboard.press('Enter');
await page.waitForURL(/\/decisions\?highlight=31/, { timeout: 5000 }).catch(() => {});
check('Enter → 결정 기록 열기', page.url().endsWith('/projects/1/decisions?highlight=31'), page.url());

// 표식 끄기는 새로고침 뒤에도 유지
await page.goto(`${base}/projects/1/dashboard`);
await svg.waitFor();
await page.getByLabel('테두리 표식').uncheck();
check('표식 끄기', await svg.locator('[role="button"]').count() === 0);
await page.reload();
await svg.waitFor();
check('끈 상태 유지', await svg.locator('[role="button"]').count() === 0 && !(await page.getByLabel('테두리 표식').isChecked()));
await page.getByLabel('테두리 표식').check();

// 크게 보기 — 버튼·빈 곳 클릭으로 열린다. 모달 시계는 대시보드보다 훨씬 크고, 표식·범례도 같이 있다.
const smallW = (await svg.boundingBox())?.width ?? 0;
await page.getByRole('button', { name: '크게 보기' }).click();
const dlg = page.locator('[role="dialog"]');
await dlg.waitFor({ timeout: 5000 });
const bigSvg = dlg.locator('svg[role="img"][aria-label^="프로젝트 시계"]');
const bigW = (await bigSvg.boundingBox())?.width ?? 0;
check('크게 보기: 모달 시계가 1.6배 이상', bigW >= smallW * 1.6, `${Math.round(smallW)} → ${Math.round(bigW)}`);
check('크게 보기: 표식·범례 함께', await bigSvg.locator('[role="button"]').count() === 3 && await dlg.getByLabel('테두리 표식').count() === 1);
await page.waitForTimeout(400); // 모달 페이드인이 끝난 뒤 찍는다
// 열자마자 표식이 포커스를 받아 나머지 작업이 흐려지면 안 된다(사용자 신고: 어두운 초록 → 마우스가 나가야 밝아짐).
const zoomFocus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
const dimOnOpen = await bigSvg.locator('g[opacity="0.15"], path[opacity="0.15"]').count();
check('크게 보기: 열 때 표식 포커스·흐림 없음', dimOnOpen === 0 && !/^(회의록|결정|방향 전환) · /.test(zoomFocus || ''), `dim=${dimOnOpen} focus=${zoomFocus}`);
await page.keyboard.press('Tab');
await page.waitForTimeout(250);
const tabFocus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
check('크게 보기: Tab → 표식 포커스 시 연결 작업 강조', /^(회의록|결정|방향 전환) · /.test(tabFocus) && await bigSvg.locator('g[opacity="0.15"], path[opacity="0.15"]').count() > 0, tabFocus);
await page.keyboard.press('Shift+Tab');
await page.waitForTimeout(250);
await page.screenshot({ path: path.join(out, 'clock-zoom.png') }).catch(() => {});
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('크게 보기: Esc 로 닫힘', await dlg.count() === 0);
await svg.click({ position: { x: 8, y: 8 } });
check('시계 빈 곳 클릭 → 크게 보기', await dlg.count() === 1);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// 작업 호 클릭 → WBS 강조 (크게 보기는 열리지 않는다)
// 호의 상자 가운데는 시계 안쪽(다른 요소 위)일 수 있어 좌표 클릭 대신 클릭 이벤트를 직접 보낸다.
await svg.locator('g[style*="cursor: pointer"]').first().dispatchEvent('click');
await page.waitForURL(/\/wbs\?highlight=\d+/, { timeout: 5000 }).catch(() => {});
check('작업 클릭 → WBS 열기', /\/projects\/1\/wbs\?highlight=\d+$/.test(page.url()), page.url());

// 시계를 그릴 수 없으면(기간·작업 날짜 없음) 기존 KPI 줄
const p2 = await context.newPage();
await p2.route((u) => u.pathname === '/api/projects/1/dashboard', (r) => r.fulfill({ status: 200, contentType: 'application/json',
  body: JSON.stringify({ ...dashboard, project: { ...project, startDate: null, endDate: null } }) }));
await p2.route((u) => u.pathname === '/api/projects/1/wbs', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([w(9, '날짜 없음')]) }));
await p2.goto(`${base}/projects/1/dashboard`);
await p2.waitForSelector('text=지연된 WBS');
await p2.waitForTimeout(500);
check('그릴 수 없으면 기존 KPI 줄', await p2.locator('svg[role="img"][aria-label^="프로젝트 시계"]').count() === 0 && await p2.locator('.kpi-strip').count() === 1);

// 영어
const p3 = await context.newPage();
await p3.addInitScript(() => localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: 'en' })));
await p3.goto(`${base}/projects/1/dashboard`);
await p3.locator('svg[role="img"][aria-label^="Project clock"]').waitFor({ timeout: 15000 });
const heroText = await p3.locator('main').innerText();
check('영어: KPI·범례', ['Progress', 'Open issues', 'Rim markers', 'Direction change'].every((s) => heroText.includes(s)));
await p3.screenshot({ path: path.join(out, 'dashboard-clock-en.png') });

// 작업 클릭 뒤 열리는 WBS 화면은 이 스크립트가 API 를 다 흉내 내지 않아 오류가 날 수 있다 — 대시보드 쪽 오류만 본다.
const dashErrors = errors.filter((e) => !e.includes('/projects/1/wbs'));
check('대시보드 페이지 오류 없음', dashErrors.length === 0, dashErrors.join(' | '));
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
