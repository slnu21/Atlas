using Microsoft.AspNetCore.Mvc;
using ProjectManager.AppHost.ClaudeSetup;

namespace ProjectManager.AppHost.Controllers;

// 설정 › Claude Code 연동 — 스킬 설치·CLI 명령어 등록·MCP 등록. 이 PC 의 사용자 프로필(~/.claude, 사용자 PATH)을 바꾸므로
// 서버 모드(Atlas-Server)에서는 막는다 — 원격 클라이언트가 서버 머신의 설정을 건드리면 안 된다.
[ApiController]
[Route("api/claude-setup")]
public class ClaudeSetupController(ClaudeSetupService setup) : ControllerBase
{
    private static bool ServerMode => Environment.GetEnvironmentVariable(AppHostFactory.ServerEnvVar) == "1";

    [HttpGet]
    public IActionResult Status() => ServerMode ? NotFound() : Ok(setup.GetStatus());

    [HttpPost("skill")]
    public IActionResult InstallSkill() => Run(setup.InstallSkill);

    [HttpDelete("skill")]
    public IActionResult UninstallSkill() => Run(setup.UninstallSkill);

    [HttpPost("cli-path")]
    public IActionResult AddCliToPath() => Run(setup.AddCliToPath);

    [HttpDelete("cli-path")]
    public IActionResult RemoveCliFromPath() => Run(setup.RemoveCliFromPath);

    [HttpPost("mcp")]
    public Task<IActionResult> RegisterMcp() => RunAsync(() => setup.RegisterMcpAsync(HttpContext.RequestAborted));

    [HttpDelete("mcp")]
    public Task<IActionResult> UnregisterMcp() => RunAsync(() => setup.UnregisterMcpAsync(HttpContext.RequestAborted));

    private IActionResult Run(Action action)
    {
        if (ServerMode) return NotFound();
        try
        {
            action();
            return Ok(setup.GetStatus());
        }
        catch (Exception ex) when (ex is InvalidOperationException or IOException or UnauthorizedAccessException)
        {
            return BadRequest(new { error = ex.Message });
        }
    }

    private async Task<IActionResult> RunAsync(Func<Task> action)
    {
        if (ServerMode) return NotFound();
        try
        {
            await action();
            return Ok(setup.GetStatus());
        }
        catch (Exception ex) when (ex is InvalidOperationException or IOException or UnauthorizedAccessException
                                       or System.ComponentModel.Win32Exception)
        {
            return BadRequest(new { error = ex.Message });
        }
    }
}
