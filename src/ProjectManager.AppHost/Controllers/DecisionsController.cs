using Microsoft.AspNetCore.Mvc;
using ProjectManager.Application.Services;
using ProjectManager.Core.DTOs;

namespace ProjectManager.AppHost.Controllers;

// 결정 기록(GitHub #7). 입력 규칙 위반은 400 { error }.
[ApiController]
[Route("api/projects/{projectId:int}/decisions")]
public class DecisionsController(DecisionService svc) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll(int projectId) => Ok(await svc.GetByProjectAsync(projectId));

    [HttpGet("{id:int}")]
    public async Task<IActionResult> GetById(int projectId, int id) =>
        await svc.GetByIdAsync(id) is { } dto && dto.ProjectId == projectId ? Ok(dto) : NotFound();

    [HttpPost]
    public Task<IActionResult> Create(int projectId, [FromBody] CreateDecisionDto dto) => Guard(async () =>
    {
        var created = await svc.CreateAsync(dto with { ProjectId = projectId });
        return CreatedAtAction(nameof(GetById), new { projectId, id = created.Id }, created);
    });

    [HttpPut("{id:int}")]
    public Task<IActionResult> Update(int projectId, int id, [FromBody] UpdateDecisionDto dto) => Guard(async () =>
        await svc.UpdateAsync(id, dto) is { } updated ? Ok(updated) : NotFound());

    [HttpPost("{id:int}/withdraw")]
    public Task<IActionResult> Withdraw(int projectId, int id, [FromBody] WithdrawDecisionDto dto) => Guard(async () =>
        await svc.WithdrawAsync(id, dto.Reason) is { } updated ? Ok(updated) : NotFound());

    // 새 결정으로 대체 — 본문은 새 결정. 새 결정이 확정이면 이전 결정({id})은 '대체됨'.
    [HttpPost("{id:int}/supersede")]
    public Task<IActionResult> Supersede(int projectId, int id, [FromBody] CreateDecisionDto dto) => Guard(async () =>
        await svc.SupersedeAsync(id, dto with { ProjectId = projectId }) is { } created ? Ok(created) : NotFound());

    [HttpGet("{id:int}/chain")]
    public async Task<IActionResult> Chain(int projectId, int id) =>
        await svc.GetChainAsync(id) is { } chain ? Ok(chain) : NotFound();

    // 회의록 결정 사항 한 건 → 결정 기록.
    [HttpPost("from-meeting/{meetingId:int}")]
    public Task<IActionResult> PromoteFromMeeting(int projectId, int meetingId, [FromBody] PromoteMeetingDecisionDto dto) => Guard(async () =>
        await svc.PromoteFromMeetingAsync(meetingId, dto) is { } created ? Ok(created) : NotFound());

    [HttpPost("{id:int}/links")]
    public Task<IActionResult> Link(int projectId, int id, [FromBody] DecisionLinkDto dto) => Guard(async () =>
        await svc.LinkAsync(id, dto.Kind, dto.TargetId) is { } updated ? Ok(updated) : NotFound());

    [HttpDelete("{id:int}/links/{kind}/{targetId:int}")]
    public async Task<IActionResult> Unlink(int projectId, int id, DecisionLinkKind kind, int targetId) =>
        await svc.UnlinkAsync(id, kind, targetId) is { } updated ? Ok(updated) : NotFound();

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int projectId, int id) =>
        await svc.DeleteAsync(id) ? NoContent() : NotFound();

    private async Task<IActionResult> Guard(Func<Task<IActionResult>> body)
    {
        try { return await body(); }
        catch (DecisionValidationException ex) { return BadRequest(new { error = ex.Message }); }
    }
}
