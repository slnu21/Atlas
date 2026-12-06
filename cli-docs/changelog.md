# changelog — 변경이력 (방향 전환 기록)

공통 규약: [`common.md`](./common.md).

> **언제 쓰나** — 프로젝트의 **원래 방향에서 주요한 변화가 생겼을 때만**: 범위 추가·삭제, 목표 변경, 일정 기준 재설정, 설계 방향 전환, 큰 결정의 번복. 본문은 「변경 전 / 변경 후 / 사유 / 영향」.
> **쓰지 않는 것** — 일반 작업 완료·커밋 단위 기록(→ WBS 상태·서브태스크가 업무일지에 자동 기록), 설계 메모·접속 정보(→ 업무정보 `devinfo`). 작업마다 쓰면 커밋 로그가 되어 정작 방향 전환을 찾을 수 없다(GitHub #5).
> 등록하면 그날 업무일지 '한 일'에도 `- [방향 전환] <첫 줄>` 이 남는다.

## list — 조회 (필터 + 셰이핑)

```
atlas-cli changelog list --project N
  [--impact Low,Medium,High,Critical]   # 다중
  [--from YYYY-MM-DD] [--to YYYY-MM-DD]  # 날짜 범위
  [--source-issue N]                     # 출처 Issue ID
  [--source-wbs N]                       # 출처 WBS 항목 ID
  [--keyword "..."]                      # 내용 부분일치
  [--count|--limit N|--brief|--fields a,b,c]
```
`--brief` 필드: `id, projectId, date, impact` (큰 `content` 는 제외 — 상세는 `get --id` 또는 `--fields ...,content`).

예:
```powershell
atlas-cli changelog list --project 1 --impact High,Critical --from 2026-06-01
atlas-cli changelog list --project 1 --source-issue 42
```

## get / create / update / delete

```
atlas-cli changelog get --id N
atlas-cli changelog create --project N --date YYYY-MM-DD
  [--content "md" | --content-file PATH|-
   --impact Low|Medium|High|Critical
   --related-doc-links "..."
   --source-issue N --source-wbs N]
atlas-cli changelog update --id N [...]
atlas-cli changelog delete --id N
atlas-cli changelog to-worklog --project N --ids 12,15 [--keep]   # 작업 기록성 변경이력 → 그날 업무일지 '한 일'
```

> `to-worklog`: 요약 줄에서 `feat:`·`fix(scope):` 머리말을 떼고 출처 작업·이슈를 괄호로 붙여 그날(주말이면 금요일) 업무일지 '한 일'에 넣는다. 등록 때 남은 `- [방향 전환] …` 줄은 바꿔치기, 같은 줄이 있으면 건너뜀. 기본으로 원본을 **삭제**(`--keep` 이면 남김). 결과: `moved`·`skipped`(없음·다른 프로젝트·옮길 내용 없음)·`dates`. 방향 전환이었던 기록은 화면(변경이력 › 정리하기)에서 결정으로 복사한다.

> impact 기본 Low(방향 전환이면 보통 Medium 이상). `--source-issue`/`--source-wbs` 로 어떤 이슈/작업이 이 변경의 원인인지 추적(원본 삭제돼도 changelog 본체는 보존, 출처만 비워짐).
