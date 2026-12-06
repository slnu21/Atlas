using System.Globalization;
using System.Text;

namespace ProjectManager.Core.Domain;

// .ics(iCalendar) 에서 하루짜리·여러 날 일정을 날짜 목록으로 — 근무 달력 가져오기(5-3).
// 지원: VEVENT 의 DTSTART/DTEND(VALUE=DATE 또는 날짜-시각 — 날짜 부분만), SUMMARY, 줄 접기(RFC 5545 3.1), 이스케이프.
// DTEND 는 '다음 날 0시'(배타)라 마지막 날에서 뺀다. DTEND 없으면 하루. 반복(RRULE)은 지원하지 않는다(공휴일 달력은 날짜별로 풀려 있다).
public static class IcsCalendar
{
    public const int MaxDaysPerEvent = 31;

    public static IReadOnlyList<PublicHoliday> Parse(string content)
    {
        var result = new List<PublicHoliday>();
        DateTime? start = null, end = null; string summary = ""; var inEvent = false;
        foreach (var line in Unfold(content))
        {
            if (line.Equals("BEGIN:VEVENT", StringComparison.OrdinalIgnoreCase)) { inEvent = true; start = end = null; summary = ""; continue; }
            if (line.Equals("END:VEVENT", StringComparison.OrdinalIgnoreCase))
            {
                if (inEvent && start is DateTime s)
                {
                    var last = end is DateTime e && e > s ? e.AddDays(-1) : s;
                    if ((last - s).TotalDays > MaxDaysPerEvent) last = s.AddDays(MaxDaysPerEvent);
                    for (var d = s; d <= last; d = d.AddDays(1)) result.Add(new PublicHoliday(d, summary));
                }
                inEvent = false; continue;
            }
            if (!inEvent) continue;
            var colon = line.IndexOf(':');
            if (colon <= 0) continue;
            var name = line[..colon].Split(';')[0].ToUpperInvariant();
            var value = line[(colon + 1)..];
            switch (name)
            {
                case "DTSTART": start = ParseDate(value); break;
                case "DTEND": end = ParseDate(value); break;
                case "SUMMARY": summary = Unescape(value).Trim(); break;
            }
        }
        return result.GroupBy(h => h.Date).Select(g => g.First()).OrderBy(h => h.Date).ToList();
    }

    private static DateTime? ParseDate(string v)
    {
        var digits = v.Trim();
        if (digits.Length < 8) return null;
        return DateTime.TryParseExact(digits[..8], "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;
    }

    private static IEnumerable<string> Unfold(string content)
    {
        var sb = new StringBuilder();
        foreach (var raw in content.Replace("\r\n", "\n").Split('\n'))
        {
            if (raw.Length > 0 && (raw[0] == ' ' || raw[0] == '\t')) { sb.Append(raw, 1, raw.Length - 1); continue; }
            if (sb.Length > 0) yield return sb.ToString();
            sb.Clear().Append(raw);
        }
        if (sb.Length > 0) yield return sb.ToString();
    }

    private static string Unescape(string v) =>
        v.Replace(@"\n", " ").Replace(@"\N", " ").Replace(@"\,", ",").Replace(@"\;", ";").Replace(@"\\", @"\");
}
