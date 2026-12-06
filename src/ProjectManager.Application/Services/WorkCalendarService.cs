using Microsoft.EntityFrameworkCore;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Application.Services;

// 근무 달력(5-3) — 앱 전체 하나. 내장(대한민국, 규칙 계산) + 사용자 항목(직접·.ics, 내장을 근무일로) + 설정 2개.
// 영업일을 세는 서비스들은 GetAsync() 의 WorkCalendar 를 계산 함수에 넘긴다. 스코프(요청) 안에서는 한 번만 만든다.
public class WorkCalendarService(AppDbContext db)
{
    public const string KeyHolidays = "calendar.holidays";
    public const string KeyCountry = "calendar.country";
    private static readonly string[] Modes = ["on", "off", "ask"];
    private static readonly string[] Countries = ["KR", "none"];

    private WorkCalendar? _cached;

    public async Task<WorkCalendarSettingsDto> GetSettingsAsync()
    {
        var map = await db.AppSettings.AsNoTracking().ToDictionaryAsync(x => x.Key, x => x.Value);
        return new WorkCalendarSettingsDto(
            map.GetValueOrDefault(KeyHolidays) is { } h && Modes.Contains(h) ? h : "off",
            map.GetValueOrDefault(KeyCountry) is { } c && Countries.Contains(c) ? c : "KR",
            KoreanHolidays.MinYear, KoreanHolidays.MaxYear);
    }

    public async Task<WorkCalendarSettingsDto> UpdateSettingsAsync(UpdateWorkCalendarSettingsDto dto)
    {
        if (dto.Holidays is { } h)
        {
            if (!Modes.Contains(h)) throw new ArgumentException($"holidays 는 {string.Join("|", Modes)}");
            await SetAsync(KeyHolidays, h);
        }
        if (dto.Country is { } c)
        {
            if (!Countries.Contains(c)) throw new ArgumentException($"country 는 {string.Join("|", Countries)}");
            await SetAsync(KeyCountry, c);
        }
        await db.SaveChangesAsync();
        _cached = null;
        return await GetSettingsAsync();
    }

    private async Task SetAsync(string key, string value)
    {
        var row = await db.AppSettings.FindAsync(key);
        if (row is null) db.AppSettings.Add(new AppSetting { Key = key, Value = value });
        else row.Value = value;
    }

    // 계산용 달력. 공휴일 반영이 on 이 아니면(off·ask) 토·일만.
    public async Task<WorkCalendar> GetAsync()
    {
        if (_cached is not null) return _cached;
        var s = await GetSettingsAsync();
        if (s.Holidays != "on") return _cached = WorkCalendar.WeekendsOnly;
        var user = await db.CalendarDays.AsNoTracking().ToListAsync();
        var off = BuiltInDates(s.Country);
        foreach (var u in user)
            if (u.Kind == CalendarDayKind.Workday) off.Remove(u.Date.Date); else off.Add(u.Date.Date);
        return _cached = new WorkCalendar(off);
    }

    // 실제로 쓰이는 쉬는 평일 목록(이름 포함) — 프론트용. 반영이 꺼져 있으면 빈 목록.
    public async Task<IReadOnlyList<HolidayDateDto>> GetHolidayDatesAsync(DateTime? from = null, DateTime? to = null)
    {
        var cal = await GetAsync();
        if (!cal.HasHolidays) return [];
        var s = await GetSettingsAsync();
        var names = new Dictionary<DateTime, string>();
        if (s.Country == "KR")
            for (var y = KoreanHolidays.MinYear; y <= KoreanHolidays.MaxYear; y++)
                foreach (var h in KoreanHolidays.For(y)) names.TryAdd(h.Date, h.Name);
        foreach (var u in await db.CalendarDays.AsNoTracking().Where(x => x.Kind == CalendarDayKind.Holiday).ToListAsync())
            names[u.Date.Date] = u.Name;
        return cal.Holidays
            .Where(d => (from is null || d >= from.Value.Date) && (to is null || d <= to.Value.Date))
            .OrderBy(d => d)
            .Select(d => new HolidayDateDto(d, names.GetValueOrDefault(d, "")))
            .ToList();
    }

