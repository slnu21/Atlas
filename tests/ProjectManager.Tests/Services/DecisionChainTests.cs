using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>결정 기록 2단계 (#7) — 대체 사슬 · 회의록 승격 · 변경이력에서 복사 · 변경이력 → 업무일지.</summary>
public sealed class DecisionChainTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    private int _pid, _otherPid, _wbs, _meeting;

    public async Task InitializeAsync()
    {
        _pid = await _h.CreateProjectAsync("P");
        _otherPid = await _h.CreateProjectAsync("Q");
        (_wbs, _meeting) = await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var w = new WbsItem { ProjectId = _pid, Name = "결제 화면 구현", Kind = WbsKind.Task, Status = WbsStatus.InProgress, Assignee = "", Notes = "" };
            var m = new Meeting
            {
                ProjectId = _pid, Date = new DateTime(2026, 12, 3), Topic = "결제 범위 확정",
                Attendees = """[{"org":"고객사","members":["최이사"]},{"org":"우리","members":["김팀장","박개발","최이사"]}]""",
                Decisions = """["1차 출시는 A사 PG + 간편결제 2종만","해외 카드 결제는 2차로 미룬다"]""",
            };
            db.AddRange(w, m);
            await db.SaveChangesAsync();
            return (w.Id, m.Id);
        });
    }

    public async Task DisposeAsync() => await _h.DisposeAsync();

    private CreateDecisionDto New(string title, DecisionStatus status = DecisionStatus.Accepted, int[]? wbs = null, int? fromChangeLog = null) =>
        new(_pid, title, DecisionType.Technical, status, status == DecisionStatus.Accepted ? new DateTime(2026, 11, 2) : null,
            "결정 내용", Background: $"{title} 배경", WbsItemIds: wbs, FromChangeLogId: fromChangeLog);

    private Task<DecisionDto> CreateAsync(string title, DecisionStatus status = DecisionStatus.Accepted) =>
        _h.Svc<DecisionService, DecisionDto>(s => s.CreateAsync(New(title, status)));

    private Task<DecisionDto?> GetAsync(int id) => _h.Svc<DecisionService, DecisionDto?>(s => s.GetByIdAsync(id));

    // ── 순수 규칙 ──

    [Fact]
    public void ValidateSupersede_only_accepted_and_not_already_replaced()
    {
        Assert.Null(DecisionService.ValidateSupersede(DecisionStatus.Accepted, null));
        Assert.Contains("확정", DecisionService.ValidateSupersede(DecisionStatus.Proposed, null));
        Assert.Contains("확정", DecisionService.ValidateSupersede(DecisionStatus.Superseded, null));
        Assert.Contains("#9", DecisionService.ValidateSupersede(DecisionStatus.Accepted, 9));
    }

    [Fact]
    public void ChainIds_walks_back_then_forward_and_stops_on_cycles()
    {
        var prev = new Dictionary<int, int?> { [3] = null, [9] = 3, [14] = 9, [20] = null };
        var next = new Dictionary<int, int> { [3] = 9, [9] = 14 };
        Assert.Equal([3, 9, 14], DecisionService.ChainIds(9, prev, next));
        Assert.Equal([3, 9, 14], DecisionService.ChainIds(3, prev, next));
        Assert.Equal([20], DecisionService.ChainIds(20, prev, next));
        // 순환 데이터가 있어도 끝난다
        var cyc = new Dictionary<int, int?> { [1] = 2, [2] = 1 };
        Assert.Equal([2, 1], DecisionService.ChainIds(1, cyc, new Dictionary<int, int> { [2] = 1, [1] = 2 }));
    }

    [Fact]
    public void Meeting_text_helpers()
    {
        Assert.Equal(["a", "b"], DecisionService.ParseMeetingDecisions("""["a","b"]"""));
        Assert.Equal(["첫 줄", "둘째"], DecisionService.ParseMeetingDecisions("첫 줄\n\n둘째"));
        Assert.Empty(DecisionService.ParseMeetingDecisions(""));
        Assert.Equal("최이사, 김팀장", DecisionService.AttendeeNames("""[{"org":"A","members":["최이사"," 김팀장 ","최이사"]}]"""));
        Assert.Equal("홍길동 외 2명", DecisionService.AttendeeNames(" 홍길동 외 2명 "));
        Assert.Equal("짧은 결정", DecisionService.TitleFromText("- 짧은 결정\n자세한 설명"));
        var longTitle = DecisionService.TitleFromText(new string('가', 130));
        Assert.Equal(121, longTitle.Length);
        Assert.EndsWith("…", longTitle);
    }

    [Fact]
    public void ChangeLogId_round_trips_through_custom_fields()
    {
        var json = DecisionService.WithChangeLogId("", 43);
        Assert.Equal(43, DecisionService.ChangeLogIdOf(json));
        Assert.Equal("", DecisionService.WithChangeLogId(json, null));
        Assert.Equal(7, DecisionService.ChangeLogIdOf(DecisionService.WithChangeLogId("""{"other":1}""", 7)));
        Assert.Null(DecisionService.ChangeLogIdOf("not json"));
    }

    // ── 대체 사슬 ──

    [Fact]
    public async Task Supersede_accepted_marks_previous_superseded_and_chain_reads_in_order()
    {
        var a = await CreateAsync("자체 모듈");
        var b = await _h.Svc<DecisionService, DecisionDto?>(s => s.SupersedeAsync(a.Id, New("외부 PG")));
        var c = await _h.Svc<DecisionService, DecisionDto?>(s => s.SupersedeAsync(b!.Id, New("PG + 간편결제 2종")));

        Assert.Equal(DecisionStatus.Superseded, (await GetAsync(a.Id))!.Status);
        Assert.Equal(DecisionStatus.Superseded, (await GetAsync(b!.Id))!.Status);
        Assert.Equal(b.Id, (await GetAsync(a.Id))!.SupersededById);
        Assert.Equal(a.Id, b.SupersedesId);

        foreach (var from in new[] { a.Id, b.Id, c!.Id })
        {
            var chain = await _h.Svc<DecisionService, IReadOnlyList<DecisionDto>?>(s => s.GetChainAsync(from));
            Assert.Equal([a.Id, b.Id, c.Id], chain!.Select(x => x.Id));
        }
    }

    [Fact]
    public async Task Proposed_replacement_keeps_previous_until_accepted()
    {
        var a = await CreateAsync("원안");
        var b = await _h.Svc<DecisionService, DecisionDto?>(s => s.SupersedeAsync(a.Id, New("수정안", DecisionStatus.Proposed)));
        Assert.Equal(DecisionStatus.Accepted, (await GetAsync(a.Id))!.Status);

        await _h.Svc<DecisionService, DecisionDto?>(s => s.UpdateAsync(b!.Id, new UpdateDecisionDto(
            b.Title, b.Type, DecisionStatus.Accepted, new DateTime(2026, 12, 1), b.Content, b.Background, b.Alternatives,
            b.EvidenceLinks, null, b.SourceText, null, null, null, b.Impact, null, null, b.UpdatedAt)));
        Assert.Equal(DecisionStatus.Superseded, (await GetAsync(a.Id))!.Status);
    }

    [Fact]
    public async Task Supersede_is_rejected_for_proposed_or_already_replaced_decisions()
    {
        var proposed = await CreateAsync("제안", DecisionStatus.Proposed);
        await Assert.ThrowsAsync<DecisionValidationException>(() =>
            _h.Svc<DecisionService, DecisionDto?>(s => s.SupersedeAsync(proposed.Id, New("x"))));

        var a = await CreateAsync("원안");
        var pending = await _h.Svc<DecisionService, DecisionDto?>(s => s.SupersedeAsync(a.Id, New("수정안1", DecisionStatus.Proposed)));
        var ex = await Assert.ThrowsAsync<DecisionValidationException>(() =>
            _h.Svc<DecisionService, DecisionDto?>(s => s.SupersedeAsync(a.Id, New("수정안2"))));
        Assert.Contains($"#{pending!.Id}", ex.Message);

        // 철회된 시도는 자리를 막지 않는다
        await _h.Svc<DecisionService, DecisionDto?>(s => s.WithdrawAsync(pending.Id, "취소"));
        var ok = await _h.Svc<DecisionService, DecisionDto?>(s => s.SupersedeAsync(a.Id, New("수정안3")));
        Assert.Equal(ok!.Id, (await GetAsync(a.Id))!.SupersededById);
    }

    [Fact]
    public async Task Deleting_accepted_replacement_restores_previous()
    {
        var a = await CreateAsync("원안");
        var b = await _h.Svc<DecisionService, DecisionDto?>(s => s.SupersedeAsync(a.Id, New("수정안")));
        await _h.Svc<DecisionService, bool>(s => s.DeleteAsync(b!.Id));
        var back = await GetAsync(a.Id);
        Assert.Equal(DecisionStatus.Accepted, back!.Status);
        Assert.Null(back.SupersededById);
    }

    // ── 회의록 승격 ──

    [Fact]
    public async Task Promote_from_meeting_fills_source_date_and_consulted_and_rejects_twice()
    {
        var d = await _h.Svc<DecisionService, DecisionDto?>(s => s.PromoteFromMeetingAsync(_meeting,
            new PromoteMeetingDecisionDto(1, Type: DecisionType.Scope)));
        Assert.Equal("해외 카드 결제는 2차로 미룬다", d!.Title);
        Assert.Equal(DecisionStatus.Accepted, d.Status);
        Assert.Equal(new DateTime(2026, 12, 3), d.DecidedDate);
        Assert.Equal(_meeting, d.SourceMeetingId);
        Assert.Equal("해외 카드 결제는 2차로 미룬다", d.SourceText);
        Assert.Equal("최이사, 김팀장, 박개발", d.Consulted);
        Assert.Equal(DecisionType.Scope, d.Type);

        await Assert.ThrowsAsync<DecisionValidationException>(() =>
            _h.Svc<DecisionService, DecisionDto?>(s => s.PromoteFromMeetingAsync(_meeting, new PromoteMeetingDecisionDto(1))));
        await Assert.ThrowsAsync<DecisionValidationException>(() =>
            _h.Svc<DecisionService, DecisionDto?>(s => s.PromoteFromMeetingAsync(_meeting, new PromoteMeetingDecisionDto(5))));

        // 위치가 바뀌어도 Text 로 다시 찾는다
        var first = await _h.Svc<DecisionService, DecisionDto?>(s => s.PromoteFromMeetingAsync(_meeting,
            new PromoteMeetingDecisionDto(1, Text: "1차 출시는 A사 PG + 간편결제 2종만")));
        Assert.Equal("1차 출시는 A사 PG + 간편결제 2종만", first!.SourceText);

        var byMeeting = await _h.Svc<DecisionService, IReadOnlyList<DecisionDto>>(s => s.GetByMeetingAsync(_meeting));
        Assert.Equal(2, byMeeting.Count);
        Assert.Null(await _h.Svc<DecisionService, DecisionDto?>(s => s.PromoteFromMeetingAsync(99999, new PromoteMeetingDecisionDto(0))));
    }

    // ── 변경이력에서 복사 ──

    [Fact]
    public async Task Copy_from_changelog_keeps_its_id_and_rejects_other_projects()
    {
        var (mine, theirs) = await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var a = new ChangeLog { ProjectId = _pid, Date = new DateTime(2026, 11, 28), Content = "외부 PG 로 방향 전환" };
            var b = new ChangeLog { ProjectId = _otherPid, Date = new DateTime(2026, 11, 28), Content = "남의 것" };
            db.AddRange(a, b);
            await db.SaveChangesAsync();
            return (a.Id, b.Id);
        });
        var d = await _h.Svc<DecisionService, DecisionDto>(s => s.CreateAsync(New("외부 PG", wbs: [_wbs], fromChangeLog: mine)));
        Assert.Equal(mine, d.FromChangeLogId);
        Assert.Equal(mine, (await GetAsync(d.Id))!.FromChangeLogId);
        await Assert.ThrowsAsync<DecisionValidationException>(() =>
            _h.Svc<DecisionService, DecisionDto>(s => s.CreateAsync(New("x", fromChangeLog: theirs))));
    }

    // ── 변경이력 → 업무일지 ──

    [Fact]
    public void WorkLogLine_strips_commit_prefix_and_adds_source()
    {
        Assert.Equal("- 카드번호 마스킹 추가 (결제 화면 구현)", ChangeLogService.WorkLogLine("feat: 카드번호 마스킹 추가", "결제 화면 구현"));
        Assert.Equal("- 콜백 타임아웃 30초", ChangeLogService.WorkLogLine("fix(pg)!: 콜백 타임아웃 30초\n상세", null));
        Assert.Equal("- 요약 문장", ChangeLogService.WorkLogLine("## 변경 전\n요약: 요약 문장", null));
        Assert.Equal("", ChangeLogService.WorkLogLine("## 변경 전\n## 변경 후", null));
    }

    [Fact]
    public void ReplaceOrAppendLine_replaces_old_line_or_appends_without_duplicates()
    {
        Assert.Equal("a\n- 새 줄\nb", WorkLogService.ReplaceOrAppendLine("a\n- [방향 전환] 옛\nb", "- [방향 전환] 옛", "- 새 줄"));
        Assert.Equal("a\n- 새 줄", WorkLogService.ReplaceOrAppendLine("a\n\n", "- 없음", "- 새 줄"));
        Assert.Equal("- 새 줄\nb", WorkLogService.ReplaceOrAppendLine("- 새 줄\n- [방향 전환] 옛\nb", "- [방향 전환] 옛", "- 새 줄"));
        Assert.Equal("- 새 줄", WorkLogService.ReplaceOrAppendLine("", null, "- 새 줄"));
    }

    [Fact]
    public async Task Move_to_worklog_replaces_direction_line_and_deletes_originals_unless_kept()
    {
        var wed = new DateTime(2026, 12, 2);
        var sat = new DateTime(2026, 12, 5);
        var c1 = await _h.Svc<ChangeLogService, ChangeLogDto>(s => s.CreateAsync(new CreateChangeLogDto(_pid, wed, "feat: 카드번호 마스킹", ImpactLevel.Low, "", null, _wbs)));
        var c2 = await _h.Svc<ChangeLogService, ChangeLogDto>(s => s.CreateAsync(new CreateChangeLogDto(_pid, sat, "API 문서 업데이트", ImpactLevel.Low, "", null, null)));
        var other = await _h.Svc<ChangeLogService, ChangeLogDto>(s => s.CreateAsync(new CreateChangeLogDto(_otherPid, wed, "남의 것", ImpactLevel.Low, "", null, null)));

        var res = await _h.Svc<ChangeLogService, ChangeLogToWorkLogResultDto>(s =>
            s.MoveToWorkLogAsync(_pid, new ChangeLogToWorkLogDto([c1.Id, c2.Id, other.Id])));
        Assert.Equal([c1.Id, c2.Id], res.Moved);
        Assert.Equal([other.Id], res.Skipped);
        Assert.Equal([wed, new DateTime(2026, 12, 4)], res.Dates); // 토요일 → 금요일 일지

        var (logs, left) = await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var l = await db.WorkLogs.AsNoTracking().Where(x => x.ProjectId == _pid).OrderBy(x => x.Date).ToListAsync();
            var c = await db.ChangeLogs.AsNoTracking().Where(x => x.ProjectId == _pid).CountAsync();
            return (l, c);
        });
        Assert.Equal(0, left);
        var wedDone = logs.Single(x => x.Date == wed).Done;
        Assert.Contains("- 카드번호 마스킹 (결제 화면 구현)", wedDone);
        Assert.DoesNotContain("[방향 전환]", wedDone);
        Assert.Contains("- API 문서 업데이트", logs.Single(x => x.Date == new DateTime(2026, 12, 4)).Done);

        var c3 = await _h.Svc<ChangeLogService, ChangeLogDto>(s => s.CreateAsync(new CreateChangeLogDto(_pid, wed, "디자인 v3 반영", ImpactLevel.Low, "", null, null)));
        var kept = await _h.Svc<ChangeLogService, ChangeLogToWorkLogResultDto>(s =>
            s.MoveToWorkLogAsync(_pid, new ChangeLogToWorkLogDto([c3.Id], DeleteOriginals: false)));
        Assert.False(kept.DeletedOriginals);
        Assert.NotNull(await _h.Svc<ChangeLogService, ChangeLogDto?>(s => s.GetByIdAsync(c3.Id)));
    }
}
