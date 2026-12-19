using System.Text.Json;
using ProjectManager.Application.Activity;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Core.Interfaces;

namespace ProjectManager.Application.Services;

public class ActivityLogService(IActivityLogRepository repo)
{
    private static readonly JsonSerializerOptions ChangesJsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    public async Task<IEnumerable<ActivityLogDto>> GetByProjectAsync(int projectId, int limit)
    {
        // 클라가 무제한 limit 로 DB 폭주시키는 것 방어.
        var bounded = Math.Clamp(limit, 1, 200);
        return (await repo.GetByProjectAsync(projectId, bounded)).Select(ToDto);
    }

    public async Task<IEnumerable<ActivityLogDto>> GetAllAsync(ActivityFilter filter)
    {
        var bounded = filter with
        {
            Limit = Math.Clamp(filter.Limit, 1, 200),
            Offset = Math.Max(0, filter.Offset),
        };
        return (await repo.GetAllAsync(bounded)).Select(ToDto);
    }

    // RetentionDays > 0 일 때 AppHostFactory startup 에서 한 번 호출.
    public Task<int> PruneAsync(TimeSpan retention) =>
        repo.PruneOlderThanAsync(DateTime.UtcNow - retention);

    public Task<IReadOnlyList<string>> GetDistinctActorsAsync() =>
        repo.GetDistinctActorsAsync();

    // 프로젝트 맵 활동 맥박. days 1~400, 최대 5000건(최근순) — 맵의 '최근 활동' 강조와 재생에 충분.
    public Task<IReadOnlyList<ActivityPulseDto>> GetPulseAsync(int projectId, int days) =>
        repo.GetPulseAsync(projectId, DateTime.UtcNow.AddDays(-Math.Clamp(days, 1, 400)), 5000);

    // 작업 리듬(회고·대시보드). days 1~800, 기록 최대 50,000건(최근순)을 '사람 × 10분' 칸으로 묶어 돌려준다.
    public async Task<IReadOnlyList<ActivityRhythmSlotDto>> GetRhythmAsync(int projectId, int days)
    {
        var rows = await repo.GetRhythmRowsAsync(projectId, DateTime.UtcNow.AddDays(-Math.Clamp(days, 1, 800)), 50_000);
        return ActivityRhythm.Bucket(rows, ActivityRhythm.DefaultSlot);
    }

    private static ActivityLogDto ToDto(ActivityLogWithProject x)
    {
        var a = x.Log;
        IReadOnlyDictionary<string, ActivityChangeValue>? changed = null;
        if (!string.IsNullOrEmpty(a.ChangesJson))
        {
            try
            {
                changed = JsonSerializer.Deserialize<Dictionary<string, ActivityChangeValue>>(
                    a.ChangesJson, ChangesJsonOptions);
            }
            catch
            {
                // 손상된 JSON 은 null 로 무시 — 기록 자체는 살림.
            }
        }
        return new(a.Id, a.ProjectId, x.ProjectName, a.EntityType, a.EntityId,
            a.EntityTitle, a.Action, a.Actor, a.Timestamp, changed);
    }
}