    // 설정 화면 한 해 목록 — 내장(평일만) + 사용자 항목. 꺼져 있어도 보여 준다(무엇이 반영될지).
    public async Task<WorkCalendarYearDto> GetYearAsync(int year)
    {
        var s = await GetSettingsAsync();
        var from = new DateTime(year, 1, 1); var to = new DateTime(year, 12, 31);
        var user = await db.CalendarDays.AsNoTracking().Where(x => x.Date >= from && x.Date <= to).ToListAsync();
        var byDate = user.ToDictionary(x => x.Date.Date);
        var days = new List<WorkCalendarDayDto>();
        var builtIn = s.Country == "KR" ? KoreanHolidays.For(year).Where(h => !WorkCalendar.IsWeekend(h.Date)).ToList() : [];
        var builtInDates = new HashSet<DateTime>();
        foreach (var g in builtIn.GroupBy(h => h.Date))
        {
            builtInDates.Add(g.Key);
            var name = string.Join(" · ", g.Select(h => h.Name).Distinct());
            byDate.TryGetValue(g.Key, out var over);
            days.Add(over?.Kind == CalendarDayKind.Workday
                ? new WorkCalendarDayDto(over.Id, g.Key, name, "BuiltIn", true)
                : new WorkCalendarDayDto(null, g.Key, name, "BuiltIn", false));
        }
        foreach (var u in user.Where(u => u.Kind == CalendarDayKind.Holiday && !builtInDates.Contains(u.Date.Date)))
            days.Add(new WorkCalendarDayDto(u.Id, u.Date.Date, u.Name, u.Source.ToString(), false));
        return new WorkCalendarYearDto(year, s.Country == "KR" && KoreanHolidays.Supports(year), days.OrderBy(d => d.Date).ToList());
    }

    public async Task<WorkCalendarDayDto> AddAsync(AddCalendarDayDto dto, CalendarDaySource source = CalendarDaySource.Manual)
    {
        var date = dto.Date.Date;
        var name = (dto.Name ?? "").Trim();
        if (name.Length == 0) throw new ArgumentException("이름을 입력하세요");
        var row = await db.CalendarDays.FirstOrDefaultAsync(x => x.Date == date);
        if (row is null) db.CalendarDays.Add(row = new CalendarDay { Date = date });
        row.Name = name.Length > 200 ? name[..200] : name;
        row.Kind = CalendarDayKind.Holiday;
        row.Source = source;
        await db.SaveChangesAsync();
        _cached = null;
        return new WorkCalendarDayDto(row.Id, date, row.Name, source.ToString(), false);
    }

    // 사용자 항목 삭제(직접·.ics 추가분, 또는 '근무일로' 되돌리기 취소).
    public async Task<bool> RemoveAsync(int id)
    {
        var row = await db.CalendarDays.FindAsync(id);
        if (row is null) return false;
        db.CalendarDays.Remove(row);
        await db.SaveChangesAsync();
        _cached = null;
        return true;
    }

    // 내장 공휴일을 근무일로(workday=true) / 다시 쉬는 날로(false).
    public async Task SetWorkdayAsync(DateTime date, bool workday)
    {
        var d = date.Date;
        var row = await db.CalendarDays.FirstOrDefaultAsync(x => x.Date == d);
        if (workday)
        {
            if (row is null) db.CalendarDays.Add(new CalendarDay { Date = d, Name = "근무일", Kind = CalendarDayKind.Workday });
            else { row.Kind = CalendarDayKind.Workday; }
        }
        else if (row is { Kind: CalendarDayKind.Workday }) db.CalendarDays.Remove(row);
        await db.SaveChangesAsync();
        _cached = null;
    }

