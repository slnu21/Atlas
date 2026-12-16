using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Application.Templates;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>내장 템플릿 — 모든 작업에 날짜가 있고(간트가 비지 않게), 영어판이 있다.</summary>
public sealed partial class BuiltInTemplatesTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    private static readonly BuiltInTemplateProvider Provider = new();

    [GeneratedRegex(@"[가-힣ㄱ-ㆎ]")]
    private static partial Regex Hangul();

    private static IEnumerable<WbsTemplateNodeDto> Flatten(IEnumerable<WbsTemplateNodeDto> ns) =>
        ns.SelectMany(n => new[] { n }.Concat(Flatten(n.Children)));

    public static TheoryData<string> Keys()
    {
        var d = new TheoryData<string>();
        foreach (var t in Provider.All()) d.Add(t.Key);
        return d;
    }

    [Fact]
    public void 내장_템플릿_10개()
    {
        Assert.Equal(10, Provider.All().Count);
    }

    [Theory]
    [MemberData(nameof(Keys))]
    public void 하위_작업은_모두_날짜가_있고_단계는_자손에서_끌어온다(string key)
    {
        var t = Provider.ByKey(key)!;
        foreach (var n in Flatten(t.Nodes))
        {
            if (n.Children.Count > 0)
            {
                Assert.Null(n.OffsetStartDays); // 단계(그룹)는 날짜 없음 — 자손에서 파생
                continue;
            }
            Assert.True(n.OffsetStartDays is >= 0, $"{key}/{n.Name}: offset 없음");
            if (n.IsMilestone) Assert.Null(n.DurationDays);
            else Assert.True(n.DurationDays is >= 1, $"{key}/{n.Name}: 기간 없음");
        }
    }

    [Theory]
    [MemberData(nameof(Keys))]
    public void 영어판은_같은_구조에_한글이_없다(string key)
    {
        var ko = Provider.ByKey(key)!;
        var en = ko.Localized("en");
        Assert.NotSame(ko, en);
        Assert.DoesNotMatch(Hangul(), en.Name + en.Description + en.Category);
        var koNodes = Flatten(ko.Nodes).ToList();
        var enNodes = Flatten(en.Nodes).ToList();
        Assert.Equal(koNodes.Count, enNodes.Count);
        for (var i = 0; i < koNodes.Count; i++)
        {
            Assert.DoesNotMatch(Hangul(), enNodes[i].Name + enNodes[i].Assignee);
            Assert.Equal(koNodes[i].OffsetStartDays, enNodes[i].OffsetStartDays);
            Assert.Equal(koNodes[i].DurationDays, enNodes[i].DurationDays);
            Assert.Equal(koNodes[i].IsMilestone, enNodes[i].IsMilestone);
            Assert.Equal(koNodes[i].Children.Count, enNodes[i].Children.Count);
        }
        Assert.Same(ko, ko.Localized("ko"));
        Assert.Same(ko, ko.Localized(null));
        Assert.Same(en, ko.Localized("en-US"));
    }

    [Fact]
    public async Task 목록은_요청_언어로()
    {
        var ko = (await _h.Svc<WbsTemplateService, IEnumerable<WbsTemplateSummaryDto>>(s => s.ListAsync())).Where(x => x.IsBuiltIn).ToList();
        var en = (await _h.Svc<WbsTemplateService, IEnumerable<WbsTemplateSummaryDto>>(s => s.ListAsync("en"))).Where(x => x.IsBuiltIn).ToList();
        Assert.All(ko, x => Assert.Matches(Hangul(), x.Name));
        Assert.All(en, x => Assert.DoesNotMatch(Hangul(), x.Name));
        Assert.Equal(ko.Select(x => x.BuiltinKey).OrderBy(k => k), en.Select(x => x.BuiltinKey).OrderBy(k => k));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("en")]
    public async Task 적용하면_기간이_생기고_언어대로_만들어진다(string? lang)
    {
        var anchor = new DateTime(2027, 3, 1);
        var pid = await _h.CreateProjectAsync("p", anchor);
        var r = await _h.Svc<WbsTemplateService, ApplyTemplateResultDto?>(s =>
            s.ApplyAsync(pid, new ApplyTemplateDto(null, "web-mobile-build", anchor, null, false, lang)));
        Assert.Equal(18, r!.CreatedCount);

        var items = await _h.With(async sp => await sp.GetRequiredService<AppDbContext>().WbsItems.Where(w => w.ProjectId == pid).ToListAsync());
        var tasks = items.Where(i => i.Kind == WbsKind.Task).ToList();
        Assert.All(tasks, t => Assert.NotNull(t.StartDate));
        Assert.All(tasks.Where(t => !t.IsMilestone), t => Assert.True(t.EndDate >= t.StartDate));
        Assert.Equal(anchor, tasks.Min(t => t.StartDate));
        Assert.Equal(anchor.AddDays(86), tasks.Max(t => t.EndDate)); // 서비스 오픈 마일스톤

        if (lang is null) Assert.All(items, i => Assert.Matches(Hangul(), i.Name));
        else
        {
            Assert.All(items, i => Assert.DoesNotMatch(Hangul(), i.Name + i.Assignee));
            Assert.Contains(items, i => i.Name == "Service launch" && i.IsMilestone);
        }
    }
}
