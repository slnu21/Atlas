using System.ComponentModel;
using ModelContextProtocol.Server;
using ProjectManager.Application.Output;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;

namespace ProjectManager.Mcp.Tools;

// 결정 기록(GitHub #7) — 무엇을 왜 정했고 어떻게 바뀌었나. 작업 완료 기록은 업무일지, changelog 는 예전 기록.
[McpServerToolType]
public static class DecisionTools
{
    [McpServerTool(Name = "atlas_decision_list", ReadOnly = true, Idempotent = true, OpenWorld = false),
     Description("프로젝트 결정 기록 조회. 기본 = 유효한 것(Proposed·Accepted), all=true 면 대체됨·철회 포함. 제안 중 먼저, 결정일 최신순.")]
    public static async Task<string> List(
        DecisionService svc,
        [Description("프로젝트 ID")] int projectId,
        [Description("상태 다중 (Proposed|Accepted|Superseded|Withdrawn)")] DecisionStatus[]? statuses = null,
        [Description("상태 상관없이 전부")] bool all = false,
        [Description("유형 다중 (Schedule|Scope|Technical|Resource|Cost|Baseline|Other)")] DecisionType[]? types = null,
        [Description("영향도 다중 (Low|Medium|High|Critical)")] ImpactLevel[]? impacts = null,
        [Description("결정일 >= YYYY-MM-DD")] DateTime? from = null,
        [Description("결정일 <= YYYY-MM-DD")] DateTime? to = null,
        [Description("이 WBS 작업에 연결된 결정만")] int? wbsItemId = null,
        [Description("이 이슈에 연결된 결정만")] int? issueId = null,
        [Description("다시 검토할 날이 지난 결정만")] bool reviewDue = false,
        [Description("이 회의록에서 나온(승격된) 결정만")] int? meetingId = null,
        [Description("제목·내용·배경·대안 부분일치")] string? keyword = null,
        [Description("개수만 반환")] bool count = false,
        [Description("최대 N 건")] int? limit = null,
        [Description("축약 필드만")] bool brief = false,
        [Description("쉼표구분 필드만 (예: id,title,status)")] string? fields = null)
    {
        var filter = new DecisionListFilter(
            Statuses: all ? null : statuses is { Length: > 0 } ? statuses : DecisionService.LiveStatuses,
            Types: types is { Length: > 0 } ? types : null,
            Impacts: impacts is { Length: > 0 } ? impacts : null,
            From: from, To: to, WbsItemId: wbsItemId, IssueId: issueId, ReviewDue: reviewDue, MeetingId: meetingId, Keyword: keyword);
        var list = await svc.GetByProjectAsync(projectId, filter);
        return McpJson.SerializeList(list, McpJson.View(count, limit, brief, fields, BriefPresets.Decision));
    }

    [McpServerTool(Name = "atlas_decision_get", ReadOnly = true, Idempotent = true, OpenWorld = false),
     Description("결정 한 건 — 연결된 작업·이슈·업무 정보 포함")]
    public static async Task<string> Get(DecisionService svc, int id) =>
        McpJson.Serialize(await svc.GetByIdAsync(id) ?? throw new InvalidOperationException($"Decision {id} 없음"));

