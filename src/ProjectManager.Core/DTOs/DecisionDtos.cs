using ProjectManager.Core.Domain;

namespace ProjectManager.Core.DTOs;

// 결정 기록(GitHub #7) DTO. 연결(작업·이슈·업무 정보)은 제목·상태까지 담아 상세·목록에서 바로 그린다.
public record DecisionLinkRefDto(int Id, string Title, string? Status);

public record DecisionDto(
    int Id, int ProjectId, string Title,
    DecisionType Type, DecisionStatus Status, DateTime? DecidedDate,
    string Content, string Background, string Alternatives, string EvidenceLinks,
    int? SourceMeetingId, string? SourceMeetingTopic, DateTime? SourceMeetingDate, string SourceText,
    int? DeciderResourceId, string DeciderName, string Consulted,
    ImpactLevel Impact, string ReviewCondition, DateTime? ReviewDate,
    string WithdrawnReason,
    int? SupersedesId, int? SupersededById, int? WbsVersionId, int? FromChangeLogId,
    IReadOnlyList<DecisionLinkRefDto> WbsItems,
    IReadOnlyList<DecisionLinkRefDto> Issues,
    IReadOnlyList<DecisionLinkRefDto> DevInfoItems,
    string CreatedBy, string UpdatedBy, DateTime CreatedAt, DateTime UpdatedAt);

// 링크 Id 목록은 null = 그대로(수정 시), 빈 목록 = 모두 해제.
public record CreateDecisionDto(
    int ProjectId, string Title, DecisionType Type, DecisionStatus Status, DateTime? DecidedDate,
    string Content, string? Background = null, string? Alternatives = null, string? EvidenceLinks = null,
    int? SourceMeetingId = null, string? SourceText = null,
    int? DeciderResourceId = null, string? DeciderName = null, string? Consulted = null,
    ImpactLevel Impact = ImpactLevel.Medium, string? ReviewCondition = null, DateTime? ReviewDate = null,
    IReadOnlyList<int>? WbsItemIds = null, IReadOnlyList<int>? IssueIds = null, IReadOnlyList<int>? DevInfoItemIds = null,
    int? FromChangeLogId = null);

public record UpdateDecisionDto(
    string Title, DecisionType Type, DecisionStatus Status, DateTime? DecidedDate,
    string Content, string? Background, string? Alternatives, string? EvidenceLinks,
    int? SourceMeetingId, string? SourceText,
    int? DeciderResourceId, string? DeciderName, string? Consulted,
    ImpactLevel Impact, string? ReviewCondition, DateTime? ReviewDate,
    DateTime UpdatedAt,
    IReadOnlyList<int>? WbsItemIds = null, IReadOnlyList<int>? IssueIds = null, IReadOnlyList<int>? DevInfoItemIds = null);

public record WithdrawDecisionDto(string? Reason);

public enum DecisionLinkKind { Wbs, Issue, DevInfo }

public record DecisionLinkDto(DecisionLinkKind Kind, int TargetId);

/// <summary>회의록 결정 사항 한 건을 결정 기록으로 — Index 는 결정 사항 목록의 0-기반 위치. 나머지는 비우면 기본값(제목=문장, 확정).</summary>
/// Text 를 주면 그 위치의 문장이 Text 와 같은지 확인하고, 다르면 Text 로 위치를 다시 찾는다(그사이 회의록이 고쳐졌을 때).
public record PromoteMeetingDecisionDto(int Index, string? Title = null, DecisionType? Type = null, DecisionStatus? Status = null, string? Text = null);
