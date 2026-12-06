# 자원 용량 · 일정 지능 · 계획 컨텍스트 (CLI + MCP)

프로젝트·자원 기준 일정 계획을 에이전트가 다루기 위한 명령. 용량(시간 기반)·작업 의존성·자동 리스케줄·기준선·근무 달력(공휴일)·회의록 승격, 그리고 이 전부를 1콜로 모으는 **plan context** 번들.

> ⚠ **신규 MCP 도구는 재등록 필요**: 아래 MCP 도구(`atlas_plan_context`, `atlas_wbs_*`, `atlas_resource_capacity/utilization`, `atlas_meeting_promote_action` 등)는 `Atlas-Mcp.exe` 재빌드(`publish.ps1`) + `claude mcp` 재등록 + Claude Code 재시작 후에 노출된다. CLI 동사는 재빌드만 하면 된다.

## 1. ⭐ plan context — 용량인지 계획 번들 (먼저 이걸 호출)

리스케줄·자원 배분을 추론할 때 **list 콜 여러 번 대신** 이 한 번으로 프로젝트의 모든 계획 데이터를 모은다 (`wbs context` 의 일정 계획 버전).

```
atlas-cli plan context --project N [--version V] [--no-resources]
# MCP: atlas_plan_context(projectId, versionId?, includeResources?=true)
```

반환: `project` · `tasks`(공수·일정·상태) · `dependencies` · `allocations`(자원 배분%) · `resources`(주당 가용·단가·스킬) · `diagnostics`(마감초과·의존성위반) · 상시형이면 `throughput`(주별 처리 건수).

> 임계경로(CPM) 섹션·`wbs critical-path`·MCP `atlas_wbs_critical_path` 는 v1.38.0 에서 뺐다 — 연결이 적으면 '가장 늦게 끝나는 작업'이 임계로 나와 오해를 불렀다. 정밀 일정 계산은 Cairn 몫.

## 2. 자원 용량 (시간 기반)

```
atlas-cli resource create/update ... --weekly-capacity 40 --cost-rate 5 --bill-rate 8 --skills "백엔드,QA" --active true
atlas-cli resource capacity [--id R] [--weeks 8]        # --id 생략 시 전 자원 히트맵
atlas-cli resource utilization [--weeks 8] [--department 부서]   # 교차 프로젝트 가동률 리포트
atlas-cli resource availability add|list|delete ...     # 휴가·공휴일(용량 차감)
atlas-cli wbs assign --id W --resource <이름|ID> [--allocation 100]   # 구조화 배정 + 배분%
atlas-cli wbs assignments --id W
atlas-cli wbs backfill-assignments                      # 기존 자유텍스트 담당자 → WbsAssignment 일괄 동기화
```
수요 = 작업 공수(`--estimate-hours`)를 일정의 영업일에 배분율대로 분배. 용량 = 주당 가용 − 근무 달력 공휴일 − 휴가. 가동률·과배분 산출. 영업일은 근무 달력(아래 6)을 따른다.

## 3. 작업 의존성 · 자동 리스케줄

```
atlas-cli wbs link-dep --pred P --succ S [--type FinishToStart|StartToStart|FinishToFinish|StartToFinish] [--lag N]
atlas-cli wbs unlink-dep --pred P --succ S
atlas-cli wbs deps --project N            # 또는 --id W (그 작업에 닿는 의존성)
atlas-cli wbs reschedule --project N [--from W] [--apply] [--skip-weekends]
  #  --from 지정 → 그 작업 후행만 / 생략 → 프로젝트 전체. 기본 미리보기, --apply 시 적용 (push-only=늦추기만)
```
의존성 추가 시 사이클·다른 프로젝트는 거부. 리스케줄은 **영업일 길이**를 보존하며(주말·공휴일을 넘겨도 작업이 늘거나 줄지 않음) 의존성 충족하도록 후행을 뒤로 민다. `--skip-weekends false` 면 달력일 기준.

**propose → apply 패턴**(안전): `reschedule`(--apply 없이)로 이동 목록을 받아 검토 → 확인되면 같은 명령에 `--apply`. 적용은 `WbsService.UpdateAsync` 경유라 동시성 토큰·완료 스탬프·동기화가 보존된다. 결정론 엔진이라 같은 입력=같은 결과.

## 4. 기준선 (baseline)

```
atlas-cli wbs baseline capture --project N [--version V]   # 현재 계획 일정을 기준선으로 박제
atlas-cli wbs baseline clear --project N
```
Gantt '기준선' 토글로 고스트 막대·variance 비교. 시점 스냅샷이 아니라 작업 단위로 현재 계획을 복사(버전 매칭 불필요).

## 6. 근무 달력 — 공휴일

앱 전체에 달력 하나. 켜면 영업일을 세는 모든 곳(진척률 가중치·용량·리스케줄·템플릿 날짜·간트 음영)이 공휴일을 건너뛴다. **작업 날짜는 바꾸지 않는다** — 날짜 사이 영업일 수만 달라진다.

```
atlas-cli calendar show                                   # holidays(on|off|ask) · country(KR|none) · 내장 연도 범위
atlas-cli calendar set [--holidays on|off] [--country KR|none]
atlas-cli calendar list [--year 2027]                     # 그해 내장 평일 공휴일 + 직접·.ics 항목 (source, isWorkday)
atlas-cli calendar list --active [--from D] [--to D]      # 실제 계산에 쓰이는 쉬는 평일
atlas-cli calendar add --date 2027-04-15 --name "창립기념일"   # 회사 휴무일·임시공휴일·선거일
atlas-cli calendar remove --id N
atlas-cli calendar workday --date 2027-05-13 [--undo]     # 내장 공휴일을 근무일로(쉬지 않는 날)
atlas-cli calendar import-ics <file.ics>                  # 이미 있는 날짜는 건너뜀
# MCP: atlas_calendar_list(year?) · atlas_calendar_update(action=set|add|remove|workday|unworkday, ...)
```
- **대한민국 내장 2014~2050** — 규칙 계산(양력 고정일 + 음력 명절은 한국천문연구원 기준 음력, 대체공휴일 규칙). 선거일·임시공휴일은 알려진 것만 내장, 새로 발표되면 `calendar add`.
- `holidays=ask` = 업데이트 후 아직 안 정함(계산은 off). 앱이 처음 실행될 때 영향(가중치가 바뀌는 작업 수 등)을 보여 주고 묻는다. 새로 설치하면 `on`.
- **에이전트는 공휴일 반영을 켜거나 끄기 전에 사용자에게 물을 것**(진척률 숫자가 바뀐다).

## 5. 회의록 ActionItem → 작업 승격 (에이전트 노출)

```
atlas-cli meeting promote --id <회의록ID> --action <uuid> --to issue|wbs
# MCP: atlas_meeting_promote_action(meetingId, actionItemId, target="Issue"|"Wbs")
```
담당자 이름 매칭·마감일 파싱. 이미 승격된 ActionItem 은 거부(중복 가드). UI 전용이던 승격을 CLI/MCP 로 노출.

## 에이전틱 워크플로우 — 용량인지 리스케줄

1. `plan context --project N` 으로 작업·의존성·배정·용량·진단을 1콜 수집
2. `diagnostics` 의 `overdue`/`dependency_violation` 확인
3. `wbs reschedule --project N` (미리보기)로 이동안 검토
4. 확인 후 `wbs reschedule --project N --apply`
5. 과배분은 `resource utilization` / `resource capacity` 로 점검 후 `wbs assign --allocation` 으로 재배분
