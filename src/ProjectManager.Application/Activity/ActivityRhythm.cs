using ProjectManager.Core.DTOs;

namespace ProjectManager.Application.Activity;

// 작업 리듬 — 활동 기록을 '사람 × 10분 시간대' 칸으로 묶는다(순수 함수).
// 한 칸 = 그 사람이 그 10분 안에 뭔가를 했다는 사실 하나. 업무일지 자동 기록(작업 상태 변경과 같은 순간)이나
// 백업 가져오기(수백 건이 1초 안에)도 칸 하나로 접혀 리듬(야간·주말 비율, 몰린 요일)을 부풀리지 않는다.
public static class ActivityRhythm
{
    public static readonly TimeSpan DefaultSlot = TimeSpan.FromMinutes(10);

    // 칸의 대표 종류를 고를 때 같은 개수면 앞쪽이 이긴다 — 드문 '정한 일'이 흔한 '수정'에 묻히지 않게.
    private static readonly string[] Precedence = ["decision", "change", "issue", "meeting", "doc", "task", "worklog", "other"];

    public static string KindOf(string entityType) => entityType switch
    {
        "WbsItem" or "WbsSubtask" or "WbsDependency" or "WbsAssignment" => "task",
        "Issue" or "IssueWbsLink" => "issue",
        "Meeting" => "meeting",
        "Decision" => "decision",
        "ChangeLog" => "change",
        "DevInfoItem" or "WbsDevInfoLink" => "doc",
        "WorkLog" => "worklog",
        _ => "other",
    };

    public static IReadOnlyList<ActivityRhythmSlotDto> Bucket(IEnumerable<ActivityRhythmRow> rows, TimeSpan slot)
    {
        if (slot <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(slot));
        var ticks = slot.Ticks;
        return rows
            .GroupBy(r => (Actor: r.Actor ?? string.Empty, Slot: r.Timestamp.Ticks / ticks))
            .Select(g =>
            {
                var kinds = g.GroupBy(r => KindOf(r.EntityType)).ToDictionary(k => k.Key, k => k.Count());
                // 업무일지·기타는 다른 종류가 있으면 대표가 되지 않는다(자동 기록이 대부분이라).
                var meaningful = kinds.Where(k => k.Key is not ("worklog" or "other")).ToList();
                var pool = meaningful.Count > 0 ? meaningful : kinds.ToList();
                var kind = pool
                    .OrderByDescending(k => k.Value)
                    .ThenBy(k => Array.IndexOf(Precedence, k.Key))
                    .First().Key;
                return new ActivityRhythmSlotDto(
                    new DateTime(g.Key.Slot * ticks, DateTimeKind.Utc), g.Key.Actor, kind, g.Count());
            })
            .OrderBy(s => s.SlotUtc)
            .ThenBy(s => s.Actor, StringComparer.Ordinal)
            .ToList();
    }
}
