using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;

namespace ProjectManager.AppHost.Controllers;

[ApiController]
public class ActivityController(ActivityLogService svc) : ControllerBase
{
    // 프로젝트별 활동 피드 — Dashboard 의 "최근 활동" 위젯이 호출.
    [HttpGet("api/projects/{projectId:int}/activity")]
    public async Task<IActionResult> GetByProject(int projectId, [FromQuery] int limit = 20) =>
        Ok(await svc.GetByProjectAsync(projectId, limit));

    // 프로젝트 맵 — 항목별 활동 시각만(본문·diff 없음). 서브태스크 활동은 부모 작업으로 접힌다.
    [HttpGet("api/projects/{projectId:int}/activity/pulse")]
    public async Task<IActionResult> GetPulse(int projectId, [FromQuery] int days = 180) =>
        Ok(await svc.GetPulseAsync(projectId, days));

    // 작업 리듬 — 회고 '작업 리듬'·대시보드 '최근 4주' 카드. '사람 × 10분' 칸(UTC)으로 묶어 준다. 로컬 시각 변환은 화면에서.
    [HttpGet("api/projects/{projectId:int}/activity/rhythm")]
    public async Task<IActionResult> GetRhythm(int projectId, [FromQuery] int days = 400) =>
        Ok(await svc.GetRhythmAsync(projectId, days));

    // 전역 활동 피드 — 모든 프로젝트 across, 시간순 페이지네이션. /activity 페이지가 호출.
    // 필터: projectId 단일값, entityType/action/actor 콤마 구분 다중값, from/to ISO 날짜.
    [HttpGet("api/activity")]
    public async Task<IActionResult> GetAll(
        [FromQuery] int? projectId = null,
        [FromQuery] string? entityType = null,
        [FromQuery] string? action = null,
        [FromQuery] string? actor = null,
        [FromQuery] string? from = null,
        [FromQuery] string? to = null,
        [FromQuery] int limit = 100,
        [FromQuery] int offset = 0)
    {
        var filter = new ActivityFilter(
            projectId,
            SplitCsv(entityType),
            ParseActions(action),
            SplitCsv(actor),
            ParseDate(from),
            ParseDate(to),
            limit,
            offset);
        return Ok(await svc.GetAllAsync(filter));
    }

    // 액터 필터 dropdown 옵션 — 빈도순 distinct actors.
    [HttpGet("api/activity/actors")]
    public async Task<IActionResult> GetActors() =>
        Ok(await svc.GetDistinctActorsAsync());

    private static IReadOnlyList<string>? SplitCsv(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var parts = raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return parts.Length == 0 ? null : parts;
    }

    private static IReadOnlyList<ActivityAction>? ParseActions(string? raw)
    {
        var parts = SplitCsv(raw);
        if (parts is null) return null;
        var list = new List<ActivityAction>(parts.Count);
        foreach (var p in parts)
        {
            // 잘못된 값은 무시 — 사용자가 손으로 URL 조작했을 가능성 정도, 500 으로 깨뜨릴 필요 없음.
            if (Enum.TryParse<ActivityAction>(p, ignoreCase: true, out var v))
                list.Add(v);
        }
        return list.Count == 0 ? null : list;
    }

    private static DateTime? ParseDate(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        if (DateTime.TryParseExact(raw, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var d))
            return d;
        return DateTime.TryParse(raw, CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var fallback)
            ? fallback : null;
    }
}
