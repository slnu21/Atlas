using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;

namespace ProjectManager.Tests.Domain;

/// <summary>업무일지 자동 기록 문구 — 사용자 문구로 쓰고, 바꾸기 전 문구로 적힌 줄도 알아본다.</summary>
public sealed class WorkLogLabelsTests
{
    private static readonly DateTime Day = new(2026, 12, 17);
    private static readonly WorkLogVocabulary En = new(WorkLogLabels.English);
    private static readonly WorkLogLabels Custom = WorkLogLabels.Korean with { Completed = "끝", Task = "일" };

    [Fact]
    public void 기본은_기존과_같은_한국어_문구()
    {
        var done = WorkLogMerge.UpsertDone("", ["개발"], WorkLogKind.Task, "로그인 화면", "서준", Day, WorkLogMerge.DoneMarker.Completed);
        Assert.Equal("- 개발\n  - [완료] (작업) 로그인 화면 - 서준, 2026-12-17", done);
    }

    [Fact]
    public void English_문구로_쓴다()
    {
        var done = WorkLogMerge.UpsertDone("", [], WorkLogKind.Issue, "Slow search", "Mina", Day, WorkLogMerge.DoneMarker.InProgress, En);
        Assert.Equal("- [In progress] (Issue) Slow search - Mina, 2026-12-17", done);
    }

    [Fact]
    public void 문구를_바꾼_뒤에도_같은_날_시작_줄을_완료로_바꿔_쓴다()
    {
        // 한국어로 [시작] 이 적힌 뒤 English 로 바꾸고 완료 → 줄이 하나로 교체돼야 한다(중복 X)
        var before = WorkLogMerge.UpsertDone("", ["개발"], WorkLogKind.Task, "로그인 화면", "서준", Day, WorkLogMerge.DoneMarker.Started);
        var after = WorkLogMerge.UpsertDone(before, ["개발"], WorkLogKind.Task, "로그인 화면", "서준", Day, WorkLogMerge.DoneMarker.Completed, En);
        Assert.Equal("- 개발\n  - [Done] (Task) 로그인 화면 - 서준, 2026-12-17", after);
    }

    [Fact]
    public void 사용자_문구로_쓰고_바꿔_쓰고_다시_써도_한_줄()
    {
        var custom = new WorkLogVocabulary(Custom);
        var a = WorkLogMerge.UpsertDone("", [], WorkLogKind.Task, "설계", null, Day, WorkLogMerge.DoneMarker.Started, custom);
        Assert.Equal("- [시작] (일) 설계, 2026-12-17", a);
        var b = WorkLogMerge.UpsertDone(a, [], WorkLogKind.Task, "설계", null, Day, WorkLogMerge.DoneMarker.Completed, custom);
        Assert.Equal("- [끝] (일) 설계, 2026-12-17", b);
        Assert.Equal(b, WorkLogMerge.UpsertDone(b, [], WorkLogKind.Task, "설계", null, Day, WorkLogMerge.DoneMarker.Completed, custom)); // 멱등
    }

    [Fact]
    public void 알아보는_범위는_현재_문구와_두_프리셋까지()
    {
        // 사용자 문구 '일' 로 적힌 줄은, 그 뒤 English 로 바꾸면 더는 알아보지 못한다(설계상 한계 — 안내 문구에 명시).
        var a = WorkLogMerge.UpsertDone("", [], WorkLogKind.Task, "설계", null, Day, WorkLogMerge.DoneMarker.Started, new WorkLogVocabulary(Custom));
        var b = WorkLogMerge.UpsertDone(a, [], WorkLogKind.Task, "설계", null, Day, WorkLogMerge.DoneMarker.Completed, En);
        Assert.Equal(2, b.Split('\n').Length);
    }

    [Fact]
    public void 다른_종류의_같은_이름은_건드리지_않는다()
    {
        var a = WorkLogMerge.UpsertDone("", [], WorkLogKind.Issue, "로그인", null, Day, WorkLogMerge.DoneMarker.Started);
        var b = WorkLogMerge.UpsertDone(a, [], WorkLogKind.Task, "로그인", null, Day, WorkLogMerge.DoneMarker.Completed, En);
        Assert.Equal(new[] { "- [시작] (이슈) 로그인, 2026-12-17", "- [Done] (Task) 로그인, 2026-12-17" }, b.Split('\n'));
    }

    [Fact]
    public void 부모가_예전_문구의_작업_줄이어도_그_아래로_들어간다()
    {
        // 부모 작업 자신의 리프 줄("[시작] (작업) 개발")이 있으면 컨텍스트 줄을 새로 만들지 않는다 — 문구가 바뀌어도
        var a = WorkLogMerge.UpsertDone("", [], WorkLogKind.Task, "개발", null, Day, WorkLogMerge.DoneMarker.Started);
        var b = WorkLogMerge.UpsertDone(a, ["개발"], WorkLogKind.Subtask, "버튼", null, Day, WorkLogMerge.DoneMarker.Completed, En);
        Assert.Equal(new[] { "- [시작] (작업) 개발, 2026-12-17", "  - [Done] (Subtask) 버튼, 2026-12-17" }, b.Split('\n'));
    }

    [Fact]
    public void 주간_접기는_문구가_달라도_같은_작업을_한_줄로()
    {
        var mon = "- [시작] (작업) 로그인 화면 - 서준, 2026-12-14";
        var tue = "- [Done] (Task) 로그인 화면 - 서준, 2026-12-15";
        Assert.Equal(tue, WorkLogMerge.FoldFinalState([mon, tue], En));
    }

    [Theory]
    [InlineData("", "비어 있는")]
    [InlineData("   ", "비어 있는")]
    [InlineData("[완료]", "[ ] ( )")]
    [InlineData("끝(남)", "[ ] ( )")]
    [InlineData("줄\n바꿈", "[ ] ( )")]
    [InlineData("123456789012345678901", "20자")]
    public void 허용되지_않는_문구(string value, string expected)
    {
        var error = WorkLogLabels.Validate(WorkLogLabels.Korean with { Completed = value });
        Assert.NotNull(error);
        Assert.Contains(expected, error);
    }

    [Fact]
    public void 프리셋은_통과한다()
    {
        Assert.Null(WorkLogLabels.Validate(WorkLogLabels.Korean));
        Assert.Null(WorkLogLabels.Validate(WorkLogLabels.English));
    }

    [Fact]
    public void 방향_전환_줄은_모든_표기를_알아본다()
    {
        var v = new WorkLogVocabulary(Custom with { DirectionChange = "선회" });
        Assert.Equal("- [선회] 범위 축소", v.DirectionLine("범위 축소"));
        Assert.Equal(
            new[] { "- [선회] 범위 축소", "- [방향 전환] 범위 축소", "- [Direction change] 범위 축소" },
            v.DirectionLines("범위 축소"));
        Assert.Equal("- [신규] 검색이 느림", v.NewIssueLine("검색이 느림"));
    }
}
