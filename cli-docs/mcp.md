# 연결 방법 — 스킬 + CLI (권장) · MCP (차선)

> **가장 쉬운 길: Atlas 설정 › 시스템 › Claude Code 연동.** 아래 명령을 버튼 하나씩으로 한다(스킬 설치·CLI 명령어 등록·MCP 등록과 각각의 해제, Claude Desktop 설정 복사).

## 1. 권장 — 스킬 + CLI (Claude Code)

Claude Code 는 셸을 쓸 수 있으므로 **스킬(언제·어떤 순서로) + `atlas-cli`(실제 조회·갱신)** 가 기본이다. MCP 와 달리 도구 목록을 대화마다 싣지 않아 토큰을 덜 쓰고(MCP 는 기본 핵심 25개만으로도 약 27KB), 같은 기능을 모두 쓸 수 있다.

```powershell
atlas-cli skill install        # 스킬을 ~/.claude/skills/atlas, 커맨드를 ~/.claude/commands/atlas-*.md 로 복사 (--force 로 갱신)
```
이러면 **어느 프로젝트에서 Claude Code 를 켜든** "atlas-cli 로 …" 요청에 스킬이 자동 적용(워크플로우·필터/셰이핑 규약·`wbs context` 우선·명령 인덱스)되고, 슬래시 커맨드 `/atlas-log`·`/atlas-meeting`·`/atlas-sync` 가 추가된다. **기존 CLAUDE.md·settings·다른 커맨드는 불변**(atlas-*.md 만 파일 단위 덮어쓰기)이라 이미 쓰던 하네스와 충돌 없이 통합·커스텀 가능. 스킬·커맨드는 Store/포터블/인스톨러에 동봉되며, MSIX 인스톨러 자체는 `~/.claude` 에 못 쓰므로(샌드박스) 위 명령이나 설정 화면 버튼으로 한 번 배치한다. `CLAUDE_CONFIG_DIR` 을 쓰면 그 폴더에 설치된다.

**`atlas-cli` 명령 준비**: Store 설치본은 별칭으로 이미 PATH 에 있다. 인스톨러·포터블은 설정 화면의 **'명령어 등록'**(앱 폴더를 사용자 PATH 에 추가, 새로 연 터미널부터 반영)을 누르거나 `Atlas-Cli.exe` 절대경로로 부른다.

## 2. 차선 — MCP 서버 (Atlas-Mcp.exe)

셸을 쓸 수 없는 클라이언트(Claude Desktop 등)를 위한 진입로. 네이티브 도구 콜로 자연어 → 도구 자동 선택. 데이터·비즈니스 룰·필터는 CLI 와 동일(같은 서비스 그래프). Claude Code 에 등록해도 동작하지만, 도구 설명이 대화마다 실리므로 Claude Code 에서는 1번을 먼저 쓴다. 기본 노출은 핵심 25개 — 더 필요하면 아래 '도구 묶음'.

## 등록

### 방법 A — Claude Code CLI (권장)
```powershell
# Store 설치본 — App Execution Alias (버전 올라가도 경로 안정)
claude mcp add --scope user atlas atlas-mcp
# 포터블 zip — exe 절대경로
claude mcp add --scope user atlas "C:\...\publish\Atlas-Mcp.exe"
```
`--scope user` = 어느 폴더에서 켜도 사용. `project` = 현재 `.mcp.json`(팀 공유). 생략 = local.

### 방법 B — `.mcp.json`
```json
{ "mcpServers": { "atlas": { "command": "atlas-mcp" } } }
```
(포터블은 `"command"` 에 `Atlas-Mcp.exe` 절대경로.)

### 방법 C — Claude Desktop
Claude Desktop › 설정 › 개발자 › 설정 편집으로 연 `claude_desktop_config.json` 의 `mcpServers` 에 위와 같은 항목을 넣고 다시 시작한다. Atlas 설정 화면의 'Claude Desktop' 복사 버튼이 이 PC 에 맞는 경로로 만들어 준다.

> Store 설치본에서 `atlas-mcp` 는 **`Atlas-Cli.exe` 로 해석된다** — 한 exe 가 불린 이름으로
> CLI/MCP 를 가른다(그래야 시작 메뉴에 앱이 하나만 뜬다). 등록 명령·도구 목록은 그대로다.
> `atlas-cli mcp` 로도 같은 서버가 뜬다(별칭이 없는 환경용). 배경 → `docs/pitfalls.md`.

