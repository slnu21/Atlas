using System.ComponentModel;
using ModelContextProtocol.Server;
using ProjectManager.Application.Output;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;

namespace ProjectManager.Mcp.Tools;

[McpServerToolType]
public static class ChangeLogTools
{
    [McpServerTool(Name = "atlas_changelog_list", ReadOnly = true, Idempotent = true, OpenWorld = false),
     Description("프로젝트 변경이력 조회 (필터 + 출력 셰이핑). impacts 영향도 다중, from/to 날짜 범위, sourceIssueId/sourceWbsItemId 출처.")]
    public static async Task<string> List(
        ChangeLogService svc,
        [Description("프로젝트 ID")] int projectId,
        [Description("영향도 다중 필터 (Low|Medium|High|Critical)")] ImpactLevel[]? impacts = null,
        [Description("날짜 >= YYYY-MM-DD")] DateTime? from = null,
        [Description("날짜 <= YYYY-MM-DD (해당일 포함)")] DateTime? to = null,
        [Description("출처 Issue ID")] int? sourceIssueId = null,
        [Description("출처 WBS 항목 ID")] int? sourceWbsItemId = null,
        [Description("내용 부분일치")] string? keyword = null,
        [Description("개수만 반환")] bool count = false,
        [Description("최대 N 건")] int? limit = null,
        [Description("축약 필드만")] bool brief = false,
        [Description("쉼표구분 필드만 (예: id,date,impact)")] string? fields = null)
    {
        var filter = new ChangeLogListFilter(
            Impacts: impacts is { Length: > 0 } ? impacts : null,
            From: from, To: to,
            SourceIssueId: sourceIssueId, SourceWbsItemId: sourceWbsItemId,
            Keyword: keyword);
        var list = await svc.GetByProjectAsync(projectId, filter);
        return McpJson.SerializeList(list, McpJson.View(count, limit, brief, fields, BriefPresets.ChangeLog));
    }

    [McpServerTool(Name = "atlas_changelog_get", ReadOnly = true, Idempotent = true, OpenWorld = false), Description("단일 변경이력 조회")]
    public static async Task<string> Get(ChangeLogService svc, int id)
    {
        var dto = await svc.GetByIdAsync(id)
            ?? throw new InvalidOperationException($"ChangeLog {id} 없음");
        return McpJson.Serialize(dto);
    }

    [McpServerTool(Name = "atlas_changelog_create", Destructive = false, OpenWorld = false),
     Description("변경이력(방향 전환 기록) 생성 — 범위·목표·일정 기준·설계 방향이 바뀌었을 때만. 일반 작업 완료에는 쓰지 말 것(WBS 상태·서브태스크가 업무일지에 자동 기록). 본문: 요약/변경 전/변경 후/사유/영향. impact 는 Low|Medium|High|Critical (기본 Low)")]
    public static async Task<string> Create(
        ChangeLogService svc,
        [Description("프로젝트 ID")] int projectId,
        [Description("변경 날짜 YYYY-MM-DD")] DateTime date,
        [Description("내용 (markdown)")] string content,
        [Description("영향도 Low|Medium|High|Critical")] ImpactLevel? impact = null,
        [Description("관련 문서 링크 (자유 문자열)")] string? relatedDocLinks = null,
        [Description("출처 Issue ID")] int? sourceIssueId = null,
        [Description("출처 WBS 항목 ID")] int? sourceWbsItemId = null) =>
        McpJson.Serialize(await svc.CreateAsync(new CreateChangeLogDto(
            ProjectId: projectId,
            Date: date,
            Content: content,
            Impact: impact ?? ImpactLevel.Low,
            RelatedDocLinks: relatedDocLinks ?? string.Empty,
            SourceIssueId: sourceIssueId,
            SourceWbsItemId: sourceWbsItemId)));

    [McpServerTool(Name = "atlas_changelog_update", Destructive = false, Idempotent = true, OpenWorld = false),
     Description("변경이력 부분 갱신 — null 인 필드는 기존 값 유지")]
    public static async Task<string> Update(
        ChangeLogService svc, int id,
        DateTime? date = null, string? content = null,
        ImpactLevel? impact = null, string? relatedDocLinks = null,
        int? sourceIssueId = null, int? sourceWbsItemId = null)
    {
        var existing = await svc.GetByIdAsync(id)
            ?? throw new InvalidOperationException($"ChangeLog {id} 없음");
        var updated = await svc.UpdateAsync(id, new UpdateChangeLogDto(
            Date: date ?? existing.Date,
            Content: content ?? existing.Content,
            Impact: impact ?? existing.Impact,
            RelatedDocLinks: relatedDocLinks ?? existing.RelatedDocLinks,
            SourceIssueId: sourceIssueId ?? existing.SourceIssueId,
            SourceWbsItemId: sourceWbsItemId ?? existing.SourceWbsItemId,
            UpdatedAt: existing.UpdatedAt));
        return McpJson.Serialize(updated);
    }

    [McpServerTool(Name = "atlas_changelog_to_worklog", Destructive = true, OpenWorld = false),
     Description("작업 기록처럼 쓰인 변경이력을 그날 업무일지 '한 일'로 옮긴다 — feat:/fix: 머리말은 떼고 출처 작업·이슈를 괄호로. " +
                 "등록 때 남은 '[방향 전환] …' 줄은 바꿔치기. 기본으로 원본 변경이력을 삭제(keepOriginals=true 면 남김).")]
    public static async Task<string> ToWorkLog(
        ChangeLogService svc,
        [Description("프로젝트 ID")] int projectId,
        [Description("옮길 변경이력 ID 목록")] int[] ids,
        [Description("원본을 남길지 (기본 false = 삭제)")] bool keepOriginals = false) =>
        McpJson.Serialize(await svc.MoveToWorkLogAsync(projectId, new ChangeLogToWorkLogDto(ids, !keepOriginals)));

    [McpServerTool(Name = "atlas_changelog_delete", Destructive = true, OpenWorld = false), Description("변경이력 삭제")]
    public static async Task<string> Delete(ChangeLogService svc, int id)
    {
        if (!await svc.DeleteAsync(id))
            throw new InvalidOperationException($"ChangeLog {id} 없음");
        return McpJson.Serialize(new { deleted = true, id });
    }
}
