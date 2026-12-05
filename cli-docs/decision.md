# decision — 결정 기록 (무엇을 왜 정했나)

공통 규약: [`common.md`](./common.md).

> **언제 쓰나** — 일정·범위·기술 방식·인력·비용·기준계획처럼 **프로젝트의 방향을 정했을 때**. 무엇으로 정했는지(`--content`)와 함께 **왜**(`--background`)·**버린 대안**(`--alternatives`)을 남기면 나중에 근거를 바로 찾는다.
> **쓰지 않는 것** — 작업 완료 기록(→ WBS 상태·서브태스크가 업무일지에 자동 기록), 설계 메모·접속 정보(→ 업무정보 `devinfo`). 변경이력(`changelog`)은 예전 방식의 기록으로 남아 있다.
> 상태: `Proposed`(제안) → `Accepted`(확정). 무효가 되면 `withdraw`(철회). 확정된 결정은 오타 정도만 고치고, 내용이 바뀌면 새 결정을 만든다(대체 사슬은 다음 단계에서 지원).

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
atlas-cli decision update --id N [...]                # 지정한 옵션만. --wbs/--issue/--devinfo 는 목록 전체 교체
atlas-cli decision withdraw --id N [--reason "..."]   # 제안·확정만
atlas-cli decision link   --id N [--wbs W] [--issue I] [--devinfo D]
atlas-cli decision unlink --id N [--wbs W] [--issue I] [--devinfo D]
atlas-cli decision delete --id N                      # 무효가 된 결정은 delete 대신 withdraw 권장
```

규칙 위반(제목·내용 없음, 확정인데 결정일 없음, 다른 프로젝트 항목 연결 등)은 `{"error":"...","code":"invalid"}` + exit 1.

예:
```powershell
atlas-cli decision create --project 3 --title "로그인은 사내 SSO" --type Technical --date today `
  --content-file decided.md --background-file why.md --wbs 52,53 --issue 41 --decider "김민지"
atlas-cli decision list --project 3 --review-due
atlas-cli wbs context --id 52          # decisions 에 이 작업의 유효한 결정이 함께 나온다
```

## MCP

`atlas_decision_list|get|create|update|withdraw|link|unlink|delete` — 인자는 CLI 와 같다(`link`/`unlink` 는 `kind`=Wbs|Issue|DevInfo + `targetId`). [`mcp.md`](./mcp.md)