### actor (선택)
```powershell
[Environment]::SetEnvironmentVariable('ATLAS_MCP_ACTOR', 'claude-code-mcp', 'User')
```
기본 `claude-code-mcp` — 활동 페이지에서 CLI(`claude-code`)와 분리 추적.

### 도구 묶음 (기본 = 핵심 25개)
클라이언트는 노출된 도구의 설명을 대화마다 싣는다(전체 95개 ≈ 68KB). 그래서 **기본은 핵심 25개(≈ 27KB)만** 노출하고, 나머지는 `ATLAS_MCP_TOOLSETS` 로 켠다.
```powershell
claude mcp add --scope user atlas -e ATLAS_MCP_TOOLSETS=schedule,templates -- atlas-mcp   # 핵심 + 일정·템플릿
claude mcp add --scope user atlas -e ATLAS_MCP_TOOLSETS=all -- atlas-mcp                  # 예전처럼 95개 전부
```
쉼표·공백으로 여러 묶음. 모르는 이름은 무시하고 stderr 에 알린다. Claude Desktop 은 설정 JSON 의 `"env": { "ATLAS_MCP_TOOLSETS": "all" }`.

| 묶음 | 개수 | 도구 (`atlas_` 생략) |
|---|---|---|
| **core** (항상) | 25 | search · project_list/get · wbs_list/get/**context** · my_work · wbs_create/update · wbs_subtask_add/update · issue_list/get/create/update · decision_list/create/supersede · devinfo_list/create · wbs_link_devinfo · meeting_list/get/create · todo_create |
| `projects` | 5 | project_create/update/open_work/close_open_work/throughput |
| `wbs` | 2 | wbs_move · wbs_subtask_list |
| `issues` | 5 | issue_categories · issue_link_wbs/unlink_wbs · issue_wbs_links · wbs_issue_links |
| `decisions` | 6 | decision_get/update/chain/withdraw/link/unlink |
| `workinfo` | 6 | devinfo_get/update/tags · devinfo_wbs_links · wbs_devinfo_links · wbs_unlink_devinfo |
| `meetings` | 3 | meeting_update · meeting_promote_action/promote_decision |
| `todos` | 4 | todo_list/get/update/complete |
| `resources` | 6 | resource_list/get/create/update/resolve/assignments |
| `schedule` | 9 | plan_context · wbs_deps/link_dep/unlink_dep/reschedule · calendar_list/update · resource_capacity/utilization |
| `templates` | 6 | template_list/get/create/update/apply/from_project |
| `records` | 7 | changelog_list/get/create/update/to_worklog · worklog_week/upsert |
| `delete` | 11 | 모든 `*_delete` — 기본에서 빠져 있다 |
| `all` | 95 | 전부 |

새 도구는 `src/ProjectManager.Mcp/McpToolsets.cs` 의 어느 한 묶음에 넣는다(빠지면 테스트가 실패).

### 읽기 전용 모드 (선택)
```powershell
claude mcp add --scope user atlas-ro -e ATLAS_MCP_READONLY=1 -- atlas-mcp
```
`ATLAS_MCP_READONLY=1`(또는 `true`/`yes`/`on`)이면 **노출된 묶음 안에서 조회 도구만** 남는다 — 기본(핵심)이면 13개, `ATLAS_MCP_TOOLSETS=all` 과 함께면 40개. 추가·수정·삭제 도구는 목록에서 빠지고 호출도 안 된다. 조회만 맡길 에이전트·세션용. 일반 등록(`atlas`)과 나란히 둬도 된다.

### 도구 표시 (MCP annotations)
모든 도구에 MCP 표준 표시가 붙어 있어, 클라이언트가 확인 요청·자동 승인을 구분할 수 있다(전부 `openWorldHint: false` — 내 PC 의 데이터만 다룬다).

| 표시 | 개수 | 도구 |
|---|---|---|
| `readOnlyHint: true` | 40 | list·get·context·search·links 조회·decision_chain·capacity·project_throughput·calendar_list 등 |
| `destructiveHint: false` | 36 | create·update·link·move·complete·withdraw·supersede·promote 등 (덮어쓰지 않는 쓰기) |
| `destructiveHint: true` | 19 | 모든 `*_delete`(11) · `issue_unlink_wbs`·`wbs_unlink_dep`·`wbs_unlink_devinfo`·`decision_unlink` · `project_close_open_work`(일괄 완료/중단) · `wbs_reschedule`(일괄 일정 이동) · `worklog_upsert`(그날 일지 덮어쓰기) · `changelog_to_worklog`(옮긴 원본 삭제) |

새 도구를 추가할 때는 `[McpServerTool(Name = ..., ReadOnly/Destructive = ..., OpenWorld = false)]` 를 반드시 붙인다 — 읽기 전용 모드가 이 표시로 거른다. 그리고 `McpToolsets` 의 묶음 하나에 이름을 넣는다.

## 검증
Claude Code 재시작 후 `/mcp` → `atlas` connected + **25 tools**(기본 핵심 묶음. `ATLAS_MCP_TOOLSETS=all` 이면 95).

## 도구 목록 (전체 95개 — CLI verb 와 대응. 기본 노출은 위 core 25개)

| 도구 군 | 개수 | 비고 |
|---|---|---|
| `atlas_project_*` (list/get/create/update/delete/open_work/close_open_work/throughput) | 8 | list 에 상태·기간·구분·유형(`kind`) 필터 + 셰이핑. create/update 의 `kind` = Scheduled(일정형)/Ongoing(상시형), `throughput` = 상시형 주별 처리 건수. update 의 `openWork` — Done 전환 시 남은 미완 작업 처리(Keep/Complete/Suspend, 생략 시 오류). [`project.md`](./project.md) |
| `atlas_issue_*` | 5 | list 에 statuses/open/priorities/assignee/기한/overdue/keyword + 셰이핑 |
| `atlas_wbs_*` (+ move, **context**) | 7 | list 필터·평면. **`atlas_wbs_context`** = 작업 종합 컨텍스트 한 방 |
| `atlas_template_*` (+ apply/from_project) | 7 | nodesJson 트리 |
| `atlas_meeting_*` | 5 | list 에 keyword/category/from/to + 셰이핑 |
| `atlas_decision_*` (+ supersede/chain/withdraw/link/unlink) | 10 | 결정 기록. list 기본 = 유효한 것, statuses/all/types/impacts/from/to/wbsItemId/issueId/reviewDue/meetingId/keyword + 셰이핑. supersede = 새 결정으로 대체, chain = 사슬 조회. [`decision.md`](./decision.md) |
| `atlas_changelog_*` | 6 | list 에 impacts/from/to/source* /keyword + 셰이핑. `to_worklog(projectId, ids, keepOriginals?)` = 작업 기록성 변경이력을 업무일지로 |
| `atlas_worklog_*` (week/upsert) | 2 | |
| `atlas_devinfo_*` (+ tags) | 6 | list 에 types/tags/updated*/keyword + 셰이핑 |
| `atlas_resource_*` (+ assignments, **resolve**, **capacity/utilization**) | 9 | 전역. `resolve` = 이름으로 Person 찾기/생성. `capacity`/`utilization` = 시간기반 용량·가동률 |
| `atlas_wbs_link_dep`/`unlink_dep`/`deps`/`reschedule` | 4 | 의존성·자동 리스케줄(push-only, --from 생략 시 프로젝트 전체, 영업일 길이 보존·공휴일 건너뜀) |
| **`atlas_plan_context`** | 1 | ⭐ 용량인지 계획 번들(작업+의존성+배정+자원+진단, 상시형이면 처리 건수) 1콜. `cli-docs/scheduling.md` |
| `atlas_calendar_list` / `atlas_calendar_update` | 2 | 근무 달력(공휴일) — 조회 / set·add·remove·workday·unworkday. 반영을 바꾸기 전에 사용자에게 물을 것. [`scheduling.md`](./scheduling.md) §6 |
| `atlas_meeting_promote_action` | 1 | 회의록 ActionItem → Issue/WBS 승격 |
| `atlas_meeting_promote_decision` | 1 | 회의록 결정 사항(index) → 결정 기록 (출처·결정일·협의자 자동) |
| `atlas_todo_*` (list/get/create/update/complete/delete) + **`atlas_my_work`** | 7 | 독립 TODO(+반복) + 통합 '내 업무'(미완 WBS/이슈/TODO) |
| `atlas_wbs_devinfo_links` / `atlas_devinfo_wbs_links` / `atlas_wbs_link_devinfo` / `atlas_wbs_unlink_devinfo` | 4 | WBS ↔ 업무 정보 연결 |
| `atlas_wbs_issue_links` / `atlas_issue_wbs_links` / `atlas_issue_link_wbs` / `atlas_issue_unlink_wbs` | 4 | Issue ↔ WBS 연결 (type: RelatesTo/Blocks/ParentOf) |
| `atlas_search` | 1 | 전체 텍스트 검색(엔티티 횡단) |

