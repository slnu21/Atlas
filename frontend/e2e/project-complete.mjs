// 프로젝트 완료 전환 시 미완 작업 처리 대화상자(GitHub #6-4) — 실제 ProjectList 화면을 띄우고
// /api 는 playwright 로 가로채 가짜 응답을 준다(백엔드·사용자 데이터 불필요). 저장 요청 본문을 단언한다.
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort                    # 별창
//   node e2e/project-complete.mjs [출력폴더] [baseUrl]    # 기본 ./e2e-out, http://localhost:5174
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'e2e-out';
const base = process.argv[3] ?? 'http://localhost:5174';
mkdirSync(out, { recursive: true });

const project = (id, name, status) => ({
  id, name, category: '과제', description: '', goal: '', status, participants: '', deliverables: '',
  relatedLinks: '', folderPath: '', gitRepoPath: '', createdAt: '2026-01-01T00:00:00', updatedAt: '2026-01-01T00:00:00',
});
const projects = [project(1, '미완 작업 있는 프로젝트', 'InProgress'), project(2, '깨끗한 프로젝트', 'InProgress')];
const openWork = {
  1: {
    count: 12,
    items: Array.from({ length: 10 }, (_, i) => ({
      id: 100 + i, name: `남은 작업 ${i + 1}`, status: i % 2 ? 'InProgress' : 'Waiting',
      endDate: i < 8 ? `2026-11-${String(10 + i).padStart(2, '0')}T00:00:00` : null, assignee: '',
    })),
  },
  2: { count: 0, items: [] },
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : `  — ${detail}`}`);
};

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
// 첫 실행 설정 마법사를 건너뛴다(설정 키 pm-hub-settings — 나머지 값은 앱이 기본값으로 병합).
await page.addInitScript(() => localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: 'ko' })));
const puts = [];
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

// 경로가 /api/ 로 시작하는 요청만 — glob '**/api/**' 는 Vite 가 서빙하는 소스 모듈 /src/api/*.ts 까지 잡아 앱이 안 뜬다.
await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const p = url.pathname.replace(/^\/api/, '');
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (req.method() === 'GET' && p === '/projects') return json(projects);
  const ow = p.match(/^\/projects\/(\d+)\/open-work$/);
  if (req.method() === 'GET' && ow) return json(openWork[ow[1]]);
  const put = p.match(/^\/projects\/(\d+)$/);
  if (req.method() === 'PUT' && put) {
    const body = JSON.parse(req.postData() ?? '{}');
    puts.push({ id: Number(put[1]), body });
    return json({ ...projects.find((x) => x.id === Number(put[1])), ...body });
  }
  if (p.startsWith('/start-page')) return json({ myOpenItems: [], dueSoonItems: [] });
  return json(req.method() === 'GET' ? [] : {});
});

async function editToDone(name) {
  // 카드의 백업·수정·삭제 버튼은 마우스를 올리거나 포커스가 들어가야 펼쳐진다(평소엔 폭 0·투명) — 먼저 hover.
  const card = page.locator('div.group', { has: page.getByRole('heading', { name, exact: true }) });
  await card.hover();
  await card.getByRole('button', { name: /^(수정|Edit)$/ }).click();
  await page.locator('select').filter({ has: page.locator('option[value="Done"]') }).first().selectOption('Done');
  await page.getByRole('button', { name: /^(저장|Save)$/ }).last().click();
}

await page.goto(`${base}/`);
await page.waitForSelector(`text=${projects[0].name}`);

// 1. 미완 작업이 있는 프로젝트 → 대화상자, 아직 저장 안 함
await editToDone(projects[0].name);
await page.waitForSelector('text=미완료 작업이 남아 있어요');
await page.waitForTimeout(500); // 모달 등장 애니메이션(반투명) 이 끝난 뒤 찍는다
check('미완 작업 있음 → 대화상자 표시, 저장 보류', puts.length === 0, `puts=${puts.length}`);
check('대화상자에 남은 건수 안내(외 2건)', await page.locator('text=외 2건').count() === 1);
await page.screenshot({ path: path.join(out, 'open-work-dialog.png') });

// 2. '모두 중단 처리' 선택 후 확정 → PUT 본문에 openWork=Suspend
await page.getByText('모두 중단 처리').click();
await page.getByRole('button', { name: '완료로 변경' }).click();
await page.waitForTimeout(300);
check('확정 → PUT 1회, openWork=Suspend, status=Done',
  puts.length === 1 && puts[0].body.openWork === 'Suspend' && puts[0].body.status === 'Done', JSON.stringify(puts));
check('확정 후 대화상자 닫힘', await page.locator('text=미완료 작업이 남아 있어요').count() === 0);

// 3. 미완 작업 없는 프로젝트 → 대화상자 없이 바로 저장, openWork 없음
await editToDone(projects[1].name);
await page.waitForTimeout(400);
check('미완 0 → 대화상자 없이 저장(openWork 없음)',
  puts.length === 2 && puts[1].id === 2 && !('openWork' in puts[1].body), JSON.stringify(puts[1] ?? null));

if (errors.length) console.log('page errors:\n' + errors.join('\n'));
await browser.close();
const failed = results.filter((r) => !r).length + errors.length;
console.log(`\n${results.length - results.filter((r) => !r).length}/${results.length} passed`);
process.exit(failed ? 1 : 0);
