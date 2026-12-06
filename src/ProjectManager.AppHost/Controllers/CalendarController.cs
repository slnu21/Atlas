using Microsoft.AspNetCore.Mvc;
using ProjectManager.Application.Services;
using ProjectManager.Core.DTOs;

namespace ProjectManager.AppHost.Controllers;

// 근무 달력(5-3) — 앱 전체 하나. 설정·연도 목록·실제 쉬는 평일·영향·사용자 항목·.ics 가져오기.
[ApiController]
[Route("api/calendar")]
public class CalendarController(WorkCalendarService svc) : ControllerBase
{
    [HttpGet("settings")]
    public async Task<IActionResult> GetSettings() => Ok(await svc.GetSettingsAsync());

    [HttpPut("settings")]
    public async Task<IActionResult> UpdateSettings([FromBody] UpdateWorkCalendarSettingsDto dto)
    {
        try { return Ok(await svc.UpdateSettingsAsync(dto)); }
        catch (ArgumentException ex) { return BadRequest(new { error = ex.Message }); }
    }

    [HttpGet("year/{year:int}")]
    public async Task<IActionResult> GetYear(int year) =>
        year is < 1900 or > 2200 ? BadRequest(new { error = "year 범위" }) : Ok(await svc.GetYearAsync(year));

    // 실제로 쓰이는 쉬는 평일 — 프론트 영업일 계산·간트 음영. 반영이 꺼져 있으면 빈 배열.
    [HttpGet("holidays")]
    public async Task<IActionResult> GetHolidays([FromQuery] DateTime? from = null, [FromQuery] DateTime? to = null) =>
        Ok(await svc.GetHolidayDatesAsync(from, to));

    [HttpGet("impact")]
    public async Task<IActionResult> GetImpact() => Ok(await svc.GetImpactAsync());

    [HttpPost("days")]
    public async Task<IActionResult> Add([FromBody] AddCalendarDayDto dto)
    {
        try { return Ok(await svc.AddAsync(dto)); }
        catch (ArgumentException ex) { return BadRequest(new { error = ex.Message }); }
    }

    [HttpDelete("days/{id:int}")]
    public async Task<IActionResult> Remove(int id) => await svc.RemoveAsync(id) ? NoContent() : NotFound();

    // 내장 공휴일을 근무일로(workday=true) / 다시 쉬는 날로(false).
    [HttpPut("workday")]
    public async Task<IActionResult> SetWorkday([FromBody] SetWorkdayDto dto)
    {
        await svc.SetWorkdayAsync(dto.Date, dto.Workday);
        return NoContent();
    }

    [HttpPost("import-ics")]
    public async Task<IActionResult> ImportIcs([FromBody] ImportIcsDto dto) => Ok(await svc.ImportIcsAsync(dto.Content));
}
