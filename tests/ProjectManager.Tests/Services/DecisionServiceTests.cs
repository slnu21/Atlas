using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>결정 기록 1단계 (#7) — 입력 규칙 · 연결 · 철회 · 삭제 연쇄 · wbs context.</summary>
public sealed class DecisionServiceTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    private int _pid, _otherPid, _wbsA, _wbsB, _otherWbs, _issue;

    public async Task InitializeAsync()
    {
        _pid = await _h.CreateProjectAsync("P");
        _otherPid = await _h.CreateProjectAsync("Q");
        (_wbsA, _wbsB, _otherWbs, _issue) = await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            WbsItem W(int p, string n) => new() { ProjectId = p, Name = n, Kind = WbsKind.Task, Status = WbsStatus.InProgress, Assignee = "", Notes = "" };
            var a = W(_pid, "인증 연동"); var b = W(_pid, "오픈 준비"); var o = W(_otherPid, "남의 작업");
            var i = new Issue { ProjectId = _pid, Title = "응답 지연" };
            db.AddRange(a, b, o, i);
            await db.SaveChangesAsync();
            return (a.Id, b.Id, o.Id, i.Id);
        });
    }

    public async Task DisposeAsync() => await _h.DisposeAsync();

    private Task<DecisionDto> CreateAsync(string title, DecisionStatus status = DecisionStatus.Accepted, DateTime? date = null,
        int[]? wbs = null, int[]? issues = null, DecisionType type = DecisionType.Technical, ImpactLevel impact = ImpactLevel.Medium) =>
        _h.Svc<DecisionService, DecisionDto>(s => s.CreateAsync(new CreateDecisionDto(
            _pid, title, type, status, status == DecisionStatus.Proposed ? date : date ?? new DateTime(2026, 11, 12),
            "결정 내용", Impact: impact, WbsItemIds: wbs, IssueIds: issues)));

    [Theory]
    [InlineData("", "c", DecisionStatus.Proposed, false, null, "제목")]
    [InlineData("t", " ", DecisionStatus.Proposed, false, null, "결정 내용")]
    [InlineData("t", "c", DecisionStatus.Accepted, false, null, "결정일")]
    [InlineData("t", "c", DecisionStatus.Superseded, true, null, "대체")]
    [InlineData("t", "c", DecisionStatus.Withdrawn, true, DecisionStatus.Accepted, "철회")]
    public void Validate_rejects(string title, string content, DecisionStatus status, bool hasDate, DecisionStatus? prev, string expect)
    {
        var err = DecisionService.Validate(title, content, status, hasDate ? DateTime.Today : null, prev);
        Assert.NotNull(err);
        Assert.Contains(expect, err);
    }

    [Fact]
    public void Validate_accepts_proposed_without_date_and_keeps_existing_terminal_status()
    {
        Assert.Null(DecisionService.Validate("t", "c", DecisionStatus.Proposed, null, null));
        Assert.Null(DecisionService.Validate("t", "c", DecisionStatus.Superseded, DateTime.Today, DecisionStatus.Superseded));
        Assert.Null(DecisionService.Validate("t", "c", DecisionStatus.Withdrawn, null, DecisionStatus.Withdrawn));
    }

    [Fact]
    public void Review_due_only_for_live_decisions_on_or_after_the_date()
    {
        var today = new DateTime(2026, 12, 5);
        Assert.True(DecisionService.IsReviewDue(DecisionStatus.Accepted, today, today));
        Assert.True(DecisionService.IsReviewDue(DecisionStatus.Proposed, today.AddDays(-3), today));
        Assert.False(DecisionService.IsReviewDue(DecisionStatus.Accepted, today.AddDays(1), today));
        Assert.False(DecisionService.IsReviewDue(DecisionStatus.Withdrawn, today.AddDays(-1), today));
        Assert.False(DecisionService.IsReviewDue(DecisionStatus.Accepted, null, today));
    }

    [Fact]
    public async Task Enum_values_round_trip_including_clr_defaults()
    {
        // Schedule·Low 는 enum 의 0 — DB 기본값이 있었다면 다른 값으로 바뀌어 저장됐을 것.
        var d = await CreateAsync("일정", type: DecisionType.Schedule, impact: ImpactLevel.Low);
        var got = await _h.Svc<DecisionService, DecisionDto?>(s => s.GetByIdAsync(d.Id));
        Assert.Equal(DecisionType.Schedule, got!.Type);
        Assert.Equal(ImpactLevel.Low, got.Impact);
    }

    [Fact]
    public async Task Links_many_wbs_and_issues_and_shows_from_both_sides()
    {
        var d = await CreateAsync("SSO", wbs: [_wbsA, _wbsB, _wbsA], issues: [_issue]);
        Assert.Equal(2, d.WbsItems.Count);
        Assert.Equal("인증 연동", d.WbsItems.Single(w => w.Id == _wbsA).Title);
        Assert.Single(d.Issues);

        var byWbs = await _h.Svc<DecisionService, IReadOnlyList<DecisionDto>>(s => s.GetByWbsItemAsync(_wbsB));
        var byIssue = await _h.Svc<DecisionService, IReadOnlyList<DecisionDto>>(s => s.GetByIssueAsync(_issue));
        Assert.Equal(d.Id, Assert.Single(byWbs).Id);
        Assert.Equal(d.Id, Assert.Single(byIssue).Id);
    }

    [Fact]
    public async Task Rejects_links_to_another_project()
    {
        var ex = await Assert.ThrowsAsync<DecisionValidationException>(() => CreateAsync("x", wbs: [_otherWbs]));
        Assert.Contains(_otherWbs.ToString(), ex.Message);
        var d = await CreateAsync("y");
        await Assert.ThrowsAsync<DecisionValidationException>(() =>
            _h.Svc<DecisionService, DecisionDto?>(s => s.LinkAsync(d.Id, DecisionLinkKind.Wbs, _otherWbs)));
    }

    [Fact]
    public async Task Update_with_null_link_lists_keeps_links_and_empty_list_clears()
    {
        var d = await CreateAsync("SSO", wbs: [_wbsA]);
        UpdateDecisionDto Upd(DecisionDto e, int[]? wbs) => new(e.Title + "!", e.Type, e.Status, e.DecidedDate, e.Content,
            e.Background, e.Alternatives, e.EvidenceLinks, e.SourceMeetingId, e.SourceText, e.DeciderResourceId, e.DeciderName,
            e.Consulted, e.Impact, e.ReviewCondition, e.ReviewDate, e.UpdatedAt, WbsItemIds: wbs);
        var kept = await _h.Svc<DecisionService, DecisionDto?>(s => s.UpdateAsync(d.Id, Upd(d, null)));
        Assert.Equal("SSO!", kept!.Title);
        Assert.Single(kept.WbsItems);
        var cleared = await _h.Svc<DecisionService, DecisionDto?>(s => s.UpdateAsync(d.Id, Upd(kept, [])));
        Assert.Empty(cleared!.WbsItems);
    }

    [Fact]
    public async Task Withdraw_records_reason_and_only_live_decisions_can_be_withdrawn()
    {
        var d = await CreateAsync("외주 추가");
        var w = await _h.Svc<DecisionService, DecisionDto?>(s => s.WithdrawAsync(d.Id, " 내부 재배치 "));
        Assert.Equal(DecisionStatus.Withdrawn, w!.Status);
        Assert.Equal("내부 재배치", w.WithdrawnReason);
        await Assert.ThrowsAsync<DecisionValidationException>(() =>
            _h.Svc<DecisionService, DecisionDto?>(s => s.WithdrawAsync(d.Id, null)));
    }

    [Fact]
    public async Task Default_list_filter_and_order_put_proposals_first_then_latest()
    {
        await CreateAsync("old", date: new DateTime(2026, 10, 1));
        await CreateAsync("new", date: new DateTime(2026, 12, 1));
        await CreateAsync("prop", DecisionStatus.Proposed);
        var gone = await CreateAsync("gone");
        await _h.Svc<DecisionService, DecisionDto?>(s => s.WithdrawAsync(gone.Id, null));

        var live = await _h.Svc<DecisionService, IReadOnlyList<DecisionDto>>(s =>
            s.GetByProjectAsync(_pid, new DecisionListFilter(Statuses: DecisionService.LiveStatuses)));
        Assert.Equal(["prop", "new", "old"], live.Select(x => x.Title));
        var all = await _h.Svc<DecisionService, IReadOnlyList<DecisionDto>>(s => s.GetByProjectAsync(_pid));
        Assert.Equal(4, all.Count);
    }

    [Fact]
    public async Task Deleting_a_wbs_item_removes_only_the_link()
    {
        var d = await CreateAsync("SSO", wbs: [_wbsA, _wbsB]);
        await _h.Svc<WbsService, bool>(s => s.DeleteAsync(_wbsB));
        var got = await _h.Svc<DecisionService, DecisionDto?>(s => s.GetByIdAsync(d.Id));
        Assert.Equal(_wbsA, Assert.Single(got!.WbsItems).Id);
    }

    [Fact]
    public async Task Wbs_context_includes_only_live_linked_decisions()
    {
        await CreateAsync("유효", wbs: [_wbsA]);
        var gone = await CreateAsync("철회됨", wbs: [_wbsA]);
        await _h.Svc<DecisionService, DecisionDto?>(s => s.WithdrawAsync(gone.Id, null));
        var ctx = await _h.Svc<WbsContextService, WbsContextDto?>(s => s.GetContextAsync(_wbsA));
        Assert.Equal("유효", Assert.Single(ctx!.Decisions).Title);
    }

    [Fact]
    public async Task Decider_resource_name_is_kept_as_text()
    {
        var rid = await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var r = new Resource { Name = "김민지" };
            db.Resources.Add(r);
            await db.SaveChangesAsync();
            return r.Id;
        });
        var d = await _h.Svc<DecisionService, DecisionDto>(s => s.CreateAsync(new CreateDecisionDto(
            _pid, "t", DecisionType.Other, DecisionStatus.Proposed, null, "c", DeciderResourceId: rid)));
        Assert.Equal("김민지", d.DeciderName);
        var activity = await _h.With(sp => sp.GetRequiredService<AppDbContext>().ActivityLogs.CountAsync(a => a.EntityType == "Decision"));
        Assert.True(activity >= 1);
    }
}
