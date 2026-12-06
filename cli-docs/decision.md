# decision — 결정 기록 (무엇을 왜 정했나)

공통 규약: [`common.md`](./common.md).

> **언제 쓰나** — 일정·범위·기술 방식·인력·비용·기준계획처럼 **프로젝트의 방향을 정했을 때**. 무엇으로 정했는지(`--content`)와 함께 **왜**(`--background`)·**버린 대안**(`--alternatives`)을 남기면 나중에 근거를 바로 찾는다.
> **쓰지 않는 것** — 작업 완료 기록(→ WBS 상태·서브태스크가 업무일지에 자동 기록), 설계 메모·접속 정보(→ 업무정보 `devinfo`). 변경이력(`changelog`)은 예전 방식의 기록으로 남아 있다.
> 상태: `Proposed`(제안) → `Accepted`(확정) → 새 결정이 대체하면 `Superseded`(대체됨). 무효가 되면 `withdraw`(철회). **확정된 결정은 오타 정도만 `update` 하고, 내용이 바뀌면 `supersede`** — 변천이 사슬로 남는다.

## list — 조회 (필터 + 셰이핑)

```
atlas-cli decision list --project N
  [--status Proposed,Accepted,Superseded,Withdrawn]   # 기본 = 유효한 것(Proposed,Accepted)
  [--all]                                             # 상태 상관없이 전부
  [--type Schedule,Scope,Technical,Resource,Cost,Baseline,Other]
  [--impact Low,Medium,High,Critical]
  [--from YYYY-MM-DD] [--to YYYY-MM-DD]               # 결정일 범위
  [--wbs W] [--issue I]                               # 이 작업·이슈에 연결된 결정
  [--review-due]                                      # 다시 검토할 날이 지난 결정
  [--meeting M]                                       # 이 회의록에서 승격된 결정
  [--keyword "..."]                                   # 제목·내용·배경·대안
  [--count|--limit N|--brief|--fields a,b,c]
```
정렬: 제안 중(결정일 없음) 먼저, 그다음 결정일 최신순. `--brief` 필드: `id, projectId, title, type, status, decidedDate, impact, reviewDate`.

## get / create / update / withdraw / delete

```
atlas-cli decision get --id N                         # 연결된 작업·이슈·업무 정보 포함
atlas-cli decision create --project N --title "..." --type Technical
  [--content "md" | --content-file PATH|-]            # 결정 내용 (필수)
  [--date YYYY-MM-DD|today]                           # 주면 기본 상태 Accepted, 없으면 Proposed
  [--status Proposed|Accepted]
  [--background "md" | --background-file PATH|-]
  [--alternatives "md" | --alternatives-file PATH|-]
  [--wbs 3,5] [--issue 41] [--devinfo 7]              # 쉼표 또는 반복
  [--meeting M] [--source "메일·면담·POC…"]
  [--decider-resource R | --decider "이름"] [--consulted "..."]
  [--impact Low|Medium|High|Critical] [--evidence-links "..."]
  [--review-condition "..."] [--review-date YYYY-MM-DD]
atlas-cli decision update --id N [...]                # 지정한 옵션만. --wbs/--issue/--devinfo 는 주면 목록 전체 교체, 안 주면 그대로
atlas-cli decision withdraw --id N [--reason "..."]   # 제안·확정만
atlas-cli decision link   --id N [--wbs W] [--issue I] [--devinfo D]
atlas-cli decision unlink --id N [--wbs W] [--issue I] [--devinfo D]
atlas-cli decision delete --id N                      # 무효가 된 결정은 delete 대신 withdraw 권장
```

## supersede / chain — 대체 사슬

```
atlas-cli decision supersede --id <이전> --title "무엇이 바뀌었나" --content "새 결정"
  [--background "왜 바꾸나"]                           # 첫 줄 = 사슬 보기의 '왜 바뀌었나'
  [--status Accepted|Proposed]                        # 기본 Accepted (→ --date 없으면 오늘)
  [--type ...] [--impact ...] [--wbs ..] [--issue ..] [--devinfo ..]   # 안 주면 이전 결정 것을 이어받음
  [create 의 나머지 옵션]
atlas-cli decision chain --id N                       # 사슬 중 아무 결정 → 처음부터 지금까지 순서대로
```
- 새 결정이 **확정**이면 이전 결정은 그 자리에서 `Superseded`. **제안**이면 이전 결정은 확정 그대로 두고, 나중에 새 결정을 확정(`update --status Accepted`)할 때 대체된다.
- 확정된 결정만 대체할 수 있고, 이미 다른 결정(철회 제외)이 대체하고 있으면 거부 — 사슬이 갈라지지 않는다. 그 결정을 대체하라는 메시지에 번호가 나온다.
- 확정된 대체 결정을 `delete` 하면 이전 결정이 확정으로 돌아온다(철회는 되돌리지 않음).
- 본문(`content`·`background`)은 이전 결정에서 가져오지 않는다 — 바뀐 내용만 쓴다.

## 회의록에서 승격 · 변경이력에서 복사

```
atlas-cli meeting promote --id M --to decision --index 0 [--title ..] [--type ..] [--status Proposed]
```
회의록 결정 사항(0부터, `meeting get` 의 decisions 순서) 한 건 → 결정. 출처=회의록, 결정일=회의 날짜, 협의자=참석자, 상태 기본 Accepted. 같은 문장을 두 번 승격하면 거부. 자세히는 [`meeting.md`](./meeting.md).

변경이력 → 결정 복사는 화면(변경이력 › 정리하기)에서 한다. 복사한 결정은 응답의 `fromChangeLogId` 에 원본 변경이력 id 를 가진다(원본은 그대로).

규칙 위반(제목·내용 없음, 확정인데 결정일 없음, 다른 프로젝트 항목 연결 등)은 `{"error":"...","code":"invalid"}` + exit 1.

예:
```powershell
atlas-cli decision create --project 3 --title "로그인은 사내 SSO" --type Technical --date today `
  --content-file decided.md --background-file why.md --wbs 52,53 --issue 41 --decider "김민지"
atlas-cli decision list --project 3 --review-due
atlas-cli wbs context --id 52          # decisions 에 이 작업의 유효한 결정이 함께 나온다
```

## MCP

`atlas_decision_list|get|create|update|supersede|chain|withdraw|link|unlink|delete` — 인자는 CLI 와 같다(`supersede` 는 `previousId`, `link`/`unlink` 는 `kind`=Wbs|Issue|DevInfo + `targetId`). 회의록 승격은 `atlas_meeting_promote_decision(meetingId, index, title?, type?, status?)`. [`mcp.md`](./mcp.md)
