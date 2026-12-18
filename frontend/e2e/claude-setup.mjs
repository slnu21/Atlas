// 설정 › 시스템 › Claude Code 연동 — 권장(스킬+CLI)이 차선(MCP)보다 먼저, 상태별 버튼, 클릭 → 요청 → 상태 갱신,
// Store 설치본·Claude 미설치·업데이트 있음·서버 모드(엔드포인트 없음) 분기, ko/en 라벨.
// 실제 화면 + /api 가로채기(백엔드 불필요 — 사용자 ~/.claude·PATH 를 건드리지 않는다).
//
// 실행 (frontend 에서):
//   npx vite --port 5174 --strictPort                 # 별창
//   node e2e/claude-setup.mjs [출력폴더] [baseUrl]      # 기본 ./e2e-out, http://localhost:5174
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

const portable = () => ({
  packaged: false,
  claudePath: 'C:\\Users\\me\\.local\\bin\\claude.exe',
  cliExe: 'C:\\Atlas\\Atlas-Cli.exe',
  cliReady: false,
  skill: 'NotInstalled',
  skillTarget: 'C:\\Users\\me\\.claude\\skills\\atlas',
  mcpCommand: 'C:\\Atlas\\Atlas-Mcp.exe',
  mcpKnown: true,
  mcpRegistered: null,
  desktopSnippet: '{\n  "mcpServers": {\n    "atlas": {\n      "command": "C:\\\\Atlas\\\\Atlas-Mcp.exe"\n    }\n  }\n}',
});

async function open(lang, server) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await page.addInitScript((l) => localStorage.setItem('pm-hub-settings', JSON.stringify({ onboardingCompleted: true, language: l })), lang);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const m = req.method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p.startsWith('/claude-setup')) {
      server.calls.push(`${m} ${p}`);
      if (server.missing) return json({}, 404);
      const s = server.state;
      if (p === '/claude-setup/cli-path') s.cliReady = m === 'POST';
      if (p === '/claude-setup/skill') s.skill = m === 'POST' ? 'Installed' : 'NotInstalled';
      if (p === '/claude-setup/mcp') s.mcpRegistered = m === 'POST' ? s.mcpCommand : null;
      return json(s);
    }
    if (p === '/system/ping') return json({ ok: true, server: 'atlas', apiVersion: 1, version: 'test' });
    if (p.startsWith('/start-page')) return json({ myOpenItems: [], dueSoonItems: [] });
    if (p === '/system/update/config') return json({ enabled: false, intervalHours: 24, lastCheckedAt: null, latestKnownVersion: null, managedExternally: false });
    if (p === '/system/update/status') return json({ phase: 'idle', percent: 0, lastResult: null, runningMcp: 0, runningCli: 0 });
    return json(m === 'GET' ? [] : {});
  });
  return page;
}

async function openSection(page, lang) {
  await page.goto(base + '/settings');
  await page.getByRole('button', { name: lang === 'ko' ? '시스템' : 'System' }).first().click();
  const section = page.getByTestId('claude-setup');
  await section.waitFor({ timeout: 5000 }).catch(() => {});
  return section;
}

const badges = async (loc) => (await loc.locator('span.inline-flex.rounded').allInnerTexts()).map((s) => s.trim());

