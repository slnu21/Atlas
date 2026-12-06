# integration — Atlas를 업무 시스템 오브 레코드로

> 개발 산출물(일정·repo·문서·변경·이슈·결정)을 Atlas에 기록·연결해 **데이터 연결성**을 확보하는 정책. 어떤 개발 워크플로를 쓰든 적용 가능하며, 커맨드 `/atlas-log`·`/atlas-meeting`·`/atlas-sync`가 이를 실행한다. CLI 상세는 각 기능 문서(`wbs.md`·`devinfo.md`·`changelog.md`·`meeting.md`·`agentic-workflow.md`).

## 가용성 분기 (3-way)

- **Atlas 미설치**(`atlas-cli` 없음): 조용히 skip.
- **설치됨 · 현재 프로젝트 미등록**: `atlas-cli project list --keyword "<repo/제품명>"`로 확인 → 없으면 **사용자에게 "Atlas에 신규 등록하고 진행할지" 확인**(조용히 넘어가지 않음). 승인 → `atlas-cli project create --name "<제품명>"`.
- **설치됨 · 등록됨**: 아래 매핑대로 동기화.

## 매핑 (로컬 산출물 → Atlas)

| 로컬 | Atlas 엔티티 | 명령(요지) |
|---|---|---|
| 작업/개발 일정 | **WbsItem** | `wbs create --name --start [--end] --status Planned\|InProgress\|Done` · `wbs update --status` |
| 프로젝트 git repo | **DevInfo GitRepo** | `devinfo create --type GitRepo --file-path "<repo 절대경로>"` |
| 설계/개발 문서 · 기억할 설계 결정 · 접속 정보·운영 메모 | **DevInfo Markdown/Link** | `devinfo create --type Markdown --content-file <doc>` (또는 `--type Link --url`) |
| 한 일(작업 착수·완료) | **업무일지** (자동) | `wbs update --status InProgress\|Done` 이 일지에 기록 |
| 작업 안의 세부 단계 | **WBS 서브태스크** → 업무일지 | `wbs subtask add --wbs W --title` → `wbs subtask done --id S` (WBS 작업을 늘리지 않는다) |
| **결정**(일정·범위·기술 방식 등을 무엇으로 왜 정함) | **Decision(결정 기록)** | `decision create --title --type --content-file --background-file --wbs W` · 뒤집으면 `decision supersede --id <이전>` |
| 이슈 | **Issue** | `issue create` |
| 대화·최종 결정 | **Meeting(회의록)** | `meeting create --topic --decisions --discussion --action-items-file` → 결정은 `meeting promote --to decision --index i` |

**연결(링크)**: `wbs link-devinfo --id W --devinfo D` · `wbs link-issue --id W --issue I [--type RelatesTo|Blocks|ParentOf]` · `meeting promote --id M --action <uuid> --to wbs|issue`.

## 연결성 원칙

한 작업(**WBS**)을 중심으로 repo·문서(DevInfo)·결정·이슈·회의록이 모두 그 WBS에 링크되어 **`atlas-cli wbs context --id W` 한 번으로 전부 복원**되어야 한다. 이것이 데이터 연결성의 판정 기준.

## 언제 기록하나 (워크플로 무관)

- 작업 **착수** 시: WBS를 InProgress로(없으면 생성), `wbs context`로 관련 자료 수집, repo/문서를 DevInfo로 연결.
- 작업 **완료** 시: `/atlas-log` — WBS Done(업무일지 자동) + 세부 단계 서브태스크 + 문서 DevInfo 등록/링크 + 이슈 정리.
- **무엇을 정했을 때**: 결정 기록(`decision create --wbs W`, 뒤집으면 `decision supersede`). 결정 내용·배경(왜)·버린 대안을 남긴다. **일반 작업 완료에는 쓰지 않는다**. 변경이력(`changelog`)은 예전 방식의 기록 — 새로 쓰지 않고, 쌓인 작업 기록은 화면(변경이력 › 정리하기)이나 `changelog to-worklog` 로 업무일지에 옮긴다(GitHub #5·#7).
- **결정/논의**가 오갔을 때: `/atlas-meeting` — 대화·최종 결정을 회의록으로, 결정은 결정 기록으로 승격, ActionItem은 WBS/이슈로 승격.

## 값 / 주의

WBS status `Planned|InProgress|Done`(계획 `--start/--end`, 실제 완료 `--completed`) · ChangeLog impact `Low|Medium|High` · DevInfo type `Markdown|File|Link|GitRepo`(GitRepo=Reference 고정) · Meeting category `Internal|External`. 큰 본문·JSON은 인라인 대신 파일/stdin(`--*-file PATH|-`), PowerShell 한글은 세션당 UTF-8.

**쓰기 정책**: 기존 엔티티의 동기화(상태·서브태스크·링크)는 자동. 결정 기록은 무엇을 정했을 때만, 변경이력은 새로 쓰지 않는다. **신규 프로젝트 등록·회의록 작성·대량 생성은 요약/목록 제시 후 확인**.
