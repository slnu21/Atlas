using System.ComponentModel;
using ModelContextProtocol.Server;
using ProjectManager.Application.Services;
using ProjectManager.Core.DTOs;

namespace ProjectManager.Mcp.Tools;

// 근무 달력(5-3) — 앱 전체 하나. 영업일 계산이 공휴일을 건너뛴다.
[McpServerToolType]
public static class CalendarTools
{
    [McpServerTool(Name = "atlas_calendar_list", ReadOnly = true, Idempotent = true, OpenWorld = false),
     Description("근무 달력 조회 — 설정(holidays on|off|ask, country)과 그해 공휴일 목록(내장 평일 공휴일 + 직접·.ics 항목, isWorkday=근무일로 바꾼 내장). year 생략 시 올해.")]
    public static async Task<string> List(WorkCalendarService svc, int? year = null) =>
        McpJson.Serialize(new { settings = await svc.GetSettingsAsync(), year = await svc.GetYearAsync(year ?? DateTime.Today.Year) });

    [McpServerTool(Name = "atlas_calendar_update", Destructive = false, Idempotent = true, OpenWorld = false),
     Description("근무 달력 쓰기 — action: set(holidays=on|off, country=KR|none) | add(date, name: 회사 휴무일·임시공휴일·선거일) | remove(id) | workday(date: 내장 공휴일을 근무일로) | unworkday(date). 공휴일 반영을 켜거나 바꾸면 진척 가중치·용량이 바뀌므로 사용자에게 먼저 물을 것.")]
    public static async Task<string> Update(
        WorkCalendarService svc,
        [Description("set | add | remove | workday | unworkday")] string action,
        [Description("set: on|off")] string? holidays = null,
        [Description("set: KR|none")] string? country = null,
        [Description("add/workday/unworkday: YYYY-MM-DD")] DateTime? date = null,
        [Description("add: 이름")] string? name = null,
        [Description("remove: 사용자 항목 id")] int? id = null)
    {
        switch (action)
        {
            case "set": return McpJson.Serialize(await svc.UpdateSettingsAsync(new UpdateWorkCalendarSettingsDto(holidays, country)));
            case "add":
                if (date is null || string.IsNullOrWhiteSpace(name)) throw new InvalidOperationException("add 는 date·name 필요");
                return McpJson.Serialize(await svc.AddAsync(new AddCalendarDayDto(date.Value, name)));
            case "remove":
                if (id is null) throw new InvalidOperationException("remove 는 id 필요");
                return McpJson.Serialize(new { deleted = await svc.RemoveAsync(id.Value), id });
            case "workday":
            case "unworkday":
                if (date is null) throw new InvalidOperationException($"{action} 는 date 필요");
                await svc.SetWorkdayAsync(date.Value, action == "workday");
                return McpJson.Serialize(new { date = date.Value.ToString("yyyy-MM-dd"), workday = action == "workday" });
            default: throw new InvalidOperationException("action 은 set|add|remove|workday|unworkday");
        }
    }
}
