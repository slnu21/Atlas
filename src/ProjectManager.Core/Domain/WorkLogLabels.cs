namespace ProjectManager.Core.Domain;

/// <summary>
/// 업무일지 자동 기록 문구 — "- [완료] (작업) 이름 - 담당자, 날짜" 의 [ ] 안(상태)과 ( ) 안(종류).
/// 사용자가 설정에서 고친다(서버 AppSetting "worklog.labels", JSON). 괄호는 형식이라 문구에 넣을 수 없다.
/// 한 번도 저장하지 않았으면 <see cref="Korean"/>(기존 동작과 같은 문구).
/// </summary>
public sealed record WorkLogLabels(
    string Started, string InProgress, string Waiting, string Completed,
    string NewIssue, string DirectionChange,
    string Task, string Issue, string Subtask, string Todo)
{
    public const int MaxLength = 20;

    public static readonly WorkLogLabels Korean = new("시작", "진행", "대기", "완료", "신규", "방향 전환", "작업", "이슈", "세부", "TODO");
    public static readonly WorkLogLabels English = new("Started", "In progress", "Waiting", "Done", "New", "Direction change", "Task", "Issue", "Subtask", "To-do");

    public string Kind(WorkLogKind kind) => kind switch
    {
        WorkLogKind.Issue => Issue,
        WorkLogKind.Subtask => Subtask,
        WorkLogKind.Todo => Todo,
        _ => Task,
    };

    public IEnumerable<string> All() => [Started, InProgress, Waiting, Completed, NewIssue, DirectionChange, Task, Issue, Subtask, Todo];

    public WorkLogLabels Trimmed() => new(
        Started.Trim(), InProgress.Trim(), Waiting.Trim(), Completed.Trim(), NewIssue.Trim(), DirectionChange.Trim(),
        Task.Trim(), Issue.Trim(), Subtask.Trim(), Todo.Trim());

    /// <summary>문제가 있으면 이유(한국어), 없으면 null. 비어 있음 · 괄호 [ ] ( ) · 줄바꿈 · 길이 초과.</summary>
    public static string? Validate(WorkLogLabels labels)
    {
        foreach (var raw in labels.All())
        {
            var v = (raw ?? string.Empty).Trim();
            if (v.Length == 0) return "비어 있는 문구가 있습니다.";
            if (v.Length > MaxLength) return $"문구는 {MaxLength}자까지입니다: {v}";
            if (v.IndexOfAny(['[', ']', '(', ')', '\n', '\r']) >= 0) return $"문구에 [ ] ( ) 와 줄바꿈은 넣을 수 없습니다: {v}";
        }
        return null;
    }
}