    // .ics 가져오기 — 이미 있는 날짜(내장 공휴일·사용자 항목)는 건너뛴다.
    public async Task<ImportIcsResultDto> ImportIcsAsync(string content)
    {
        var parsed = IcsCalendar.Parse(content ?? "");
        var s = await GetSettingsAsync();
        var existing = (await db.CalendarDays.AsNoTracking().Select(x => x.Date).ToListAsync()).Select(d => d.Date).ToHashSet();
        var builtIn = BuiltInDates(s.Country);
        var added = 0;
        foreach (var h in parsed)
        {
            if (existing.Contains(h.Date) || builtIn.Contains(h.Date)) continue;
            db.CalendarDays.Add(new CalendarDay
            {
                Date = h.Date, Name = string.IsNullOrWhiteSpace(h.Name) ? "가져온 휴일" : (h.Name.Length > 200 ? h.Name[..200] : h.Name),
                Kind = CalendarDayKind.Holiday, Source = CalendarDaySource.Ics,
            });
            existing.Add(h.Date);
            added++;
        }
        await db.SaveChangesAsync();
        _cached = null;
        return new ImportIcsResultDto(added, parsed.Count - added, parsed.Count);
    }

    // 공휴일 반영을 켜면 달라지는 것 — 가중치(공수 없는 일반 작업)의 영업일 수·담당자 배정 기간.
    public async Task<WorkCalendarImpactDto> GetImpactAsync()
    {
        var s = await GetSettingsAsync();
        var off = BuiltInDates(s.Country);
        foreach (var u in await db.CalendarDays.AsNoTracking().ToListAsync())
            if (u.Kind == CalendarDayKind.Workday) off.Remove(u.Date.Date); else off.Add(u.Date.Date);
        var on = new WorkCalendar(off);
        var parentIds = (await db.WbsItems.Where(w => w.ParentId != null).Select(w => w.ParentId!.Value).Distinct().ToListAsync()).ToHashSet();
        var tasks = await db.WbsItems.AsNoTracking()
            .Where(w => w.Kind == WbsKind.Task && w.StartDate != null && w.EndDate != null && (w.EstimateHours == null || w.EstimateHours <= 0))
            .Select(w => new { w.Id, w.Name, Start = w.StartDate!.Value, End = w.EndDate!.Value })
            .ToListAsync();
        int changed = 0; string? exName = null; int? exBefore = null, exAfter = null; var bestDiff = 0;
        foreach (var t in tasks.Where(t => !parentIds.Contains(t.Id)))
        {
            var before = WorkCalendar.WeekendsOnly.WorkingDaysInclusive(t.Start, t.End);
            var after = on.WorkingDaysInclusive(t.Start, t.End);
            if (before == after) continue;
            changed++;
            if (before - after > bestDiff) { bestDiff = before - after; exName = t.Name; exBefore = before; exAfter = after; }
        }
        // 담당자: 배정된 작업 기간에 공휴일이 끼는 사람(용량·수요 분배가 달라진다).
        var assignments = await db.WbsAssignments.AsNoTracking()
            .Where(a => a.WbsItem.StartDate != null && a.WbsItem.EndDate != null)
            .Select(a => new { a.ResourceId, Start = a.WbsItem.StartDate!.Value, End = a.WbsItem.EndDate!.Value })
            .ToListAsync();
        var resources = assignments.Where(a => on.Holidays.Any(h => h >= a.Start.Date && h <= a.End.Date))
            .Select(a => a.ResourceId).Distinct().Count();
        return new WorkCalendarImpactDto(changed, resources, exName, exBefore, exAfter);
    }

    private static readonly Dictionary<string, HashSet<DateTime>> BuiltInCache = new();
    private static readonly object BuiltInLock = new();

    // 내장 공휴일 중 평일인 날(전 지원 연도). 계산이 순수라 나라별로 한 번만.
    private static HashSet<DateTime> BuiltInDates(string country)
    {
        if (country != "KR") return [];
        lock (BuiltInLock)
        {
            if (!BuiltInCache.TryGetValue(country, out var set))
            {
                set = [];
                for (var y = KoreanHolidays.MinYear; y <= KoreanHolidays.MaxYear; y++)
                    foreach (var h in KoreanHolidays.For(y))
                        if (!WorkCalendar.IsWeekend(h.Date)) set.Add(h.Date);
                BuiltInCache[country] = set;
            }
            return [.. set];
        }
    }
}
