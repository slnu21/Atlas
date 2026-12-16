using ProjectManager.Core.Domain;

namespace ProjectManager.Application.Services;

/// <summary>
/// 업무일지 줄을 쓰고 읽는 문구 사전. 쓸 때는 현재 문구(<see cref="Labels"/>), 읽을 때는
/// <b>현재 문구 + 기본 한국어 + English 프리셋</b>을 모두 알아본다 — 문구를 바꾼 뒤에도 예전 줄의
/// 같은 날 [시작]→[완료] 바꿔 쓰기·주간 접기가 깨지지 않게. (순수 — I/O 없음)
/// </summary>
public sealed class WorkLogVocabulary
{
    public static readonly WorkLogVocabulary Default = new(WorkLogLabels.Korean);

    public WorkLogLabels Labels { get; }
    private readonly string[] _markers;                       // "[완료]" 등, 긴 것부터
    private readonly (WorkLogKind Kind, string Text)[] _kinds; // "(작업)" 등, 현재 문구 우선 → 긴 것부터
    private readonly string[] _directionMarkers;

    public WorkLogVocabulary(WorkLogLabels current)
    {
        Labels = current;
        WorkLogLabels[] sets = [current, WorkLogLabels.Korean, WorkLogLabels.English];
        _markers = sets
            .SelectMany(s => new[] { s.Started, s.InProgress, s.Waiting, s.Completed })
            .Select(t => $"[{t}]").Distinct().OrderByDescending(t => t.Length).ToArray();
        _kinds = sets
            .SelectMany((s, i) => Enum.GetValues<WorkLogKind>().Select(k => (k, $"({s.Kind(k)})", i)))
            .GroupBy(x => x.Item2).Select(g => g.OrderBy(x => x.i).First()) // 같은 문구가 겹치면 현재 문구의 종류
            .OrderByDescending(x => x.Item2.Length).ThenBy(x => x.i)
            .Select(x => (x.k, x.Item2)).ToArray();
        _directionMarkers = sets.Select(s => $"[{s.DirectionChange}]").Distinct().ToArray();
    }

    public string Marker(WorkLogMerge.DoneMarker m) => "[" + (m switch
    {
        WorkLogMerge.DoneMarker.Completed => Labels.Completed,
        WorkLogMerge.DoneMarker.InProgress => Labels.InProgress,
        WorkLogMerge.DoneMarker.Waiting => Labels.Waiting,
        _ => Labels.Started,
    }) + "]";

    public string KindText(WorkLogKind kind) => $"({Labels.Kind(kind)})";

    /// <summary>"- " 뒤 내용이 상태 표시로 시작하면(어느 문구든) true.</summary>
    public bool IsLeaf(string content) => _markers.Any(content.StartsWith);

    /// <summary>선두 상태 표시를 떼고 나머지(앞 공백 제거). 없으면 그대로.</summary>
    public string StripMarker(string content)
    {
        foreach (var m in _markers)
            if (content.StartsWith(m)) return content[m.Length..].TrimStart(' ');
        return content;
    }

    /// <summary>"(종류) 나머지" 를 읽는다 — 어느 문구의 종류든.</summary>
    public bool TryParseKind(string text, out WorkLogKind kind, out string rest)
    {
        foreach (var (k, t) in _kinds)
        {
            if (text.StartsWith(t + " ") || text == t)
            {
                kind = k;
                rest = text.Length > t.Length ? text[(t.Length + 1)..] : string.Empty;
                return true;
            }
        }
        kind = default;
        rest = text;
        return false;
    }

    /// <summary>"[방향 전환] 요약" 의 가능한 모든 표기(현재·한국어·English).</summary>
    public IEnumerable<string> DirectionLines(string summary) => _directionMarkers.Select(m => $"- {m} {summary}");

    public string DirectionLine(string summary) => $"- [{Labels.DirectionChange}] {summary}";

    public string NewIssueLine(string title) => $"- [{Labels.NewIssue}] {title}";
}
