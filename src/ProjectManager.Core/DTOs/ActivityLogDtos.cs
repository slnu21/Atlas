using ProjectManager.Core.Domain;

namespace ProjectManager.Core.DTOs;

public record ActivityLogDto(
    int Id,
    int? ProjectId,
    string? ProjectName,
    string EntityType,
    int EntityId,
    string EntityTitle,
    ActivityAction Action,
    string Actor,
    DateTime Timestamp,
    IReadOnlyDictionary<string, ActivityChangeValue>? ChangedFields);

public record ActivityChangeValue(string Old, string New);

// 프로젝트 맵 '활동 맥박' — 어느 항목이 언제 손댔는지만(본문·diff 없음). 서브태스크 활동은 부모 작업(WbsItem)으로 접어 보낸다.
public record ActivityPulseDto(string EntityType, int EntityId, DateTime Timestamp);

// 작업 리듬(회고·대시보드) — 활동 기록 한 줄에서 리듬에 필요한 것만. 저장소가 돌려주고 ActivityRhythm 이 묶는다.
public record ActivityRhythmRow(DateTime Timestamp, string EntityType, ActivityAction Action, string Actor);

// 작업 리듬 한 칸 = 한 사람의 10분 활동 시간대(UTC 시작 시각). Kind 는 그 칸에서 가장 많이 손댄 종류
// (task|issue|meeting|decision|change|doc|worklog|other), Count 는 묶인 기록 수.
// 기록을 그대로 세지 않고 칸으로 묶는 이유: 업무일지 자동 기록·백업 가져오기처럼 한순간에 기록이 몰리는 일이 리듬을 부풀리지 않게.
public record ActivityRhythmSlotDto(DateTime SlotUtc, string Actor, string Kind, int Count);

// 전역 활동 피드 필터 — Controller 가 쿼리스트링에서 조립해 Service/Repo 로 패스.
// 다중값(EntityTypes/Actions/Actors)은 콤마 구분. 모든 필터는 null/빈 배열이면 미적용.
public record ActivityFilter(
    int? ProjectId,
    IReadOnlyList<string>? EntityTypes,
    IReadOnlyList<ActivityAction>? Actions,
    IReadOnlyList<string>? Actors,
    DateTime? FromUtc,
    DateTime? ToUtc,
    int Limit,
    int Offset);
