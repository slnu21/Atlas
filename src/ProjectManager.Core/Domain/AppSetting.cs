namespace ProjectManager.Core.Domain;

// 서버 쪽 앱 설정(키-값). 계산에 쓰여 서버·CLI·MCP 가 모두 알아야 하는 설정만 — 화면 취향은 프론트 localStorage.
// 첫 사용: 근무 달력(calendar.holidays = on|off|ask, calendar.country = KR|none).
public class AppSetting
{
    public string Key { get; set; } = string.Empty;
    public string Value { get; set; } = string.Empty;
}
