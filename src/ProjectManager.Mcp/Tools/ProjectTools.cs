using System.ComponentModel;
using ModelContextProtocol.Server;
using ProjectManager.Application.Output;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;

namespace ProjectManager.Mcp.Tools;

[McpServerToolType]
public static class ProjectTools
{
    [McpServerTool(Name = "atlas_project_list", ReadOnly = true, Idempotent = true, OpenWorld = false),
     Description("Atlas 프로젝트 조회 (필터 + 출력 셰이핑). 진행/대기 중만 open=true, 특정일 진행 중 activeOn=YYYY-MM-DD.")]
    public static async Task<string> List(
        ProjectService svc,
        [Description("상태 다중 필터 (Planned|Waiting|InProgress|Done|Maintenance)")] ProjectStatus[]? statuses = null,
        [Description("진행/대기 중만 (완료·유지보수 제외) — statuses 미지정 시 적용")] bool open = false,
        [Description("그 날 진행 중 (시작<=날짜<=종료) YYYY-MM-DD")] DateTime? activeOn = null,
        [Description("시작일 >= YYYY-MM-DD")] DateTime? startFrom = null,
        [Description("시작일 <= YYYY-MM-DD (해당일 포함)")] DateTime? startTo = null,
        [Description("종료일 >= YYYY-MM-DD")] DateTime? endFrom = null,
        [Description("종료일 <= YYYY-MM-DD (해당일 포함)")] DateTime? endTo = null,
        [Description("구분 부분일치")] string? category = null,
        [Description("이름·설명·목표 부분일치")] string? keyword = null,
        [Description("유형 Scheduled(일정형)|Ongoing(상시형)")] ProjectKind? kind = null,
        [Description("개수만 반환")] bool count = false,
        [Description("최대 N 건")] int? limit = null,
        [Description("축약 필드만")] bool brief = false,
        [Description("쉼표구분 필드만 (예: id,name,status)")] string? fields = null)
    {
        IReadOnlyList<ProjectStatus>? statusFilter =
            statuses is { Length: > 0 } ? statuses : (open ? ProjectListFilter.OpenStatuses : null);
        var filter = new ProjectListFilter(
            Statuses: statusFilter, ActiveOn: activeOn,
            StartFrom: startFrom, StartTo: startTo, EndFrom: endFrom, EndTo: endTo,
            Category: category, Keyword: keyword, Kind: kind);
        var list = await svc.GetAllAsync(filter);
        return McpJson.SerializeList(list, McpJson.View(count, limit, brief, fields, BriefPresets.Project));
    }

    [McpServerTool(Name = "atlas_project_get", ReadOnly = true, Idempotent = true, OpenWorld = false), Description("단일 프로젝트 상세 조회")]
    public static async Task<string> Get(ProjectService svc, int id)
    {
        var dto = await svc.GetByIdAsync(id)
            ?? throw new InvalidOperationException($"Project {id} 없음");
        return McpJson.Serialize(dto);
    }

    [McpServerTool(Name = "atlas_project_create", Destructive = false, OpenWorld = false),
     Description("프로젝트 생성. status 는 Waiting(대기/보류)|InProgress|Done|Maintenance (기본 Waiting)")]
    public static async Task<string> Create(
        ProjectService svc,
        [Description("프로젝트 이름")] string name,
        [Description("프로젝트 구분 (과제|내부|사업 등 자유 문자열)")] string? category = null,
        [Description("설명")] string? description = null,
        [Description("목표")] string? goal = null,
        [Description("상태 Waiting(대기/보류)|InProgress|Done|Maintenance(하자보수/유지보수)")] ProjectStatus? status = null,
        [Description("시작일 YYYY-MM-DD")] DateTime? startDate = null,
        [Description("종료일 YYYY-MM-DD")] DateTime? endDate = null,
        [Description("예산")] decimal? budget = null,
        [Description("참여자 (자유 문자열)")] string? participants = null,
        [Description("산출물")] string? deliverables = null,
        [Description("관련 링크 (줄바꿈 구분)")] string? relatedLinks = null,
        [Description("git 저장소 경로 (git 이력 보기용, 절대 경로). 열람은 데스크톱 앱 전용.")] string? gitRepoPath = null,
        [Description("완료일(실적) YYYY-MM-DD — 생략 시 Done 이면 오늘 자동")] DateTime? completedDate = null,
        [Description("유형 Scheduled(일정형, 진척률·지연·D-day, 기본)|Ongoing(상시형 — 운영·요청처럼 끝없는 일, 주별 처리 건수로 봄)")] ProjectKind? kind = null) =>
        McpJson.Serialize(await svc.CreateAsync(new CreateProjectDto(
            Name: name,
            Category: category ?? string.Empty,
            Description: description ?? string.Empty,
            Goal: goal ?? string.Empty,
            Status: status ?? ProjectStatus.Waiting,
            StartDate: startDate,
            EndDate: endDate,
            Budget: budget,
            Participants: participants ?? string.Empty,
            Deliverables: deliverables ?? string.Empty,
            RelatedLinks: relatedLinks ?? string.Empty,
            GitRepoPath: gitRepoPath,
            CompletedDate: completedDate,
            Kind: kind ?? ProjectKind.Scheduled)));

