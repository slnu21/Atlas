# project — 프로젝트

공통 규약: [`common.md`](./common.md). 전역 명령(특정 프로젝트 스코프 없음).

## list — 조회 (필터 + 셰이핑)

```
atlas-cli project list
  [--status Planned,Waiting,InProgress,Done,Maintenance]   # 다중
  [--open]                                                 # 진행/대기 중만(완료·유지보수 제외)
  [--active-on today|YYYY-MM-DD]                            # 그 날 진행 중(시작<=날짜<=종료)
  [--start-from/-to YYYY-MM-DD] [--end-from/-to YYYY-MM-DD]
  [--category "..."]                                        # 구분 부분일치(과제·내부·사업 등)
  [--keyword "..."]                                         # 이름·설명·목표 부분일치
  [--kind Scheduled|Ongoing]                                # 유형: 일정형 / 상시형
  [--count|--limit N|--brief|--fields a,b,c]
```

예:
```powershell
atlas-cli project list --open --brief
atlas-cli project list --active-on today --fields id,name,status
atlas-cli project list --category 사업 --count
```
`--brief` 필드: `id, name, status, kind, category, startDate, endDate`.

## get / create / update / delete

```
atlas-cli project get --id N
atlas-cli project create --name "..."
  [--category 과제|내부|사업 --description ... --goal ...
   --status Waiting|InProgress|Done|Maintenance
   --start YYYY-MM-DD --end YYYY-MM-DD --budget DEC
   --participants "..." --deliverables "..." --links "..."
   --git "C:\path\to\repo"      # 레거시 깃 경로(현재는 업무 정보 GitRepo 타입 권장 — devinfo.md)
   --completed YYYY-MM-DD
   --kind Scheduled|Ongoing]    # 기본 Scheduled(일정형)
atlas-cli project update --id N [...]    # 부분 갱신 (--kind 생략 시 유형 유지)
atlas-cli project delete --id N
```

## 유형 — 일정형 / 상시형 · throughput

`kind` = `Scheduled`(일정형, 기본) | `Ongoing`(상시형 — 운영·요청·유지보수처럼 끝없이 들어오는 일).

- **일정형**: 진척률·지연·D-day·번업으로 본다(지금까지와 같음).
- **상시형**: 진척률·번업·소진 예측·회고 비교에서 빠지고, **주별 처리 건수**(완료 작업 + 해결 이슈)와 **열린 일**(미완 작업 + 미해결 이슈)로 본다. 작업별 마감 임박·초과 알림, 업무일지, 내 작업은 그대로. 종료일은 선택. 멈춤 = 열린 일이 있는데 4주 연속 처리 0.
- 유형을 바꿔도 작업·이슈 데이터는 그대로이고 보여 주는 지표만 달라진다. 기존 '유지보수' 상태(일정형이 끝난 뒤 단계)와는 별개.

```
atlas-cli project throughput [--id N]    # 생략 시 모든 상시형
```
결과: `thisWeek`(작업 `thisWeekTasks` + 이슈 `thisWeekIssues`) · `weekly`(최근 8주, 오래된 주 → 이번 주) · `weeklyAverage`(이번 주 뺀 평균) · `open` · `openDelta`(이번 주 시작 대비) · `agedOpen`(30일 넘게 열린 일) · `stalled` · `lastDone`. 주는 월요일 시작.
상시형이면 `plan context` 결과에도 `throughput` 이 붙는다.

## 완료 전환과 남은 작업 — open-work / close-open-work / update --open-work

프로젝트를 **Done 으로 바꿀 때 미완 WBS 작업**(그룹 제외, 완료·중단 아님)이 남아 있으면 처리 방법을 정해야 한다.
정하지 않으면 `open_work` 오류로 거절된다 — 완료 프로젝트에 미완 작업이 조용히 남아 지연 지표에 계속 잡히던 문제 방지.

```
atlas-cli project open-work --id N                            # 남은 작업 건수 + 마감일 순 최대 10건
atlas-cli project update --id N --status Done --open-work Keep|Complete|Suspend
atlas-cli project close-open-work --id N --action Complete|Suspend   # 이미 완료된 프로젝트의 남은 작업 정리
```

- `Complete` = 일괄 완료(실적 완료일이 비어 있으면 프로젝트 완료일) · `Suspend` = 일괄 중단(완료율 분모에서도 빠짐) · `Keep` = 그대로.
- **에이전트는 처리 방법을 임의로 고르지 말고** `open-work` 결과를 보여 주고 사용자에게 물을 것.
- 일괄 정리는 업무일지에 남기지 않는다(정리는 '오늘 한 일'이 아님). 활동 기록에는 남는다.
- 완료(Done) 프로젝트의 작업·이슈는 주의 피드·위험 목록에서 빠진다(Keep 으로 둔 경우 포함).

> status 기본 Waiting. `--git` 는 레거시 — 깃 이력은 이제 업무 정보의 GitRepo 타입으로 관리(여러 저장소 가능).
> **계획 vs 실적**: `--start`/`--end` = 계획 일자. `--completed`(completedDate) = 실제 완료일 — Done 전환 시 오늘로 자동 스탬프·직접 보정 가능·해제 시 클리어. 프로젝트 회고(완료 프로젝트 비교)의 지연 측정 기준.