// ---- 포터블: 처음 상태 → 클릭으로 하나씩 설치 ----
{
  const server = { state: portable(), calls: [] };
  const page = await open('ko', server);
  const section = await openSection(page, 'ko');
  check('섹션이 보인다', await section.isVisible());

  const groups = await section.locator('[data-testid^="claude-group-"]').evaluateAll((els) => els.map((e) => e.dataset.testid));
  check('권장(스킬+CLI)이 MCP 보다 먼저', JSON.stringify(groups) === JSON.stringify(['claude-group-recommended', 'claude-group-mcp']), JSON.stringify(groups));

  const rec = section.getByTestId('claude-group-recommended');
  const mcp = section.getByTestId('claude-group-mcp');
  check('권장 배지', (await badges(rec)).includes('권장'), JSON.stringify(await badges(rec)));
  check('차선 배지', (await badges(mcp)).includes('차선'), JSON.stringify(await badges(mcp)));
  check('처음: CLI 등록 필요 · 스킬 설치 안 됨 · MCP 등록 안 됨',
    (await badges(rec)).join('|').includes('등록 필요') && (await badges(rec)).join('|').includes('설치 안 됨') &&
    (await badges(mcp)).join('|').includes('등록 안 됨'),
    JSON.stringify([await badges(rec), await badges(mcp)]));
  check('Claude 를 찾았으면 미설치 안내 없음', !(await section.getByText('Claude Code(claude)를 찾지 못했습니다', { exact: false }).isVisible()));
  check('Claude Desktop 설정 복사 버튼', await mcp.getByRole('button', { name: '설정 JSON 복사' }).isVisible());
  await page.screenshot({ path: path.join(out, 'claude-setup-ko-initial.png'), fullPage: false, clip: await section.locator('xpath=..').boundingBox() });

  await rec.getByRole('button', { name: '명령어 등록' }).click();
  await rec.getByRole('button', { name: '등록 해제' }).waitFor({ timeout: 3000 }).catch(() => {});
  check('명령어 등록 → POST cli-path → 사용 가능 + 등록 해제', server.calls.includes('POST /claude-setup/cli-path')
    && (await badges(rec)).includes('사용 가능') && await rec.getByRole('button', { name: '등록 해제' }).isVisible(), JSON.stringify(server.calls));

  await rec.getByRole('button', { name: '설치', exact: true }).click();
  await rec.getByRole('button', { name: '제거' }).waitFor({ timeout: 3000 }).catch(() => {});
  check('스킬 설치 → POST skill → 설치됨 + 제거', server.calls.includes('POST /claude-setup/skill')
    && (await badges(rec)).includes('설치됨') && await rec.getByRole('button', { name: '제거' }).isVisible());

  await mcp.getByRole('button', { name: '등록', exact: true }).click();
  await mcp.getByRole('button', { name: '해제' }).waitFor({ timeout: 3000 }).catch(() => {});
  check('MCP 등록 → POST mcp → 등록됨 + 다시 등록 + 해제', server.calls.includes('POST /claude-setup/mcp')
    && (await badges(mcp)).includes('등록됨') && await mcp.getByRole('button', { name: '다시 등록' }).isVisible());

  await mcp.getByRole('button', { name: '해제' }).click();
  await mcp.getByRole('button', { name: '등록', exact: true }).waitFor({ timeout: 3000 }).catch(() => {});
  check('MCP 해제 → DELETE mcp → 등록 안 됨', server.calls.includes('DELETE /claude-setup/mcp') && (await badges(mcp)).includes('등록 안 됨'));

  await rec.getByRole('button', { name: '제거' }).click();
  await rec.getByRole('button', { name: '설치', exact: true }).waitFor({ timeout: 3000 }).catch(() => {});
  check('스킬 제거 → DELETE skill → 설치 안 됨', server.calls.includes('DELETE /claude-setup/skill') && (await badges(rec)).includes('설치 안 됨'));

  // 행의 '?' 도움말
  await rec.getByRole('button', { name: '도움말' }).nth(1).hover();
  const tip = page.locator('[role=tooltip]');
  await tip.waitFor({ timeout: 2000 }).catch(() => {});
  check('CLI 행 ? → PATH 안내 말풍선', (await tip.innerText().catch(() => '')).includes('PATH'), await tip.innerText().catch(() => ''));
  await page.close();
}

// ---- Store 설치본 ----
{
  const server = { state: { ...portable(), packaged: true, cliExe: null, cliReady: true, mcpCommand: 'atlas-mcp' }, calls: [] };
  const page = await open('ko', server);
  const section = await openSection(page, 'ko');
  const rec = section.getByTestId('claude-group-recommended');
  check('Store: CLI 사용 가능, 등록/해제 버튼 없음',
    (await badges(rec)).includes('사용 가능')
    && !(await rec.getByRole('button', { name: '명령어 등록' }).count()) && !(await rec.getByRole('button', { name: '등록 해제' }).count()));
  await page.close();
}

// ---- Claude 미설치 + 스킬 낡음 ----
{
  const server = { state: { ...portable(), claudePath: null, skill: 'Outdated' }, calls: [] };
  const page = await open('ko', server);
  const section = await openSection(page, 'ko');
  check('Claude 미설치 안내', await section.getByText('Claude Code(claude)를 찾지 못했습니다', { exact: false }).isVisible());
  check('Claude 미설치 → MCP 등록 버튼 없음', !(await section.getByTestId('claude-group-mcp').getByRole('button', { name: '등록', exact: true }).count()));
  const rec = section.getByTestId('claude-group-recommended');
  check('스킬 낡음 → 업데이트 있음 + 업데이트 버튼', (await badges(rec)).includes('업데이트 있음') && await rec.getByRole('button', { name: '업데이트' }).isVisible());
  await page.close();
}

// ---- 서버 모드(엔드포인트 없음) → 섹션 숨김 ----
{
  const server = { state: portable(), calls: [], missing: true };
  const page = await open('ko', server);
  await openSection(page, 'ko');
  await page.waitForTimeout(800);
  check('엔드포인트 404 → 섹션 숨김', !(await page.getByText('Claude Code 연동', { exact: true }).count()));
  await page.close();
}

// ---- English ----
{
  const server = { state: portable(), calls: [] };
  const page = await open('en', server);
  const section = await openSection(page, 'en');
  const rec = section.getByTestId('claude-group-recommended');
  const enOk = (await badges(rec)).includes('Recommended')
    && (await rec.locator('h3').innerText()).startsWith('Skill + CLI')
    && await rec.getByRole('button', { name: 'Register command' }).isVisible();
  check('EN 라벨', enOk, JSON.stringify([await badges(rec), await rec.locator('h3').innerText()]));
  await page.screenshot({ path: path.join(out, 'claude-setup-en-initial.png'), clip: await section.locator('xpath=..').boundingBox() });
  await page.close();
}

check('페이지 오류 없음', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
