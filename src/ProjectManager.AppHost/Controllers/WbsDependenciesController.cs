using Microsoft.AspNetCore.Mvc;
using ProjectManager.Application.Services;
using ProjectManager.Core.DTOs;

namespace ProjectManager.AppHost.Controllers;

[ApiController]
[Route("api/wbs-dependencies")]
public class WbsDependenciesController(WbsDependencyService svc, SchedulingService scheduling, PlanContextService planContext) : ControllerBase
{
    // 용량인지 계획 컨텍스트 번들 — 작업·의존성·배정·자원·진단 1콜.
    [HttpGet("plan-context/{projectId:int}")]
    public async Task<IActionResult> PlanContext(int projectId, [FromQuery] int? versionId = null,
        [FromQuery] bool includeResources = true)
        => await planContext.GetPlanContextAsync(projectId, versionId, includeResources) is { } ctx
            ? Ok(ctx) : NotFound();

    // 프로젝트 전체 리스케줄 미리보기(전 작업 의존성 충족, push-only).
    [HttpGet("reschedule-project-preview/{projectId:int}")]
    public async Task<IActionResult> RescheduleProjectPreview(int projectId, [FromQuery] bool skipWeekends = true)
        => Ok(await scheduling.PreviewProjectRescheduleAsync(projectId, skipWeekends));

    [HttpGet("by-project/{projectId:int}")]
    public async Task<IActionResult> GetByProject(int projectId, [FromQuery] int? versionId = null) =>
        Ok(await svc.GetByProjectAsync(projectId, versionId));

    [HttpGet("by-wbs/{wbsItemId:int}")]
    public async Task<IActionResult> GetByWbs(int wbsItemId) =>
        Ok(await svc.GetByWbsItemAsync(wbsItemId));

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateWbsDependencyDto dto)
    {
        try { return Ok(await svc.CreateAsync(dto)); }
        catch (WbsDependencyConflictException ex) { return Conflict(new { error = ex.Message }); }
    }

    [HttpDelete("by-pred/{predecessorId:int}/by-succ/{successorId:int}")]
    public async Task<IActionResult> Delete(int predecessorId, int successorId) =>
        await svc.DeleteAsync(predecessorId, successorId) ? NoContent() : NotFound();

    // 자동 리스케줄 미리보기 — fromId 의 후행 push-only 이동(저장 안 함).
    [HttpGet("reschedule-preview/{projectId:int}/from/{fromWbsItemId:int}")]
    public async Task<IActionResult> ReschedulePreview(int projectId, int fromWbsItemId, [FromQuery] bool skipWeekends = true) =>
        Ok(await scheduling.PreviewRescheduleAsync(projectId, fromWbsItemId, skipWeekends));

    // 리스케줄 적용.
    [HttpPost("reschedule-apply/{projectId:int}")]
    public async Task<IActionResult> RescheduleApply(int projectId, [FromBody] RescheduleResultDto preview) =>
        Ok(await scheduling.ApplyRescheduleAsync(projectId, preview.Shifts, preview.SkipWeekends));
}
