---
name: atlas
description: >-
  Atlas 프로젝트 관리 데이터(projects · WBS 작업 · 이슈 · 업무정보/Work info · 깃 저장소 · 회의록 · 변경이력)를
  atlas-cli(셸, 기본) 또는 atlas-mcp(MCP, 셸 없는 클라이언트용)로 조회·생성·갱신한다. 특정 WBS 작업의 개발 컨텍스트(연결 자료·깃 저장소 경로·관련 이슈·변경이력)를
  한 번에 모으거나, 상태·기간·담당자로 타깃 필터 조회하거나, 작업/이슈 상태를 갱신할 때 사용.
  "atlas-cli로 …", "Atlas의 … 프로젝트/작업/WBS/이슈 …", "이 작업 관련 정보 참고해 개발" 같은 요청에 적용.
allowed-tools: Bash(atlas-cli *)
user-invocable: true
disable-model-invocation: false
---

# Atlas — atlas-cli / atlas-mcp 사용 가이드

Atlas 는 로컬 우선 프로젝트 관리 앱. 외부 자동화 진입로 두 가지(같은 SQLite·같은 비즈니스 룰 공유):
- **`atlas-cli`** (셸) — **Claude Code 기본 진입로.** 이 스킬의 모든 레시피는 CLI 기준. Store 설치본은 PATH 에 `atlas-cli`, 그 외는 Atlas 설정 › 시스템 › Claude Code 연동 › '명령어 등록' 후 `atlas-cli`(등록 전이면 `Atlas-Cli.exe` 절대경로).
- **`atlas-mcp`** (MCP 도구) — 셸이 없는 클라이언트(Claude Desktop 등)용 차선. 이미 등록돼 있으면 `atlas_*` 도구를 써도 되지만, 도구 목록이 대화마다 실리므로 Claude Code 에서는 CLI 를 우선한다.

데이터 폴더는 `%LOCALAPPDATA%\Atlas\config.json` 의 `dataFolder` 에서 자동 발견(Atlas.exe 와 동일 DB, 동시 사용 안전).

## PowerShell 한글 입출력 (세션당 1회 — 필수)

```powershell
$OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
```
한글 본문 입력은 인라인 인자 대신 파일/stdin(`--*-file PATH|-`) 권장.

## ⭐ 개발 작업 워크플로우 ("A프로젝트 B업무 관련 정보 참고해 개발")

```
프로젝트/작업 찾기 → 컨텍스트 한 방 → 실제 저장소에서 개발 → 상태·기록 갱신
```

1. **찾기**
   ```
   atlas-cli project list --keyword "A" --fields id,name      # A 의 projectId
   atlas-cli wbs list --project <pid> --keyword "B" --brief    # B 의 WBS id
   atlas-cli search "키워드" --project <pid>                    # 막연하면 전체 텍스트 검색
   ```
2. **⭐ 컨텍스트 한 방** — "관련 정보 참고"가 1콜로 끝남:
   ```
   atlas-cli wbs context --id <wbsId>
   ```
   반환: `item`(본문+`notes` 스펙) · `children` · `relatedDevInfo`(연결 업무정보 풀 DTO — **GitRepo `filePath`=로컬 저장소 경로**, Markdown `content`=스펙, Link `url`) · `relatedIssues` · `sourceChangeLogs`(이 작업 출처 이력). 토큰 줄이려면 `--no-devinfo` 등.
3. **개발** — `relatedDevInfo` 중 `"type":"GitRepo"` 의 `filePath` 가 로컬 git 저장소. 그 경로로 가서 **자기 파일/Git 툴로 직접** 코드 읽기·수정·빌드·테스트(Atlas 는 컨텍스트·추적 허브, 코드 환경 아님). 저장소가 여러 개일 수 있음.
4. **상태·기록 갱신**
   ```
   atlas-cli wbs update --id <wbsId> --status Done          # 완료 → 업무일지에 자동 기록
   atlas-cli wbs subtask add --wbs <wbsId> --title "..."     # 굵직한 세부 단계(선택) → done 하면 일지에 (세부) 줄
   atlas-cli issue update --id <issueId> --status Resolved   # 관련 이슈 있었다면
   ```
   **어디에 남기나**: 한 일 = WBS 상태·서브태스크(→ 업무일지 자동) · 오래 참조할 설계 기록·접속 정보 = 업무정보(`devinfo create`) · **결정 기록(`decision`) = 무엇을 왜 정했을 때**(일정·범위·기술 방식 등 — 뒤집으면 `decision supersede`). 작업 완료마다 쓰지 않는다. 변경이력(`changelog`)은 예전 방식의 기록 — 새로 쓰지 않는다.
