using ProjectManager.Core.Domain;

namespace ProjectManager.Tests.Domain;

/// <summary>대한민국 공휴일 규칙 계산(5-3) — 실제 공휴일(인사혁신처 발표·달력)과 대조.</summary>
public sealed class KoreanHolidaysTests
{
    private static string[] Weekday(int year) =>
        KoreanHolidays.For(year).Where(h => !WorkCalendar.IsWeekend(h.Date)).Select(h => h.Date.ToString("MM-dd")).Distinct().ToArray();

    [Fact]
    public void 음력_명절은_한국_기준() // 2027 설날 = 한국 2/7 (중국 춘절 2/6)
    {
        Assert.Equal(new DateTime(2024, 2, 10), KoreanHolidays.LunarDate(2024, 1, 1));
        Assert.Equal(new DateTime(2025, 10, 6), KoreanHolidays.LunarDate(2025, 8, 15));   // 윤6월 뒤
        Assert.Equal(new DateTime(2025, 5, 5), KoreanHolidays.LunarDate(2025, 4, 8));
        Assert.Equal(new DateTime(2027, 2, 7), KoreanHolidays.LunarDate(2027, 1, 1));
        Assert.Equal(new DateTime(2028, 10, 3), KoreanHolidays.LunarDate(2028, 8, 15));
    }

    [Fact]
    public void Y2024년_평일_공휴일() => Assert.Equal(
        ["01-01", "02-09", "02-12", "03-01", "04-10", "05-06", "05-15", "06-06", "08-15", "09-16", "09-17", "09-18", "10-01", "10-03", "10-09", "12-25"],
        Weekday(2024)); // 설 2/9~11(2/11 일→2/12 대체) · 어린이날 일→5/6 · 총선 4/10 · 임시 10/1

    [Fact]
    public void Y2025년_평일_공휴일_같은_날_두_공휴일은_대체_하루()
    {
        Assert.Equal(
            ["01-01", "01-27", "01-28", "01-29", "01-30", "03-03", "05-05", "05-06", "06-03", "06-06", "08-15", "10-03", "10-06", "10-07", "10-08", "10-09", "12-25"],
            Weekday(2025)); // 삼일절 토→3/3 · 어린이날=부처님오신날 5/5 → 5/6 하루만 · 추석 10/5(일)~7 → 10/8
        Assert.Single(KoreanHolidays.For(2025), h => h.Name.Contains("대체") && h.Date.Month == 5);
    }

    [Fact]
    public void Y2026년은_Cairn_표와_같다() => Assert.Equal(
        ["01-01", "02-16", "02-17", "02-18", "03-02", "05-05", "05-25", "06-03", "08-17", "09-24", "09-25", "10-05", "10-09", "12-25"],
        Weekday(2026)); // 추석 9/26 토 — 설·추석은 토요일 겹침에 대체 없음

    [Fact]
    public void Y2027년_설날_대체는_화요일() => Assert.Equal(
        ["01-01", "02-08", "02-09", "03-01", "05-05", "05-13", "08-16", "09-14", "09-15", "09-16", "10-04", "10-11", "12-27"],
        Weekday(2027)); // 설 2/6(토)~2/8, 2/7 일요일 → 2/9 대체 (Cairn 표는 중국식 2/5~2/8 로 틀림)

    [Fact]
    public void Y2028년_추석과_개천절_겹침은_대체_하루()
    {
        var subs = KoreanHolidays.For(2028).Where(h => h.Name.Contains("대체")).Select(h => h.Date.ToString("MM-dd")).ToArray();
        Assert.Contains("10-05", subs);                 // 추석 10/2~4 중 10/3 개천절 겹침 → 10/5
        Assert.DoesNotContain("10-06", subs);
    }

    [Fact]
    public void 지원_범위()
    {
        Assert.Empty(KoreanHolidays.For(2013));
        Assert.Empty(KoreanHolidays.For(2051));
        for (var y = KoreanHolidays.MinYear; y <= KoreanHolidays.MaxYear; y++)
            Assert.InRange(KoreanHolidays.For(y).Count, 15, 22);
    }
}