> **`atlas_wbs_context(wbsItemId, includeChildren?, includeDevInfo?, includeIssues?, includeChangeLogs?, includeDecisions?)`** — 에이전트 개발 워크플로우의 중심. item·children·relatedDevInfo(filePath=깃 경로·content=스펙)·relatedIssues·sourceChangeLogs·decisions(유효한 결정) 를 1콜로. 절차: [`agentic-workflow.md`](./agentic-workflow.md).

### 셰이핑·필터 파라미터 (모든 `*_list`)
- 필터: 위 표의 각 파라미터(enum 다중은 배열 `statuses=["Open","InProgress"]`, `open=true` 편의 등). 의미는 CLI 와 동일 — [`common.md`](./common.md) 참조.
- 출력 셰이핑: `count`(bool, 개수만) · `limit`(int) · `brief`(bool) · `fields`(쉼표문자열). 토큰 절감.
- `update` 는 null 필드 = 기존 값 유지. `wbs_move` 는 `root=true` 로 root 화.

### ActionItems (회의록)
`atlas_meeting_create`/`_update` 의 `actionItemsJson` 에 JSON 배열 문자열:
```
[{"id":"a1","content":"검증 완료","assignee":"sinwoo","deadline":"2026-05-25"}]
```
MCP 는 구조화 인자라 CLI 의 PowerShell escape 함정이 없다.

