namespace ProjectManager.Mcp;

/// <summary>
/// MCP 도구 묶음 — 기본은 <see cref="Core"/>(자주 쓰는 25개)만 노출해 클라이언트가 대화마다 싣는 도구 설명을 줄인다.
/// 나머지는 환경 변수 <c>ATLAS_MCP_TOOLSETS</c> 로 켠다: <c>all</c> 또는 묶음 이름을 쉼표로(<c>schedule,templates</c>).
/// 읽기 전용 모드(<see cref="McpReadOnlyMode"/>)는 이 결과에 한 번 더 걸린다.
/// 새 도구는 반드시 아래 어느 한 묶음에 넣는다 — 빠지면 McpToolsetsTests 가 실패한다.
/// </summary>
public static class McpToolsets
{
    public const string EnvVar = "ATLAS_MCP_TOOLSETS";
    public const string CoreName = "core";
    public const string AllName = "all";

    /// <summary>항상 켜지는 핵심 — 찾기·맥락, 작업·이슈·결정·업무 정보·회의록의 기본 쓰기, TODO 추가.</summary>
    public static readonly IReadOnlyList<string> Core =
    [
        // 찾기·맥락
        "atlas_search", "atlas_project_list", "atlas_project_get",
        "atlas_wbs_list", "atlas_wbs_get", "atlas_wbs_context", "atlas_my_work",
        // 작업
        "atlas_wbs_create", "atlas_wbs_update", "atlas_wbs_subtask_add", "atlas_wbs_subtask_update",
        // 이슈
        "atlas_issue_list", "atlas_issue_get", "atlas_issue_create", "atlas_issue_update",
        // 결정
        "atlas_decision_list", "atlas_decision_create", "atlas_decision_supersede",
        // 업무 정보
        "atlas_devinfo_list", "atlas_devinfo_create", "atlas_wbs_link_devinfo",
        // 회의록
        "atlas_meeting_list", "atlas_meeting_get", "atlas_meeting_create",
        // TODO
        "atlas_todo_create",
    ];

    /// <summary>선택 묶음 — 이름 → 도구. 핵심과 겹치지 않고, 묶음끼리도 겹치지 않는다.</summary>
    public static readonly IReadOnlyDictionary<string, IReadOnlyList<string>> Optional =
        new Dictionary<string, IReadOnlyList<string>>(StringComparer.OrdinalIgnoreCase)
        {
            ["projects"] =
            [
                "atlas_project_create", "atlas_project_update", "atlas_project_open_work",
                "atlas_project_close_open_work", "atlas_project_throughput",
            ],
            ["wbs"] = ["atlas_wbs_move", "atlas_wbs_subtask_list"],
            ["issues"] =
            [
                "atlas_issue_categories", "atlas_issue_link_wbs", "atlas_issue_unlink_wbs",
                "atlas_issue_wbs_links", "atlas_wbs_issue_links",
            ],
            ["decisions"] =
            [
                "atlas_decision_get", "atlas_decision_update", "atlas_decision_chain",
                "atlas_decision_withdraw", "atlas_decision_link", "atlas_decision_unlink",
            ],
            ["workinfo"] =
            [
                "atlas_devinfo_get", "atlas_devinfo_update", "atlas_devinfo_tags",
                "atlas_devinfo_wbs_links", "atlas_wbs_devinfo_links", "atlas_wbs_unlink_devinfo",
            ],
            ["meetings"] = ["atlas_meeting_update", "atlas_meeting_promote_action", "atlas_meeting_promote_decision"],
            ["todos"] = ["atlas_todo_list", "atlas_todo_get", "atlas_todo_update", "atlas_todo_complete"],
            ["resources"] =
            [
                "atlas_resource_list", "atlas_resource_get", "atlas_resource_create",
                "atlas_resource_update", "atlas_resource_resolve", "atlas_resource_assignments",
            ],
            ["schedule"] =
            [
                "atlas_plan_context", "atlas_wbs_deps", "atlas_wbs_link_dep", "atlas_wbs_unlink_dep",
                "atlas_wbs_reschedule", "atlas_calendar_list", "atlas_calendar_update",
                "atlas_resource_capacity", "atlas_resource_utilization",
            ],
            ["templates"] =
            [
                "atlas_template_list", "atlas_template_get", "atlas_template_create",
                "atlas_template_update", "atlas_template_apply", "atlas_template_from_project",
            ],
            ["records"] =
            [
                "atlas_changelog_list", "atlas_changelog_get", "atlas_changelog_create",
                "atlas_changelog_update", "atlas_changelog_to_worklog",
                "atlas_worklog_week", "atlas_worklog_upsert",
            ],
            ["delete"] =
            [
                "atlas_project_delete", "atlas_wbs_delete", "atlas_wbs_subtask_delete", "atlas_issue_delete",
                "atlas_decision_delete", "atlas_devinfo_delete", "atlas_meeting_delete", "atlas_todo_delete",
                "atlas_resource_delete", "atlas_template_delete", "atlas_changelog_delete",
            ],
        };

    /// <summary>
    /// 환경 변수 값 → 노출할 도구 이름 집합. null 이면 전부(<c>all</c>).
    /// 비었으면 핵심만. 모르는 이름은 <paramref name="unknown"/> 로 돌려준다(서버는 stderr 에 알린다).
    /// </summary>
    public static HashSet<string>? Resolve(string? value, out IReadOnlyList<string> unknown)
    {
        var names = (value ?? string.Empty)
            .Split([',', ';', ' '], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var bad = new List<string>();
        var allowed = new HashSet<string>(Core, StringComparer.Ordinal);
        foreach (var name in names)
        {
            if (name.Equals(AllName, StringComparison.OrdinalIgnoreCase))
            {
                unknown = bad;
                return null;
            }
            if (name.Equals(CoreName, StringComparison.OrdinalIgnoreCase)) continue;
            if (Optional.TryGetValue(name, out var tools)) allowed.UnionWith(tools);
            else bad.Add(name);
        }
        unknown = bad;
        return allowed;
    }
}