5. **관리(사용자)**: `wbs list --open --brief`, `issue list --open --count`, `worklog week --project <pid>` 또는 Atlas GUI.

## 필터 / 출력 셰이핑 (모든 `list` 공통 — 전체 dump 금지)

필터는 DB-side. 같은 개념 = 같은 플래그.
- `--status A,B`(다중, 콤마/반복) · `--open`(미해결/미완) · `--active-on today|YYYY-MM-DD`(그 날 진행 중, WBS·프로젝트).
- 날짜 범위 `--due-from/-to`·`--from/-to`·`--start-from`·`--updated-to` 등(to 는 해당일 포함).
- `--type/--impact/--priority`(다중) · `--tag`(AND) · `--assignee-id`/`--assignee-name` · `--overdue` · `--milestone` · `--kind`(WBS 역할) · `--source-issue/-wbs` · `--keyword`.
- **셰이핑(토큰 절감)**: `--count`(개수만) · `--limit N` · `--brief`(핵심 필드) · `--fields a,b,c`.

예: `atlas-cli issue list --project 1 --open --priority High --count` / `atlas-cli wbs list --project 1 --status InProgress --active-on today`.

> WBS `list` 는 필터/셰이핑 없으면 트리(root+children), 있으면 평면(각 항목 `parentId` 포함).

## WBS 역할 — 작업(Task) vs 그룹(Group)

WBS 항목은 `kind` 를 갖는다. **구조(자식 유무)와 별개 축**이다.

- **`Task`** — 1급 작업. 자식이 있어도(= 상위 작업) 모든 지표에 **1건으로 잡힌다**.
- **`Group`** — 묶기 전용. 완료율·잔여·지연·미할당·용량·번업 **전부에서 제외**되고, 상태·기간·진행률은 **자손 Task 에서 파생**한다. 자기 상태/담당자/공수는 보존되지만 무시된다.

에이전트가 알아야 할 것:
- **지표가 세는 것과 같은 집합을 보려면 `--kind Task`.** 그냥 `wbs list` 하면 그룹까지 나온다.
- 하위 작업을 만들면 부모가 **자동으로 Group 으로 승격**된다. 그 부모가 실제 일감이면 `wbs update --id <부모> --kind Task` 로 되돌린다.
- `wbs update` 에서 `--kind` 를 **생략하면 역할은 안 바뀐다**(다른 필드와 달리 '미지정 = 미변경').
- 그룹에 담당자·공수를 넣어도 용량 계획·미할당 큐에 반영되지 않는다.

## CLI vs MCP

- **Claude Code 에서는 CLI 가 기본** — 단건이든 대량이든 `atlas-cli`. 한글 본문은 인라인 인자 대신 `--*-file <임시파일>`(위 인코딩 절)로 넘기면 escape 함정이 없다.
- **MCP(`atlas_*`)는 차선** — 셸이 없는 클라이언트용. 도구 목록이 대화마다 실려 토큰을 더 쓴다. 이미 등록된 세션에서 쓰는 건 무방.
- 맥락 수집은 어느 쪽이든 **`wbs context` / `atlas_wbs_context`** 우선.

## 명령 인덱스 (정확한 플래그는 `atlas-cli <verb> <action> --help`)

