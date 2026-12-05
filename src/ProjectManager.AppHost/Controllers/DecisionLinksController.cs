using Microsoft.AspNetCore.Mvc;
using ProjectManager.Application.Services;

namespace ProjectManager.AppHost.Controllers;

// WBS 작업·이슈 상세의 '관련 결정' 섹션용 역방향 조회.
[ApiController]
[Route("api/decisions")]
public class DecisionLinksController(DecisionService svc) : ControllerBase
{
    [HttpGet("by-wbs/{wbsItemId:int}")]
    public async Task<IActionResult> ByWbs(int wbsItemId) => Ok(await svc.GetByWbsItemAsync(wbsItemId));

    [HttpGet("by-issue/{issueId:int}")]
    public async Task<IActionResult> ByIssue(int issueId) => Ok(await svc.GetByIssueAsync(issueId));
}
