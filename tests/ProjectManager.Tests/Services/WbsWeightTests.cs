using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>가중 완료율(#6-2)·일정 미정(#6-3)·회고 지연률 분모 (옛 weight 하네스). 순수 부분은 프론트 wbsWeight.test.ts 와 같은 케이스.</summary>
public sealed class WbsWeightTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    [Theory]
    [InlineData("2026-12-01", "2026-12-01", 1)]   // 화 하루
    [InlineData("2026-12-05", "2026-12-05", 0)]   // 토 하루
    [InlineData("2026-11-30", "2026-12-04", 5)]   // 월~금
    [InlineData("2026-11-30", "2026-12-07", 6)]   // 월~다음 월
    [InlineData("2026-11-30", "2026-12-13", 10)]  // 2주
    [InlineData("2026-12-04", "2026-12-07", 2)]   // 금~월
    public void BusinessDaysInclusive(string from, string to, int expected)
        => Assert.Equal(expected, WbsWeight.BusinessDaysInclusive(DateTime.Parse(from), DateTime.Parse(to)));

    [Fact]
    public void Weight_is_estimate_then_business_days_then_one()
    {
        Assert.Equal(2, WbsWeight.Of(16, new DateTime(2026, 11, 30), new DateTime(2026, 12, 31)));
        Assert.Equal(5, WbsWeight.Of(null, new DateTime(2026, 11, 30), new DateTime(2026, 12, 4)));
        Assert.Equal(1, WbsWeight.Of(null, new DateTime(2026, 12, 5), new DateTime(2026, 12, 6)));       // 주말만
        Assert.Equal(1, WbsWeight.Of(null, null, null));
        Assert.Equal(1, WbsWeight.Of(null, new DateTime(2026, 11, 30), new DateTime(2026, 12, 31), hasChildren: true));
    }

    [Fact]
    public async Task Progress_rollup_monitoring_and_retrospective_use_weights()
    {
        var pid = await _h.CreateProjectAsync("P", new DateTime(2026, 11, 2), new DateTime(2026, 12, 31));
        await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var g = new WbsItem { ProjectId = pid, Name = "그룹", Kind = WbsKind.Group, Status = WbsStatus.InProgress, Assignee = "", Notes = "" };
            db.WbsItems.Add(g);
            await db.SaveChangesAsync();
            WbsItem T(string n, WbsStatus st) => new() { ProjectId = pid, ParentId = g.Id, Name = n, Kind = WbsKind.Task, Status = st, Assignee = "", Notes = "" };
            var folder = T("폴더 정리", WbsStatus.Done);
            folder.StartDate = new(2026, 12, 1); folder.EndDate = new(2026, 12, 1); folder.CompletedDate = new(2026, 12, 3);
            var dev = T("개발", WbsStatus.InProgress);
            dev.StartDate = new(2026, 11, 30); dev.EndDate = new(2026, 12, 11);
            var est = T("공수 작업", WbsStatus.Done);
            est.EstimateHours = 40; est.CompletedDate = new(2026, 11, 20);
            db.WbsItems.AddRange(folder, dev, T("날짜 없음", WbsStatus.Waiting), est);
            return await db.SaveChangesAsync();
        });

        // 가중치: 폴더 1(완료) + 개발 10 + 날짜 없음 1 + 공수 5(완료) = 17, 완료 6. 건수로는 2/4.
        var tree = (await _h.Svc<WbsService, IEnumerable<WbsItemDto>>(s => s.GetByProjectAsync(pid))).ToList();
        var rollup = tree.Single(x => x.Name == "그룹").RollupProgress;
        Assert.NotNull(rollup);
        Assert.Equal(6.0 / 17, rollup!.Value, 9);

        var charts = await _h.Svc<MonitoringService, MonitoringChartsDto>(s => s.GetChartsAsync());
        var w = charts.WbsProgress.Single(x => x.ProjectId == pid);
        Assert.Equal(35.3, w.ProgressPercent);
        Assert.Equal((2, 4), (w.Done, w.Total));
        Assert.Equal((17d, 6d), (w.WeightTotal, w.WeightDone));
        Assert.Equal(1, w.Undated);   // 미완·날짜 없음만 (완료된 날짜 없는 공수 작업 제외)

        var retro = await _h.Svc<RetrospectiveService, RetrospectiveDto>(s => s.GetComparisonAsync([pid]));
        var r = retro.Projects.Single();
        Assert.Equal(1.0, r.WbsLateRatio);   // 분모 = 계획 종료일 있는 완료만(폴더 정리 1건)
        Assert.Equal(35.3, r.BurnUp.Last().DonePct);
    }
}