## 언제 CLI vs MCP

| 시나리오 | 권장 | 이유 |
|---|---|---|
| **Claude Code 세션 (단건·대량 모두)** | **스킬 + CLI** | 도구 목록을 대화마다 싣지 않는다. 스킬이 순서·규약을 준다 |
| 대량 일괄 입력/조회 (N≥10) | **CLI** | 스크립트 한 번 = N 호출. MCP 는 호출마다 인자/응답 토큰 누적 |
| 타깃 조회 ("진행 중 업무 중 오늘 기간 내") | **CLI** | 필터·셰이핑은 양쪽 동일. 토큰 더 줄이려면 `--count`/`--brief`/`--fields` |
| CI/CD·cron·셸 자동화 | **CLI** | exit code + stdout JSON |
| 한글 본문·긴 인자 | **CLI + 파일** | `--*-file <임시파일>` 로 넘기면 escape 함정이 없다([`common.md`](./common.md)) |
| 셸이 없는 클라이언트 (Claude Desktop 등) | **MCP** | 셸이 없으면 MCP 가 유일한 통로 |

## 주의
- **stdio 순수성**: stdout 오염 금지(로깅 ClearProviders). PR 시 `Console.WriteLine` 추가 금지.
- WAL: Atlas.exe / Cli / Mcp 셋 다 같은 DB 동시 사용 안전. GUI 는 다음 새로고침에 반영.
- 새 도구(`atlas_search`·필터 파라미터 등)는 **새 Atlas-Mcp.exe** 라 재등록/재시작 후 노출.

## 다른 머신에서 인식시키기

1. **스킬 + CLI**: Atlas 설정 › 시스템 › Claude Code 연동에서 스킬 '설치'와(Store 가 아니면) '명령어 등록' — 또는 `atlas-cli skill install`. 1회.
2. (선택) `~/.claude/settings.json` 의 `permissions.allow` 에 `"Bash(atlas-cli *)"` — CLI 실행 prompt 회피(스킬의 `allowed-tools` 가 이미 같은 범위를 연다).
3. (차선) 셸 없는 클라이언트도 쓸 거면 MCP 등록: 설정 화면 '등록' 또는 `claude mcp add --scope user atlas atlas-mcp` (Store).