    [McpServerTool(Name = "atlas_decision_create", Destructive = false, OpenWorld = false),
     Description("결정 기록 생성 — 일정·범위·기술 방식 등을 '무엇으로 왜' 정했을 때. 작업 완료 기록에는 쓰지 말 것(업무일지). " +
                 "필수: title·type·content. status 기본 = decidedDate 있으면 Accepted, 없으면 Proposed. 확정이면 decidedDate 필수.")]
    public static async Task<string> Create(
        DecisionService svc,
        [Description("프로젝트 ID")] int projectId,
        [Description("무엇을 정했나 (한 줄)")] string title,
        [Description("Schedule|Scope|Technical|Resource|Cost|Baseline|Other")] DecisionType type,
        [Description("결정 내용 (markdown)")] string content,
        [Description("Proposed|Accepted")] DecisionStatus? status = null,
        [Description("결정일 YYYY-MM-DD")] DateTime? decidedDate = null,
        [Description("배경 — 왜 정해야 했나 (markdown)")] string? background = null,
        [Description("버린 대안과 이유 (markdown)")] string? alternatives = null,
        [Description("근거 자유 링크")] string? evidenceLinks = null,
        [Description("출처 회의록 ID")] int? sourceMeetingId = null,
        [Description("출처 자유 텍스트")] string? sourceText = null,
        [Description("결정자 자원 ID")] int? deciderResourceId = null,
        [Description("결정자 이름 (자원에 없는 사람)")] string? deciderName = null,
        [Description("협의한 사람")] string? consulted = null,
        [Description("Low|Medium(기본)|High|Critical")] ImpactLevel? impact = null,
        [Description("다시 검토할 조건")] string? reviewCondition = null,
        [Description("다시 검토할 날 YYYY-MM-DD")] DateTime? reviewDate = null,
        [Description("영향받는 WBS 작업 ID 목록")] int[]? wbsItemIds = null,
        [Description("관련 이슈 ID 목록")] int[]? issueIds = null,
        [Description("근거 업무 정보 ID 목록")] int[]? devInfoItemIds = null) =>
        McpJson.Serialize(await svc.CreateAsync(new CreateDecisionDto(
            projectId, title, type, status ?? (decidedDate is null ? DecisionStatus.Proposed : DecisionStatus.Accepted), decidedDate,
            content, background, alternatives, evidenceLinks, sourceMeetingId, sourceText,
            deciderResourceId, deciderName, consulted, impact ?? ImpactLevel.Medium, reviewCondition, reviewDate,
            wbsItemIds, issueIds, devInfoItemIds)));

    [McpServerTool(Name = "atlas_decision_update", Destructive = false, Idempotent = true, OpenWorld = false),
     Description("결정 부분 갱신 — null 인 필드는 유지, 링크 목록은 주면 전체 교체. 확정된 결정은 오타 정도만 고치고 내용이 바뀌면 새 결정으로 남길 것. 철회는 atlas_decision_withdraw.")]
    public static async Task<string> Update(
        DecisionService svc, int id,
        string? title = null, DecisionType? type = null, DecisionStatus? status = null, DateTime? decidedDate = null,
        string? content = null, string? background = null, string? alternatives = null, string? evidenceLinks = null,
        int? sourceMeetingId = null, string? sourceText = null, int? deciderResourceId = null, string? deciderName = null,
        string? consulted = null, ImpactLevel? impact = null, string? reviewCondition = null, DateTime? reviewDate = null,
        int[]? wbsItemIds = null, int[]? issueIds = null, int[]? devInfoItemIds = null)
    {
        var e = await svc.GetByIdAsync(id) ?? throw new InvalidOperationException($"Decision {id} 없음");
        var updated = await svc.UpdateAsync(id, new UpdateDecisionDto(
            title ?? e.Title, type ?? e.Type, status ?? e.Status, decidedDate ?? e.DecidedDate,
            content ?? e.Content, background ?? e.Background, alternatives ?? e.Alternatives, evidenceLinks ?? e.EvidenceLinks,
            sourceMeetingId ?? e.SourceMeetingId, sourceText ?? e.SourceText,
            deciderResourceId ?? e.DeciderResourceId, deciderName ?? e.DeciderName, consulted ?? e.Consulted,
            impact ?? e.Impact, reviewCondition ?? e.ReviewCondition, reviewDate ?? e.ReviewDate, e.UpdatedAt,
            wbsItemIds, issueIds, devInfoItemIds));
        return McpJson.Serialize(updated);
    }

