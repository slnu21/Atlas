using System.Globalization;

namespace ProjectManager.Core.Domain;

// 대한민국 공휴일 — 「관공서의 공휴일에 관한 규정」을 규칙으로 계산(5-3). 연도표를 해마다 고치지 않아도 된다.
// - 양력 고정일 + 음력 명절(설·추석·부처님오신날). 음력은 .NET KoreanLunisolarCalendar(한국천문연구원 기준,
//   ~2051-02-10) — 중국 음력과 하루 어긋나는 해가 있어(예: 2027 설날 한국 2/7, 중국 2/6) 중국식 표를 쓰면 틀린다.
// - 대체공휴일: 설·추석 연휴는 일요일 또는 다른 공휴일과 겹칠 때만(토요일 겹침은 대체 없음, 2014~).
//   어린이날(2014~)·삼일절·광복절·개천절·한글날(2021~)·부처님오신날·성탄절(2023~)은 토·일 또는 다른 공휴일과
//   겹치면 다음 비공휴일 평일. 신정·현충일은 대체 없음.
// - 선거일·임시공휴일은 규칙으로 정할 수 없어 Extras 표(알려진 것만, 앱 업데이트로 보탠다) + 사용자 직접 추가.
public static class KoreanHolidays
{
    public const int MinYear = 2014;
    public const int MaxYear = 2050;

    private static readonly KoreanLunisolarCalendar Lunar = new();

    // 알려진 선거일·임시공휴일 — 규칙 밖. 새로 발표되면 여기에 보탠다.
    public static readonly IReadOnlyList<PublicHoliday> Extras =
    [
        new(new DateTime(2017, 5, 9), "제19대 대통령 선거"),
        new(new DateTime(2017, 10, 2), "임시공휴일"),
        new(new DateTime(2018, 6, 13), "제7회 전국동시지방선거"),
        new(new DateTime(2020, 4, 15), "제21대 국회의원 선거"),
        new(new DateTime(2020, 8, 17), "임시공휴일"),
        new(new DateTime(2022, 3, 9), "제20대 대통령 선거"),
        new(new DateTime(2022, 6, 1), "제8회 전국동시지방선거"),
        new(new DateTime(2023, 10, 2), "임시공휴일"),
        new(new DateTime(2024, 4, 10), "제22대 국회의원 선거"),
        new(new DateTime(2024, 10, 1), "임시공휴일(국군의 날)"),
        new(new DateTime(2025, 1, 27), "임시공휴일"),
        new(new DateTime(2025, 6, 3), "제21대 대통령 선거"),
        new(new DateTime(2026, 6, 3), "제9회 전국동시지방선거"),
    ];

    public static bool Supports(int year) => year is >= MinYear and <= MaxYear;

    // 그해 공휴일 전부(주말과 겹치는 날 포함, 날짜순). 지원 범위 밖이면 빈 목록.
    public static IReadOnlyList<PublicHoliday> For(int year)
    {
        if (!Supports(year)) return [];
        var list = new List<PublicHoliday>();
        void Add(DateTime d, string name) => list.Add(new PublicHoliday(d.Date, name));

        var seol = LunarDate(year, 1, 1);
        var chuseok = LunarDate(year, 8, 15);
        var buddha = LunarDate(year, 4, 8);

        Add(new DateTime(year, 1, 1), "신정");
        Add(seol.AddDays(-1), "설날 연휴");
        Add(seol, "설날");
        Add(seol.AddDays(1), "설날 연휴");
        Add(new DateTime(year, 3, 1), "삼일절");
        Add(new DateTime(year, 5, 5), "어린이날");
        Add(buddha, "부처님오신날");
        Add(new DateTime(year, 6, 6), "현충일");
        Add(new DateTime(year, 8, 15), "광복절");
        Add(chuseok.AddDays(-1), "추석 연휴");
        Add(chuseok, "추석");
        Add(chuseok.AddDays(1), "추석 연휴");
        Add(new DateTime(year, 10, 3), "개천절");
        Add(new DateTime(year, 10, 9), "한글날");
        Add(new DateTime(year, 12, 25), "성탄절");
        foreach (var x in Extras.Where(x => x.Date.Year == year)) Add(x.Date, x.Name);

        // 같은 날 두 공휴일(예: 2025-05-05 어린이날·부처님오신날)은 '겹침' — 대체 판단에 쓴다.
        var counts = list.GroupBy(h => h.Date).ToDictionary(g => g.Key, g => g.Count());
        var taken = counts.Keys.ToHashSet();
        bool Weekend(DateTime d) => d.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday;
        DateTime NextFree(DateTime d)
        {
            var n = d.AddDays(1);
            while (Weekend(n) || taken.Contains(n)) n = n.AddDays(1);
            return n;
        }
        var subs = new List<PublicHoliday>();
        // 한 날짜에서 대체는 최대 1일 — 같은 날 두 공휴일(2025-05-05)이든 주말+겹침이든 하루만 대체(인사혁신처 운영 기준).
        var usedDates = new HashSet<DateTime>();
        void Substitute(string baseName, IEnumerable<DateTime> days, bool saturdayCounts)
        {
            // 연휴는 끝난 뒤 첫 비공휴일부터 차례로.
            var span = days.ToList();
            var need = 0;
            foreach (var d in span)
            {
                var hit = d.DayOfWeek == DayOfWeek.Sunday
                          || (saturdayCounts && d.DayOfWeek == DayOfWeek.Saturday)
                          || counts[d] > 1;
                if (hit && usedDates.Add(d)) need++;
            }
            var cursor = span.Max();
            for (var i = 0; i < need; i++)
            {
                cursor = NextFree(cursor);
                taken.Add(cursor);
                subs.Add(new PublicHoliday(cursor, $"{baseName} 대체공휴일"));
            }
        }
        // 설·추석 — 일요일·다른 공휴일 겹침만(2014~).
        Substitute("설날", [seol.AddDays(-1), seol, seol.AddDays(1)], saturdayCounts: false);
        Substitute("추석", [chuseok.AddDays(-1), chuseok, chuseok.AddDays(1)], saturdayCounts: false);
        // 단일 공휴일 — 토·일·겹침(시행 연도부터).
        void Single(DateTime d, string name, int since) { if (year >= since) Substitute(name, [d], saturdayCounts: true); }
        Single(new DateTime(year, 5, 5), "어린이날", 2014);
        Single(new DateTime(year, 3, 1), "삼일절", 2021);   // 2021-08 개정(국경일 확대) — 2021 광복절부터 적용
        Single(new DateTime(year, 8, 15), "광복절", 2021);
        Single(new DateTime(year, 10, 3), "개천절", 2021);
        Single(new DateTime(year, 10, 9), "한글날", 2021);
        Single(buddha, "부처님오신날", 2023);
        Single(new DateTime(year, 12, 25), "성탄절", 2023);

        return list.Concat(subs).OrderBy(h => h.Date).ToList();
    }

    // 음력 month/day(평달) → 양력. 윤달이 앞에 끼면 달 번호를 하나 민다.
    public static DateTime LunarDate(int year, int month, int day)
    {
        var leap = Lunar.GetLeapMonth(year);
        var m = leap > 0 && month >= leap ? month + 1 : month;
        return Lunar.ToDateTime(year, m, day, 0, 0, 0, 0).Date;
    }
}
