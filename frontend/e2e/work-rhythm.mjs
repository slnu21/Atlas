// 작업 리듬 — 프로젝트 회고 '작업 리듬' 섹션과 대시보드 '최근 4주' 카드. 실제 화면을 띄우고 /api 는 가짜 응답
// (백엔드·사용자 데이터 불필요). 활동 칸은 오늘 기준 상대 날짜로 만든다(로컬 시각으로 넣고 UTC 로 보낸다).
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort                 # 별창
//   node e2e/work-rhythm.mjs [출력폴더] [baseUrl]      # 기본 ./e2e-out, http://localhost:5174
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'e2e-out';
const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5174';
mkdirSync(out, { recursive: true });

const day0 = (off) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + off); return d; };
const iso = (off) => { const d = day0(off); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// 로컬 시각 → UTC 칸(10분 경계)
const slot = (off, hour, minute, actor, kind) => { const d = day0(off); d.setHours(hour, minute - (minute % 10), 0, 0); return { slotUtc: d.toISOString(), actor, kind, count: 1 }; };
const weekdayOff = (off) => (day0(off).getDay() + 6) % 7; // 월=0

// 지난 28일: 하린은 평일 낮, 도윤은 밤(23시), 서준은 주말
const recent = [];
for (let off = -27; off <= 0; off++) {
  const wd = weekdayOff(off);
  if (wd < 5) { recent.push(slot(off, 10, 0, '하린', 'task'), slot(off, 14, 20, '하린', 'issue')); if (off % 2 === 0) recent.push(slot(off, 23, 10, '도윤', 'task')); }
  else recent.push(slot(off, 11, 0, '서준', 'decision'));
}

const project = (id, name, status, start, end) => ({
  id, name, category: '과제', description: '', goal: '', status, kind: 'Scheduled', participants: '', deliverables: '', relatedLinks: '',
  folderPath: '', gitRepoPath: '', startDate: `${iso(start)}T00:00:00`, endDate: `${iso(end)}T00:00:00`, createdAt: `${iso(start)}T00:00:00`, updatedAt: `${iso(-1)}T00:00:00`,
});
const live = project(1, '진행 중 프로젝트', 'InProgress', -40, 40);
const quiet = project(3, '조용한 프로젝트', 'InProgress', -40, 40);
const done = project(2, '끝난 프로젝트', 'Done', -60, -20);
const doneSlots = [slot(-60, 9, 0, '하린', 'task'), slot(-59, 22, 30, '도윤', 'task'), slot(-58, 10, 0, '하린', 'meeting'), slot(-30, 2, 0, '도윤', 'change'), slot(-25, 15, 0, '하린', 'task')];
const retro = { projects: [{
  projectId: 2, projectName: done.name, status: 'Done', plannedStart: done.startDate, plannedEnd: done.endDate, actualCompletion: `${iso(-21)}T00:00:00`,
  scheduleDelayDays: -1, scheduleDelayRatio: 0, wbsTotal: 4, wbsDone: 4, wbsLatePastPlannedEnd: 0, wbsLateRatio: 0, avgStartVarianceDays: 0, onTimeStartRatio: 1,
  avgCycleTimeDays: 3, startedCount: 4, issuesTotal: 0, issuesHigh: 0, issuesMedium: 0, issuesLow: 0, issueDensity: 0, avgResolutionDays: null, resolutionSampleCount: 0, burnUp: [],
}] };
const dash = (p) => ({ project: p, upcomingMilestones: [], recentChanges: [], recentMeetings: [], recentDevInfo: [], recentIssues: [], thisWeekWorkLog: null,
  riskSignals: { overdueWbs: [], dueSoonWbs: [], highPriorityOpenIssues: [] } });

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : `  — ${detail}`}`); };

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
await context.addInitScript(() => {
  if (!localStorage.getItem('pm-hub-settings')) localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: 'ko' }));
});
const rhythmCalls = [];
await context.route((u) => u.pathname.startsWith('/api/'), async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const p = url.pathname.replace(/^\/api/, '');
  const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  if (p === '/projects') return json([live, done, quiet]);
  const one = p.match(/^\/projects\/(\d+)$/);
  if (one) return json([live, done, quiet].find((x) => x.id === Number(one[1])));
  const db = p.match(/^\/projects\/(\d+)\/dashboard$/);
  if (db) return json(dash([live, done, quiet].find((x) => x.id === Number(db[1]))));
  const rh = p.match(/^\/projects\/(\d+)\/activity\/rhythm$/);
  if (rh) { rhythmCalls.push(`${rh[1]}?days=${url.searchParams.get('days')}`); const id = Number(rh[1]); return json(id === 1 ? recent : id === 2 ? doneSlots : recent.slice(0, 5)); }
  if (p === '/retrospective') return json(retro);
  if (p.startsWith('/start-page')) return json({ myOpenItems: [], dueSoonItems: [] });
  return json(req.method() === 'GET' ? [] : {});
});
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message + ' @' + page.url()));

// ── 대시보드 최근 4주 카드
await page.goto(`${base}/projects/1/dashboard`);
const card = page.locator('div', { has: page.getByRole('heading', { name: /작업 리듬 · 최근 4주/ }) }).last();
await page.getByRole('heading', { name: /작업 리듬 · 최근 4주/ }).waitFor({ timeout: 15000 });
await page.waitForTimeout(300);
check('대시보드: 최근 28일만 요청', rhythmCalls.includes('1?days=29'), rhythmCalls.join(','));
const ring = page.locator('svg[role="img"][aria-label^="작업 리듬"]').first();
const dots = await ring.locator('circle[data-i]').count();
check('점 = 최근 28일 칸 수', dots === recent.length, `${dots} / ${recent.length}`);
const tableText = await page.locator('table', { hasText: '도윤' }).first().innerText();
check('사람별 표: 도윤 야간 100% 주황, 서준 주말 100%', /도윤\s+\d+\s+100%/.test(tableText) && /서준\s+\d+\s+0%\s+100%/.test(tableText), tableText.replace(/\s+/g, ' '));
check('주의 문턱 넘은 칸은 주황(text-on-warning)', await page.locator('table td.text-on-warning').count() >= 2);
await page.locator('section, div').filter({ has: page.getByRole('heading', { name: /작업 리듬 · 최근 4주/ }) }).last().screenshot({ path: path.join(out, 'rhythm-dashboard.png') }).catch(() => {});
// 사람 고르기 → 그 사람 점만, 표 숨김
await page.getByLabel('사람').first().selectOption({ label: '도윤' });
await page.waitForTimeout(150);
const doyun = recent.filter((s) => s.actor === '도윤').length;
check('사람 고르기 → 그 사람 점만', await ring.locator('circle[data-i]').count() === doyun, String(await ring.locator('circle[data-i]').count()));
check('사람을 고르면 사람별 표는 숨김', await page.locator('table', { hasText: '도윤' }).count() === 0);
check('고른 사람이 선택 상자에 표시', await page.getByLabel('사람').first().evaluate((s) => s.options[s.selectedIndex].text) === '도윤');
const nightCell = page.locator('div.rounded-md', { hasText: '야간(22~06시)' }).first();
check('도윤만: 야간 100%', (await nightCell.innerText()).includes('100%'), await nightCell.innerText());
// 요일 보기
await page.getByRole('button', { name: '요일' }).first().click();
check('요일 보기: 요일 글자', await ring.locator('text', { hasText: '토' }).count() === 1);
// 점 hover → 툴팁
await ring.locator('circle[data-i]').first().hover();
await page.waitForTimeout(100);
check('점 툴팁: 종류·사람', /작업[\s\S]*도윤/.test(await page.locator('div.fixed.z-50').innerText().catch(() => '')));
// 크게 보기 — 버튼으로 열고, 모달 안 시계가 훨씬 크다. 모달 안에서도 보기 전환이 같이 움직인다.
await page.mouse.move(5, 5);
const smallW = (await ring.boundingBox())?.width ?? 0;
// (같은 대시보드의 프로젝트 시계에도 '크게 보기'가 있어 리듬 그림 옆 버튼을 집는다)
await ring.locator('xpath=..').getByRole('button', { name: '크게 보기' }).click();
const dlg = page.locator('[role="dialog"]');
await dlg.waitFor({ timeout: 5000 });
const bigRing = dlg.locator('svg[role="img"][aria-label^="작업 리듬"]');
const bigW = (await bigRing.boundingBox())?.width ?? 0;
check('크게 보기: 모달 그림이 2배 이상', bigW >= smallW * 2, `${Math.round(smallW)} → ${Math.round(bigW)}`);
check('크게 보기: 사람 고른 상태 유지(도윤 점만)', await bigRing.locator('circle[data-i]').count() === doyun);
await dlg.getByRole('button', { name: '시각' }).click();
check('크게 보기: 모달에서 바꾼 보기가 카드에도', await ring.locator('text', { hasText: '토' }).count() === 0);
await page.waitForTimeout(400); // 모달 페이드인이 끝난 뒤 찍는다
await page.screenshot({ path: path.join(out, 'rhythm-zoom.png') }).catch(() => {});
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
check('크게 보기: Esc 로 닫힘', await dlg.count() === 0);
// 그림 클릭으로도 열린다
await ring.click({ position: { x: 20, y: 20 } });
check('그림 클릭 → 크게 보기', await dlg.count() === 1);
await page.keyboard.press('Escape');

// 활동이 적으면 카드는 두고 안내 한 줄
await page.goto(`${base}/projects/3/dashboard`);
await page.waitForSelector('text=조용한 프로젝트');
await page.getByRole('heading', { name: /작업 리듬 · 최근 4주/ }).waitFor({ timeout: 15000 });
check('최근 4주 8칸 미만 → 카드는 보이고 그림 없음', await page.locator('svg[role="img"][aria-label^="작업 리듬"]').count() === 0);
check('안내 한 줄: 칸 수·기준', await page.locator('text=최근 4주 활동이 적어 리듬을 그리지 않았습니다 (5칸 · 8칸부터 그립니다)').count() === 1);

// ── 회고 '작업 리듬'
await page.goto(`${base}/retrospective`);
await page.getByRole('button', { name: '끝난 프로젝트' }).click();
await page.getByRole('heading', { name: /^작업 리듬/ }).waitFor({ timeout: 15000 });
await page.waitForTimeout(300);
check('회고: 전체 기간 요청(800일)', rhythmCalls.includes('2?days=800'), rhythmCalls.join(','));
const rring = page.locator('svg[role="img"][aria-label^="작업 리듬"]').first();
check('회고: 점 5개', await rring.locator('circle[data-i]').count() === 5);
const summary = await page.locator('p', { hasText: '활동 5칸' }).first().innerText().catch(() => '');
check('회고: 기간 = 시작~실제 완료(40일) · 활동 5칸', summary.startsWith('40일'), summary);
check('회고: 사실 — 가장 바쁜 요일·공백 칸', (await page.locator('div.rounded-md', { hasText: '가장 긴 공백' }).first().innerText()).includes('영업일'));
await page.getByRole('button', { name: '종료일' }).click();
check('중심 = 종료일 → 가운데 글자 "끝"', await rring.locator('text', { hasText: /^끝$/ }).count() === 1);
await rring.locator('xpath=..').getByRole('button', { name: '크게 보기' }).click();
await page.locator('[role="dialog"]').waitFor({ timeout: 5000 });
const rdlg = page.locator('[role="dialog"]');
check('회고 크게 보기: 제목에 프로젝트 이름·점 5개·중심 "끝" 유지', (await rdlg.innerText()).includes('작업 리듬 · 끝난 프로젝트')
  && await rdlg.locator('svg[role="img"] circle[data-i]').count() === 5 && await rdlg.locator('svg[role="img"] text', { hasText: /^끝$/ }).count() === 1);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await page.locator('div.rounded-lg', { has: page.getByRole('heading', { name: /^작업 리듬/ }) }).first().screenshot({ path: path.join(out, 'rhythm-retro.png') }).catch(() => {});

// 영어
const p2 = await context.newPage();
await p2.addInitScript(() => localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: 'en' })));
await p2.goto(`${base}/projects/1/dashboard`);
await p2.getByRole('heading', { name: /Work rhythm · last 4 weeks/ }).waitFor({ timeout: 15000 });
const enText = await p2.locator('main').innerText();
check('영어: 라벨', ['Night (22–06)', 'Weekend', 'Busiest day', 'Longest gap', 'Person'].every((s) => enText.includes(s)));
await p2.screenshot({ path: path.join(out, 'rhythm-dashboard-en.png'), fullPage: true });

check('페이지 오류 없음', errors.length === 0, errors.join(' | '));
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