    [McpServerTool(Name = "atlas_decision_supersede", Destructive = false, OpenWorld = false),
     Description("확정된 결정을 새 결정으로 대체 — 내용이 바뀌었을 때 update 대신 이것. 새 결정이 Accepted(기본)면 이전 결정은 즉시 '대체됨', " +
                 "Proposed 면 새 결정을 확정할 때 대체된다. type·impact·링크를 비우면 이전 결정 것을 이어받는다(본문은 안 가져옴). " +
                 "background 첫 줄이 사슬 보기의 '왜 바뀌었나'.")]
    public static async Task<string> Supersede(
        DecisionService svc,
        [Description("대체할(이전) 결정 ID")] int previousId,
        [Description("새 결정 제목 — 무엇이 바뀌었나")] string title,
        [Description("새 결정 내용 (markdown)")] string content,
        [Description("왜 바꾸는지 (markdown)")] string? background = null,
        [Description("Proposed|Accepted(기본)")] DecisionStatus? status = null,
        [Description("결정일 YYYY-MM-DD (Accepted 인데 비우면 오늘)")] DateTime? decidedDate = null,
        [Description("비우면 이전 결정 유형")] DecisionType? type = null,
        [Description("비우면 이전 결정 영향도")] ImpactLevel? impact = null,
        [Description("버린 대안과 이유")] string? alternatives = null,
        [Description("출처 회의록 ID")] int? sourceMeetingId = null,
        [Description("결정자 이름")] string? deciderName = null,
        [Description("협의한 사람")] string? consulted = null,
        [Description("비우면 이전 결정의 WBS 연결")] int[]? wbsItemIds = null,
        [Description("비우면 이전 결정의 이슈 연결")] int[]? issueIds = null,
        [Description("비우면 이전 결정의 업무 정보 연결")] int[]? devInfoItemIds = null)
    {
        var prev = await svc.GetByIdAsync(previousId) ?? throw new InvalidOperationException($"Decision {previousId} 없음");
        var st = status ?? DecisionStatus.Accepted;
        var created = await svc.SupersedeAsync(previousId, new CreateDecisionDto(
            prev.ProjectId, title, type ?? prev.Type, st,
            decidedDate ?? (st == DecisionStatus.Accepted ? DateTime.Today : null),
            content, background, alternatives, null, sourceMeetingId, null, null, deciderName, consulted,
            impact ?? prev.Impact, null, null,
            wbsItemIds ?? prev.WbsItems.Select(x => x.Id).ToArray(),
            issueIds ?? prev.Issues.Select(x => x.Id).ToArray(),
            devInfoItemIds ?? prev.DevInfoItems.Select(x => x.Id).ToArray()));
        return McpJson.Serialize(created);
    }

    [McpServerTool(Name = "atlas_decision_chain", ReadOnly = true, Idempotent = true, OpenWorld = false),
     Description("대체 사슬 — 이 결정이 속한 사슬을 처음 결정부터 지금 결정까지 순서대로 (사슬이 없으면 그 결정 하나)")]
    public static async Task<string> Chain(DecisionService svc, int id) =>
        McpJson.Serialize(await svc.GetChainAsync(id) ?? throw new InvalidOperationException($"Decision {id} 없음"));

    [McpServerTool(Name = "atlas_decision_withdraw", Destructive = false, Idempotent = true, OpenWorld = false),
     Description("결정 철회 — 대체할 결정 없이 무효가 됐을 때. 제안·확정만 가능")]
    public static async Task<string> Withdraw(DecisionService svc, int id, [Description("철회 사유")] string? reason = null) =>
        McpJson.Serialize(await svc.WithdrawAsync(id, reason) ?? throw new InvalidOperationException($"Decision {id} 없음"));

    [McpServerTool(Name = "atlas_decision_link", Destructive = false, Idempotent = true, OpenWorld = false),
     Description("결정에 작업(Wbs)·이슈(Issue)·업무 정보(DevInfo) 하나 연결 — 같은 프로젝트만, 이미 있으면 그대로")]
    public static async Task<string> Link(DecisionService svc, int id,
        [Description("Wbs|Issue|DevInfo")] DecisionLinkKind kind, [Description("대상 ID")] int targetId) =>
        McpJson.Serialize(await svc.LinkAsync(id, kind, targetId) ?? throw new InvalidOperationException($"Decision {id} 없음"));

    [McpServerTool(Name = "atlas_decision_unlink", Destructive = true, Idempotent = true, OpenWorld = false),
     Description("결정에서 작업·이슈·업무 정보 연결 하나 해제")]
    public static async Task<string> Unlink(DecisionService svc, int id,
        [Description("Wbs|Issue|DevInfo")] DecisionLinkKind kind, [Description("대상 ID")] int targetId) =>
        McpJson.Serialize(await svc.UnlinkAsync(id, kind, targetId) ?? throw new InvalidOperationException($"Decision {id} 없음"));

    [McpServerTool(Name = "atlas_decision_delete", Destructive = true, OpenWorld = false),
     Description("결정 삭제 (연결도 함께). 무효가 된 결정은 삭제 대신 withdraw 권장")]
    public static async Task<string> Delete(DecisionService svc, int id)
    {
        if (!await svc.DeleteAsync(id)) throw new InvalidOperationException($"Decision {id} 없음");
        return McpJson.Serialize(new { deleted = true, id });
    }
}
