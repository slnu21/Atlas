using ProjectManager.Core.Domain;

namespace ProjectManager.Core.DTOs;

public record ChangeLogDto(
    int Id, int ProjectId, DateTime Date,
    string Content, ImpactLevel Impact,
    string RelatedDocLinks,
    int? SourceIssueId, string? SourceIssueTitle,
    int? SourceWbsItemId, string? SourceWbsItemName,
    string CreatedBy, string UpdatedBy,
    DateTime CreatedAt, DateTime UpdatedAt,
    bool IsFavorite = false);

public record CreateChangeLogDto(
    int ProjectId, DateTime Date, string Content,
    ImpactLevel Impact, string RelatedDocLinks,
    int? SourceIssueId, int? SourceWbsItemId);

public record UpdateChangeLogDto(
    DateTime Date, string Content,
    ImpactLevel Impact, string RelatedDocLinks,
    int? SourceIssueId, int? SourceWbsItemId,
    DateTime UpdatedAt);

// 역방향 카운트 — Issue/WBS 행에 "이 항목이 출처인 변경이력 N건" 배지용.
public record ChangeLogSourceCountsDto(
    IReadOnlyDictionary<int, int> ByIssueId,
    IReadOnlyDictionary<int, int> ByWbsItemId);

// 변경이력 정리(#7 2단계) — 작업 기록처럼 쌓인 변경이력을 그날 업무일지 '한 일'로 옮긴다.
public record ChangeLogToWorkLogDto(IReadOnlyList<int> Ids, bool DeleteOriginals = true);

/// <summary>Moved = 옮긴 변경이력 ID, Skipped = 없거나 다른 프로젝트·옮길 내용이 없는 ID, Dates = 줄이 들어간 업무일지 날짜.</summary>
public record ChangeLogToWorkLogResultDto(IReadOnlyList<int> Moved, IReadOnlyList<int> Skipped, IReadOnlyList<DateTime> Dates, bool DeletedOriginals);
