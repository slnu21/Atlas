---
description: 완료한 작업 단위를 Atlas에 기록 — WBS 상태(→업무일지)·세부 단계·업무정보(repo/문서) 연결, 작업 중 방향을 정했으면 결정 기록
argument-hint: <완료한 작업 요약>
allowed-tools: Bash, PowerShell, Read, Write
---

# /atlas-log — 완료 작업을 Atlas에 기록

인자(완료 작업 요약): **$ARGUMENTS**

방금 끝낸 작업 단위를 Atlas에 남겨 **데이터 연결성**을 확보한다. 어떤 개발 워크플로를 쓰든(브랜치·데브로그 유무 무관) 독립적으로 동작. 매핑·정책은 atlas 스킬의 `cli-docs/integration.md`.

## 절차

1. **Atlas 가용성**: `atlas-cli` 없으면 알리고 중단. 현재 repo가 속한 Atlas 프로젝트를 `atlas-cli project list --keyword "<repo/제품명>"`로 확인 — 없으면 **신규 등록 여부 확인** 후 `atlas-cli project create`.
2. **WBS 찾기/생성**: 관련 WBS를 `atlas-cli wbs list --project P --keyword "..."`로 검색. 없으면 `atlas-cli wbs create --project P --name "<작업>" --start <시작일> --status InProgress`.
3. **repo/문서 DevInfo 등록**(없으면):
   - repo → `atlas-cli devinfo create --project P --title "<repo>" --type GitRepo --file-path "<repo 절대경로>"`.
   - 이번 작업의 핵심 설계/개발 문서, **오래 기억해야 할 설계 결정·접속 정보·운영 메모** → `atlas-cli devinfo create --project P --title "..." --type Markdown --content-file <doc>`(또는 `--type Link --url`).
   - 각각 `atlas-cli wbs link-devinfo --id W --devinfo D`로 작업에 연결.
4. **세부 단계**(선택): 작업 중 굵직한 단계는 WBS 를 새로 만들지 말고 서브태스크로 — `atlas-cli wbs subtask add --wbs W --title "..."` → `atlas-cli wbs subtask done --id S`. 업무일지에 작업 줄 아래 `(세부)` 로 남는다.
5. **완료 처리**: `atlas-cli wbs update --id W --status Done`(완료가 늦었으면 `--completed YYYY-MM-DD`). 업무일지 '한 일'은 자동 기록.
6. **결정 기록 — 작업 중 무엇을 정했을 때만**: 이 작업에서 일정·범위·기술 방식 등을 '무엇으로 왜' 정했으면 `atlas-cli decision create --project P --title "<무엇을 정했나>" --type Technical|Scope|Schedule|... --date <오늘> --content-file <결정.md|-> --background-file <왜.md|-> --wbs W`. 이미 있던 결정을 뒤집었으면 `decision supersede --id <이전> ...`(유형·연결 이어받음). **변경이력(`changelog`)은 쓰지 않는다** — 완료는 WBS 상태·업무정보로 충분하고, 변경이력은 예전 방식의 기록이다. 애매하면 사용자에게 묻는다.
7. **이슈**(있었으면): `atlas-cli issue update --id I --status Resolved`, 미연결이면 `atlas-cli wbs link-issue --id W --issue I`.
8. **검증·보고**: `atlas-cli wbs context --id W`로 WBS + DevInfo(repo/문서) + 이슈(+ 결정)가 한 번에 복원되는지 확인하고 요약 보고.

> PowerShell 한글 I/O는 세션당 UTF-8 설정 + 파일/stdin(`--*-file -`) 권장. 신규 프로젝트 등록·대량 생성은 요약 제시 후 진행.
