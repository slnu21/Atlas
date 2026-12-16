using Microsoft.AspNetCore.Mvc;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;

namespace ProjectManager.AppHost.Controllers;

// 업무일지 자동 기록 문구 — 앱 전체 하나(설정 › 업무일지).
[ApiController]
[Route("api/settings/worklog-labels")]
public class WorkLogLabelsController(WorkLogLabelService svc) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get() => Ok(await svc.GetAsync());

    [HttpPut]
    public async Task<IActionResult> Update([FromBody] WorkLogLabels labels)
    {
        try { return Ok(await svc.UpdateAsync(labels)); }
        catch (ArgumentException ex) { return BadRequest(new { error = ex.Message }); }
    }
}
