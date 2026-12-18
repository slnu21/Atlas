namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>
/// 사용자 PATH 값(세미콜론 구분 문자열) 다루기 — 순수 로직. 레지스트리 읽기·쓰기는 <see cref="UserPathRegistry"/>.
/// 비교는 대소문자·끝 역슬래시·%환경변수% 를 무시한다. 원래 항목의 표기(%USERPROFILE% 등)는 그대로 둔다.
/// </summary>
public static class UserPathList
{
    public static bool Contains(string? pathValue, string dir)
    {
        var target = Normalize(dir);
        return Split(pathValue).Any(e => Normalize(e) == target);
    }

    /// <summary>
    /// dir 을 끝에 붙인 새 값. 이미 있으면 원래 값 그대로. 다른 항목은 글자 하나 건드리지 않는다 —
    /// 끝이 ';' 이면 붙인 뒤에도 ';' 로 끝나게 해서, Remove 하면 원래 값으로 정확히 돌아온다.
    /// </summary>
    public static string Add(string? pathValue, string dir)
    {
        var value = pathValue ?? string.Empty;
        if (Contains(value, dir)) return value;
        var entry = dir.TrimEnd('\\');
        if (value.Length == 0) return entry;
        return value.EndsWith(';') ? value + entry + ";" : value + ";" + entry;
    }

    /// <summary>dir 과 같은 항목만 뺀 새 값. 나머지(빈 항목·끝의 ';' 포함)는 그대로 둔다.</summary>
    public static string Remove(string? pathValue, string dir)
    {
        var value = pathValue ?? string.Empty;
        if (!Contains(value, dir)) return value;
        var target = Normalize(dir);
        return string.Join(';', value.Split(';').Where(e => e.Trim().Length == 0 || Normalize(e) != target));
    }

    private static IEnumerable<string> Split(string? pathValue) =>
        (pathValue ?? string.Empty)
            .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    private static string Normalize(string entry)
    {
        var expanded = Environment.ExpandEnvironmentVariables(entry.Trim().Trim('"'));
        return expanded.TrimEnd('\\', '/').ToUpperInvariant();
    }
}
