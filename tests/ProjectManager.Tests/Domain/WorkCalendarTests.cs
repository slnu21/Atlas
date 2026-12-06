using ProjectManager.Core.Domain;

namespace ProjectManager.Tests.Domain;

/// <summary>근무 달력(5-3) — 영업일 세기·전진, 가중치, .ics 읽기.</summary>
public sealed class WorkCalendarTests
{
    private static DateTime D(int y, int m, int d) => new(y, m, d);
    // 2027 추석 9/14(화)~16(목)
    private static readonly WorkCalendar Chuseok = new([D(2027, 9, 14), D(2027, 9, 15), D(2027, 9, 16), D(2027, 9, 18)]);

    [Fact]
    public void 주말_공휴일은_무시하고_평일_공휴일만_뺀다()
    {
        Assert.Equal(3, Chuseok.Holidays.Count); // 9/18 토요일은 빠짐
        Assert.Equal(10, WorkCalendar.WeekendsOnly.WorkingDaysInclusive(D(2027, 9, 13), D(2027, 9, 24)));
        Assert.Equal(7, Chuseok.WorkingDaysInclusive(D(2027, 9, 13), D(2027, 9, 24)));
        Assert.Equal(0, Chuseok.WorkingDaysInclusive(D(2027, 9, 24), D(2027, 9, 13)));
    }

    [Fact]
    public void 전진은_쉬는_날을_건너뛴다()
    {
        Assert.Equal(D(2027, 9, 17), Chuseok.Advance(D(2027, 9, 13), 1));  // 월 → (화수목 추석) → 금
        Assert.Equal(D(2027, 9, 17), Chuseok.Advance(D(2027, 9, 14), 0));  // 앵커가 공휴일이면 다음 영업일
        Assert.Equal(D(2027, 9, 13), Chuseok.Advance(D(2027, 9, 17), -1));
        Assert.Equal(4, Chuseok.WorkingDaysInWeek(D(2027, 9, 1), D(2027, 9, 30), D(2027, 9, 13)) + 2); // 그 주 영업일 2
    }

    [Fact]
    public void 가중치는_달력을_따른다()
    {
        Assert.Equal(10, WbsWeight.Of(null, D(2027, 9, 13), D(2027, 9, 24)));
        Assert.Equal(7, WbsWeight.Of(null, D(2027, 9, 13), D(2027, 9, 24), cal: Chuseok));
        Assert.Equal(1, WbsWeight.Of(null, D(2027, 9, 14), D(2027, 9, 16), cal: Chuseok)); // 전부 공휴일 → 최소 1
    }

    [Fact]
    public void ics_하루_여러날_접기_이스케이프()
    {
        const string ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270415\r\nDTEND;VALUE=DATE:20270416\r\nSUMMARY:창립\r\n 기념일\r\nEND:VEVENT\r\n" +
                           "BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270614\r\nDTEND;VALUE=DATE:20270617\r\nSUMMARY:Offsite\\, Seoul\r\nEND:VEVENT\r\n" +
                           "BEGIN:VEVENT\r\nDTSTART:20271001T090000Z\r\nSUMMARY:시각 있는 일정\r\nEND:VEVENT\r\n" +
                           "BEGIN:VEVENT\r\nSUMMARY:날짜 없음\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        var days = IcsCalendar.Parse(ics);
        Assert.Equal(["2027-04-15", "2027-06-14", "2027-06-15", "2027-06-16", "2027-10-01"], days.Select(d => d.Date.ToString("yyyy-MM-dd")));
        Assert.Equal("창립기념일", days[0].Name);
        Assert.Equal("Offsite, Seoul", days[1].Name);
        Assert.Empty(IcsCalendar.Parse("garbage"));
    }
}