```
project  list|get|create|update|delete|open-work|close-open-work|throughput   # --kind Scheduled|Ongoing (상시형 = 주별 처리 건수)
issue    list|get|create|update|delete|wbs-links
wbs      list|get|create|update|move|delete|context|devinfo-links|issue-links|link-devinfo|unlink-devinfo|link-issue|unlink-issue
wbs      link-dep|unlink-dep|deps|reschedule|assign|assignments|baseline|backfill-assignments  # 의존성·자동일정·배정·기준선
plan     context --project N                          # ⭐ 용량인지 계획 번들(작업+의존성+배정+자원+진단) 1콜
calendar show|set|list|add|remove|workday|import-ics   # 근무 달력(공휴일) — 반영 on/off 는 사용자에게 묻고
devinfo  list|get|create|update|delete|tags|wbs-links
meeting  list|get|create|update|delete|promote        # promote: ActionItem → Issue/WBS, 결정 사항(--index) → 결정 기록
decision list|get|create|update|supersede|chain|withdraw|link|unlink|delete  # 결정 기록 — 무엇을 왜 정했나·대체 사슬 (cli-docs/decision.md)
changelog list|get|create|update|delete|to-worklog  # 예전 기록. to-worklog = 작업 기록성 변경이력을 업무일지로
worklog  week|upsert
resource list|get|create|update|delete|assignments|capacity|utilization|availability  # capacity/utilization: 시간기반 용량·가동률
template list|get|create|update|delete|apply|from-project
search   <query> [--project N] [--type ...] [--limit N]
```

심화(엔티티별 전체 플래그·예시)는 Atlas 레포의 `cli-docs/<기능>.md`(또는 CLI 옆 동봉본) / `cli-docs/agentic-workflow.md`.
용량·일정 지능·plan context·회의록 승격은 **`cli-docs/scheduling.md`**. 용량인지 리스케줄은 `plan context` → 검토 → `wbs reschedule --apply`.

## 업무 연동 & 커맨드

Atlas를 **업무 시스템 오브 레코드**로 쓰면 개발 산출물이 데이터로 연결된다(정책: **`cli-docs/integration.md`**). 매핑: 일정→WBS(완료는 업무일지 자동) · 세부 단계→서브태스크 · repo/설계 기록/접속 정보→DevInfo(GitRepo/Markdown/Link) · **결정→Decision**(`decision create --wbs`, 뒤집으면 `supersede`) · 이슈→Issue · 대화·결정→Meeting. 한 작업 중심으로 링크되어 `wbs context --id W` 한 방 복원이 판정 기준.

`atlas-cli skill install`(또는 Atlas 설정 › 시스템 › Claude Code 연동 › 스킬 '설치')이 함께 설치하는 슬래시 커맨드(기존 설정 무침습, `atlas-` 프리픽스):
- **`/atlas-log <완료 작업>`** — WBS Done(→업무일지) + 세부 단계 서브태스크 + repo/문서 DevInfo 등록·연결, 작업 중 무엇을 정했다면 `decision create --wbs`(워크플로 무관).
- **`/atlas-meeting [주제]`** — 대화·최종 결정을 회의록으로 기록 + 결정은 결정 기록으로(`meeting promote --to decision`), ActionItem 은 WBS/이슈로 승격.
- **`/atlas-meeting-summary [id|주제]`** — 저장된 회의록을 읽어 요약·결정·액션아이템 자동 정리(앱 AI 요약 대체, get→요약→update).
- **`/atlas-sync`** — 설치 버전 확인 후 스킬·커맨드 갱신, 신규 verb/도구 보고.

> 커맨드는 **반복되는 다단계 쓰기 워크플로**만 패키징한다. 조회·단일 호출·컨텍스트 수집(`wbs context`·`list`·`plan context`·`todo my-work`·`search`)은 커맨드가 아니라 **이 스킬 + 자연어**로 — 최소·무침습 유지.

## 주의
- 포터블/절대경로로 호출하면 위 `allowed-tools` 가 안 맞을 수 있음 — 그 경우 settings 권한에 `Bash(*Atlas-Cli.exe *)` 추가.
- 신규 MCP 도구는 새 `Atlas-Mcp.exe` 재등록 후 노출.
- 커맨드는 `~/.claude/commands/atlas-*.md` 로 설치되며 사용자가 자유롭게 수정/삭제 가능(기존 커맨드·CLAUDE.md·settings 불변).