    [McpServerTool(Name = "atlas_project_update", Destructive = false, Idempotent = true, OpenWorld = false),
     Description("프로젝트 부분 갱신 — null 인 필드는 기존 값 유지")]
    public static async Task<string> Update(
        ProjectService svc, int id,
        string? name = null, string? category = null, string? description = null, string? goal = null,
        ProjectStatus? status = null,
        DateTime? startDate = null, DateTime? endDate = null,
        decimal? budget = null,
        string? participants = null, string? deliverables = null, string? relatedLinks = null,
        [Description("git 저장소 경로 (미지정 시 기존 값 유지)")] string? gitRepoPath = null,
        [Description("완료일(실적) YYYY-MM-DD — Done 전환 시 자동, 직접 보정 가능")] DateTime? completedDate = null,
        [Description("Done 전환 시 남은 미완 작업 처리: Keep(그대로)|Complete(일괄 완료)|Suspend(일괄 중단). 미완 작업이 있는데 생략하면 오류 — 먼저 atlas_project_open_work 로 확인하고 사용자에게 물을 것")]
        OpenWorkAction? openWork = null,
        [Description("유형 Scheduled(일정형)|Ongoing(상시형). 미지정 시 유지")] ProjectKind? kind = null)
    {
        var existing = await svc.GetByIdAsync(id)
            ?? throw new InvalidOperationException($"Project {id} 없음");
        return McpJson.Serialize(await svc.UpdateAsync(id, new UpdateProjectDto(
            Name: name ?? existing.Name,
            Category: category ?? existing.Category,
            Description: description ?? existing.Description,
            Goal: goal ?? existing.Goal,
            Status: status ?? existing.Status,
            StartDate: startDate ?? existing.StartDate,
            EndDate: endDate ?? existing.EndDate,
            Budget: budget ?? existing.Budget,
            Participants: participants ?? existing.Participants,
            Deliverables: deliverables ?? existing.Deliverables,
            RelatedLinks: relatedLinks ?? existing.RelatedLinks,
            GitRepoPath: gitRepoPath ?? existing.GitRepoPath,
            CompletedDate: completedDate ?? existing.CompletedDate,
            OpenWork: openWork,
            Kind: kind)));
    }

    [McpServerTool(Name = "atlas_project_throughput", ReadOnly = true, Idempotent = true, OpenWorld = false),
     Description("상시형 프로젝트 주별 처리 건수 — 이번 주 처리(작업·이슈)·최근 8주(오래된→이번 주)·주 평균·열린 일·30일 넘게 열린 일·멈춤(4주 처리 0). id 생략 시 모든 상시형")]
    public static async Task<string> Throughput(ThroughputService svc, int? id = null)
    {
        if (id is int pid)
            return McpJson.Serialize(await svc.GetForProjectAsync(pid) ?? throw new InvalidOperationException($"Project {pid} 없음"));
        return McpJson.Serialize(await svc.GetAsync());
    }

    [McpServerTool(Name = "atlas_project_open_work", ReadOnly = true, Idempotent = true, OpenWorld = false),
     Description("프로젝트의 미완 WBS 작업 요약(그룹 제외, 완료·중단 아님) — 건수 + 마감일 순 최대 10건. 프로젝트를 Done 으로 바꾸기 전 확인용")]
    public static async Task<string> OpenWork(ProjectService svc, int id)
    {
        if (await svc.GetByIdAsync(id) is null) throw new InvalidOperationException($"Project {id} 없음");
        return McpJson.Serialize(await svc.GetOpenWorkAsync(id));
    }

    [McpServerTool(Name = "atlas_project_close_open_work", Destructive = true, OpenWorld = false),
     Description("미완 WBS 작업 일괄 정리 — Complete(일괄 완료)|Suspend(일괄 중단). 이미 완료된 프로젝트에 남은 작업 정리용. 업무일지에는 남기지 않는다")]
    public static async Task<string> CloseOpenWork(ProjectService svc, int id, OpenWorkAction action)
    {
        if (await svc.GetByIdAsync(id) is null) throw new InvalidOperationException($"Project {id} 없음");
        return McpJson.Serialize(await svc.CloseOpenWorkAsync(id, action));
    }

    [McpServerTool(Name = "atlas_project_delete", Destructive = true, OpenWorld = false),
     Description("프로젝트 삭제 (모든 하위 WBS/Issue/Meeting/ChangeLog cascade)")]
    public static async Task<string> Delete(ProjectService svc, int id)
    {
        if (!await svc.DeleteAsync(id))
            throw new InvalidOperationException($"Project {id} 없음");
        return McpJson.Serialize(new { deleted = true, id });
    }
}
