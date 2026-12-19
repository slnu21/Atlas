using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Activity;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>
/// 작업 리듬 — 활동 기록을 '사람 × 10분' 칸으로 묶는다. 한순간에 몰린 기록(자동 업무일지·가져오기)이 리듬을 부풀리지 않아야 한다.
/// </summary>
public sealed class ActivityRhythmTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    private static readonly DateTime T0 = new(2026, 12, 14, 9, 3, 0, DateTimeKind.Utc);
    private static ActivityRhythmRow Row(int minutes, string type, string actor = "서준", ActivityAction action = ActivityAction.Update) =>
        new(T0.AddMinutes(minutes), type, action, actor);

    [Fact]
    public void 같은_사람_같은_10분은_한_칸_사람이_다르면_다른_칸()
    {
        var slots = ActivityRhythm.Bucket([Row(0, "WbsItem"), Row(5, "WbsItem"), Row(6, "WbsItem", "하린"), Row(4, "Issue")], ActivityRhythm.DefaultSlot);
        Assert.Equal(2, slots.Count);
        var seojun = slots.Single(s => s.Actor == "서준");
        Assert.Equal(3, seojun.Count);
        Assert.Equal(new DateTime(2026, 12, 14, 9, 0, 0, DateTimeKind.Utc), seojun.SlotUtc); // 10분 경계로 내림
        Assert.Equal(DateTimeKind.Utc, seojun.SlotUtc.Kind);
    }

    [Fact]
    public void 칸_경계를_넘으면_다음_칸()
    {
        var slots = ActivityRhythm.Bucket([Row(0, "WbsItem"), Row(7, "WbsItem")], ActivityRhythm.DefaultSlot); // 9:03, 9:10
        Assert.Equal(2, slots.Count);
        Assert.True(slots[0].SlotUtc < slots[1].SlotUtc);
    }

    [Fact]
    public void 가져오기처럼_몰린_수백_건도_한_칸()
    {
        var burst = Enumerable.Range(0, 300).Select(i => new ActivityRhythmRow(T0.AddMilliseconds(i * 3), i % 2 == 0 ? "WbsItem" : "Meeting", ActivityAction.Create, "서준"));
        var slot = Assert.Single(ActivityRhythm.Bucket(burst, ActivityRhythm.DefaultSlot));
        Assert.Equal(300, slot.Count);
    }

    [Fact]
    public void 대표_종류는_가장_많은_것_같으면_드문_종류가_이긴다_업무일지는_다른_게_있으면_안_된다()
    {
        // 작업 상태 변경 + 자동 업무일지 2건 → 업무일지가 더 많아도 '작업'
        Assert.Equal("task", ActivityRhythm.Bucket([Row(0, "WbsItem"), Row(0, "WorkLog"), Row(1, "WorkLog")], ActivityRhythm.DefaultSlot).Single().Kind);
        // 결정 1 · 작업 1 → 동수면 결정
        Assert.Equal("decision", ActivityRhythm.Bucket([Row(0, "WbsItem"), Row(1, "Decision")], ActivityRhythm.DefaultSlot).Single().Kind);
        // 업무일지만 있으면 업무일지
        Assert.Equal("worklog", ActivityRhythm.Bucket([Row(0, "WorkLog")], ActivityRhythm.DefaultSlot).Single().Kind);
        // 작업 2 · 이슈 1 → 작업
        Assert.Equal("task", ActivityRhythm.Bucket([Row(0, "WbsItem"), Row(1, "WbsSubtask"), Row(2, "Issue")], ActivityRhythm.DefaultSlot).Single().Kind);
    }

    [Theory]
    [InlineData("WbsSubtask", "task")]
    [InlineData("ChangeLog", "change")]
    [InlineData("DevInfoItem", "doc")]
    [InlineData("Meeting", "meeting")]
    [InlineData("TodoItem", "other")]
    public void 종류_매핑(string entityType, string kind) => Assert.Equal(kind, ActivityRhythm.KindOf(entityType));

    [Fact]
    public void 칸_길이가_0_이하면_거부() =>
        Assert.Throws<ArgumentOutOfRangeException>(() => ActivityRhythm.Bucket([], TimeSpan.Zero));

    [Fact]
    public async Task 서비스는_이_프로젝트_활동만_서브태스크_포함_범위_안만()
    {
        var pid = await _h.CreateProjectAsync("리듬");
        var other = await _h.CreateProjectAsync("다른 프로젝트");
        var now = DateTime.UtcNow;
        await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var w = new WbsItem { ProjectId = pid, Name = "작업", Kind = WbsKind.Task };
            db.WbsItems.Add(w);
            await db.SaveChangesAsync();
            var st = new WbsSubtask { WbsItemId = w.Id, Title = "단계" };
            db.WbsSubtasks.Add(st);
            await db.SaveChangesAsync();
            db.ActivityLogs.RemoveRange(db.ActivityLogs); // 자동 기록은 지우고 시각을 정해 직접 넣는다
            db.ActivityLogs.AddRange(
                new ActivityLog { ProjectId = pid, EntityType = "WbsItem", EntityId = w.Id, Action = ActivityAction.Update, Actor = "서준", Timestamp = now.AddHours(-1) },
                new ActivityLog { ProjectId = null, EntityType = "WbsSubtask", EntityId = st.Id, Action = ActivityAction.Update, Actor = "하린", Timestamp = now.AddHours(-2) },
                new ActivityLog { ProjectId = other, EntityType = "WbsItem", EntityId = 999, Action = ActivityAction.Update, Actor = "서준", Timestamp = now.AddHours(-1) },
                new ActivityLog { ProjectId = pid, EntityType = "Issue", EntityId = 1, Action = ActivityAction.Create, Actor = "서준", Timestamp = now.AddDays(-30) });
            await db.SaveChangesAsync();
            return 0;
        });

        var recent = await _h.Svc<ActivityLogService, IReadOnlyList<ActivityRhythmSlotDto>>(s => s.GetRhythmAsync(pid, 7));
        Assert.Equal(2, recent.Count);
        Assert.Contains(recent, s => s.Actor == "하린" && s.Kind == "task"); // ProjectId 없는 서브태스크 기록도 잡힌다
        Assert.All(recent, s => Assert.Equal(DateTimeKind.Utc, s.SlotUtc.Kind));

        var all = await _h.Svc<ActivityLogService, IReadOnlyList<ActivityRhythmSlotDto>>(s => s.GetRhythmAsync(pid, 400));
        Assert.Equal(3, all.Count);
        Assert.Contains(all, s => s.Kind == "issue");
    }
}
