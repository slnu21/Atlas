using System.Text.Json;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;

namespace ProjectManager.Application.Templates;

// 임베디드 JSON(Templates/builtin/*.json)으로 제공되는 빌트인 WBS 템플릿. 싱글톤 — 앱 수명 1회 로드.
// 빌트인은 DB 에 없고 읽기 전용 — key(파일명) 로 식별. PUT/DELETE 불가.
// 파일 하나에 한국어(name…)와 영어(nameEn…)가 함께 있다 — Localized(lang) 가 언어에 맞는 쪽을 준다
// (영어가 비어 있는 칸은 한국어로 대체).
public sealed class BuiltInTemplateProvider
{
    // 빌트인 파일 형태: { name, nameEn, description, descriptionEn, category, categoryEn, nodes: [...] }.
    private sealed record BuiltInFile(
        string Name, string? NameEn, string Description, string? DescriptionEn,
        string Category, string? CategoryEn, List<BuiltInNode>? Nodes);

    // 파일의 노드 — WbsTemplateNodeDto 와 같은 칸 + 영어 이름·담당자.
    private sealed record BuiltInNode
    {
        public string Name { get; init; } = string.Empty;
        public string? NameEn { get; init; }
        public string Assignee { get; init; } = string.Empty;
        public string? AssigneeEn { get; init; }
        public int? OffsetStartDays { get; init; }
        public int? DurationDays { get; init; }
        public bool IsMilestone { get; init; }
        public int Importance { get; init; } = 2;
        public string Notes { get; init; } = string.Empty;
        public WbsKind? Kind { get; init; }
        public List<BuiltInNode> Children { get; init; } = new();
    }

    public sealed record BuiltInTemplate(
        string Key, string Name, string Description, string Category, IReadOnlyList<WbsTemplateNodeDto> Nodes)
    {
        internal BuiltInTemplate? English { get; init; }

        /// <summary>lang 이 en… 이면 영어판(없는 칸은 한국어), 아니면 한국어.</summary>
        public BuiltInTemplate Localized(string? lang) => IsEnglish(lang) && English is not null ? English : this;
    }

    public static bool IsEnglish(string? lang) => lang?.StartsWith("en", StringComparison.OrdinalIgnoreCase) == true;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    private readonly IReadOnlyList<BuiltInTemplate> _templates;
    private readonly IReadOnlyDictionary<string, BuiltInTemplate> _byKey;

    public BuiltInTemplateProvider()
    {
        var asm = typeof(BuiltInTemplateProvider).Assembly;
        const string prefix = "ProjectManager.Application.Templates.builtin.";
        const string suffix = ".json";

        var list = new List<BuiltInTemplate>();
        foreach (var resName in asm.GetManifestResourceNames())
        {
            if (!resName.StartsWith(prefix, StringComparison.Ordinal) ||
                !resName.EndsWith(suffix, StringComparison.Ordinal))
                continue;

            using var stream = asm.GetManifestResourceStream(resName);
            if (stream is null) continue;
            var file = JsonSerializer.Deserialize<BuiltInFile>(stream, JsonOpts);
            if (file is null) continue;

            // key = prefix·suffix 제거한 파일명 (예: "sw-waterfall").
            var key = resName.Substring(prefix.Length, resName.Length - prefix.Length - suffix.Length);
            var nodes = file.Nodes ?? new();
            var english = new BuiltInTemplate(
                key, Or(file.NameEn, file.Name), Or(file.DescriptionEn, file.Description), Or(file.CategoryEn, file.Category),
                nodes.Select(n => ToDto(n, english: true)).ToList());
            list.Add(new BuiltInTemplate(
                key, file.Name, file.Description, file.Category, nodes.Select(n => ToDto(n, english: false)).ToList())
            { English = english });
        }

        _templates = list.OrderBy(t => t.Name, StringComparer.CurrentCulture).ToList();
        _byKey = _templates.ToDictionary(t => t.Key, StringComparer.Ordinal);
    }

    /// <summary>한국어판(목록 순서는 한국어 이름순). 언어별로는 각 항목의 Localized(lang).</summary>
    public IReadOnlyList<BuiltInTemplate> All() => _templates;

    public BuiltInTemplate? ByKey(string key) =>
        _byKey.TryGetValue(key, out var t) ? t : null;

    private static string Or(string? preferred, string fallback) =>
        string.IsNullOrWhiteSpace(preferred) ? fallback : preferred;

    private static WbsTemplateNodeDto ToDto(BuiltInNode n, bool english) => new()
    {
        Name = english ? Or(n.NameEn, n.Name) : n.Name,
        Assignee = english ? Or(n.AssigneeEn, n.Assignee) : n.Assignee,
        OffsetStartDays = n.OffsetStartDays,
        DurationDays = n.DurationDays,
        IsMilestone = n.IsMilestone,
        Importance = n.Importance,
        Notes = n.Notes,
        Kind = n.Kind,
        Children = n.Children.Select(c => ToDto(c, english)).ToList(),
    };
}
