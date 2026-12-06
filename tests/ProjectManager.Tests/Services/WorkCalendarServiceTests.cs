using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>근무 달력 서비스(5-3) — 설정·사용자 항목·.ics, 그리고 영업일을 세는 곳(가중치·일정 재조정)이 공휴일을 따르는지.</summary>
public sealed class WorkCalendarServiceTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    private static DateTime D(int m, int d) => new(2027, m, d);
    private Task<T> Cal<T>(Func<WorkCalendarService, Task<T>> f) => _h.Svc(f);

    [Fact]
    public async Task 새로_설치하면_한국_공휴일이_켜진_채로_시작한다()
    {
        var s = await Cal(x => x.GetSettingsAsync());
        Assert.Equal("on", s.Holidays);
        Assert.Equal("KR", s.Country);
        Assert.Equal((2014, 2050), (s.MinBuiltInYear, s.MaxBuiltInYear));
        Assert.True((await Cal(x => x.GetAsync())).IsHoliday(D(9, 15)));
    }

    [Fact]
    public async Task 끄거나_ask_면_토일만()
    {
        await Cal(x => x.UpdateSettingsAsync(new UpdateWorkCalendarSettingsDto(Holidays: "ask")));
        Assert.False((await Cal(x => x.GetAsync())).HasHolidays);
        Assert.Empty(await Cal(x => x.GetHolidayDatesAsync()));
        await Assert.ThrowsAsync<ArgumentException>(() => Cal(x => x.UpdateSettingsAsync(new UpdateWorkCalendarSettingsDto(Holidays: "maybe"))));
    }

    [Fact]
    public async Task 직접_추가_근무일로_삭제()
    {
        var added = await Cal(x => x.AddAsync(new AddCalendarDayDto(D(4, 15), "창립기념일")));
        await Cal(async x => { await x.SetWorkdayAsync(D(5, 13), true); return 0; }); // 부처님오신날 근무
        var cal = await Cal(x => x.GetAsync());
        Assert.True(cal.IsHoliday(D(4, 15)));
        Assert.False(cal.IsHoliday(D(5, 13)));

        var year = await Cal(x => x.GetYearAsync(2027));
        Assert.True(year.BuiltInAvailable);
        Assert.Equal("Manual", year.Days.Single(d => d.Date == D(4, 15)).Source);
        var buddha = year.Days.Single(d => d.Date == D(5, 13));
        Assert.True(buddha.IsWorkday);
        Assert.Equal("BuiltIn", buddha.Source);

        Assert.True(await Cal(x => x.RemoveAsync(added.Id!.Value)));
        await Cal(async x => { await x.SetWorkdayAsync(D(5, 13), false); return 0; });
        cal = await Cal(x => x.GetAsync());
        Assert.False(cal.IsHoliday(D(4, 15)));
        Assert.True(cal.IsHoliday(D(5, 13)));
        Assert.False((await Cal(x => x.GetYearAsync(2060))).BuiltInAvailable);
    }

    [Fact]
    public async Task ics_가져오기는_이미_있는_날을_건너뛴다()
    {
        const string ics = "BEGIN:VEVENT\nDTSTART;VALUE=DATE:20270915\nSUMMARY:Chuseok\nEND:VEVENT\n" +
                           "BEGIN:VEVENT\nDTSTART;VALUE=DATE:20270614\nDTEND;VALUE=DATE:20270616\nSUMMARY:Offsite\nEND:VEVENT\n";
        var r = await Cal(x => x.ImportIcsAsync(ics));
        Assert.Equal((2, 1, 3), (r.Added, r.Skipped, r.Total)); // 9/15 추석은 내장이라 건너뜀
        Assert.Equal(3, (await Cal(x => x.ImportIcsAsync(ics))).Skipped); // 다시 하면 전부 건너뜀
        var names = await Cal(x => x.GetHolidayDatesAsync(D(6, 1), D(6, 30)));
        Assert.Equal(["Offsite", "Offsite"], names.Select(n => n.Name));
    }

    private async Task<(int pid, int pred, int succ)> SeedChainAsync()
    {
        var pid = await _h.CreateProjectAsync("릴리스");
        return await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var a = new WbsItem { ProjectId = pid, Name = "선행", Status = WbsStatus.InProgress, Assignee = "", Notes = "", StartDate = D(9, 6), EndDate = D(9, 10) };
            var b = new WbsItem { ProjectId = pid, Name = "후행", Status = WbsStatus.Waiting, Assignee = "", Notes = "", StartDate = D(9, 6), EndDate = D(9, 8) };
            db.WbsItems.AddRange(a, b);
            await db.SaveChangesAsync();
            db.WbsDependencies.Add(new WbsDependency { PredecessorId = a.Id, SuccessorId = b.Id, Type = WbsDependencyType.FinishToStart });
            await db.SaveChangesAsync();
            return (pid, a.Id, b.Id);
        });
    }

    [Fact]
    public async Task 일정_재조정은_영업일_길이를_지키고_공휴일을_건너뛴다()
    {
        var (pid, _, succ) = await SeedChainAsync();
        var r = await _h.Svc<SchedulingService, RescheduleResultDto>(s => s.PreviewProjectRescheduleAsync(pid));
        var shift = Assert.Single(r.Shifts);
        Assert.Equal(succ, shift.WbsItemId);
        Assert.Equal(D(9, 13), shift.NewStart);  // 선행 금 9/10 다음 영업일
        Assert.Equal(D(9, 20), shift.NewEnd);    // 3영업일: 9/13 + (추석 9/14~16 건너뜀) 9/17·9/20 — 예전엔 달력일로 9/15
    }

    [Fact]
    public async Task 진척_가중치는_공휴일을_뺀다()
    {
        var pid = await _h.CreateProjectAsync("추석 낀 작업");
        await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            db.WbsItems.Add(new WbsItem { ProjectId = pid, Name = "결제 연동", Status = WbsStatus.InProgress, Assignee = "", Notes = "", StartDate = D(9, 13), EndDate = D(9, 24) });
            return await db.SaveChangesAsync();
        });
        var row = (await _h.Svc<MonitoringService, MonitoringChartsDto>(s => s.GetChartsAsync())).WbsProgress.Single(x => x.ProjectId == pid);
        Assert.Equal(7, row.WeightTotal); // 10영업일 − 추석 3일
        var impact = await Cal(x => x.GetImpactAsync());
        Assert.Equal(1, impact.WeightChangedTasks);
        Assert.Equal(("결제 연동", 10, 7), (impact.ExampleTask, impact.ExampleBefore, impact.ExampleAfter));

        await Cal(x => x.UpdateSettingsAsync(new UpdateWorkCalendarSettingsDto(Holidays: "off")));
        row = (await _h.Svc<MonitoringService, MonitoringChartsDto>(s => s.GetChartsAsync())).WbsProgress.Single(x => x.ProjectId == pid);
        Assert.Equal(10, row.WeightTotal);
    }
}
