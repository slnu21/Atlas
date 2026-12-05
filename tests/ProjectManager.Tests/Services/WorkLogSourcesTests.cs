using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>서브태스크·TODO 완료의 업무일지 연동과 활동 기록 (#6-1, 옛 worklog 하네스).</summary>
public sealed class WorkLogSourcesTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    private readonly DateTime _today = WorkLogService.ToWeekdayDate(DateTime.Today);
    private int _pid, _taskId;

    public async Task InitializeAsync()
    {
        // 프로젝트 · 그룹 '설계' · 하위 작업 '화면 설계'(담당 홍길동) + 일지에 [시작] 줄
        _pid = await _h.CreateProjectAsync("P");
        _taskId = await _h.With(async sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var g = new WbsItem { ProjectId = _pid, Name = "설계", Kind = WbsKind.Group, Status = WbsStatus.InProgress, Assignee = "", Notes = "" };
            db.WbsItems.Add(g);
            await db.SaveChangesAsync();
            var t = new WbsItem { ProjectId = _pid, ParentId = g.Id, Name = "화면 설계", Kind = WbsKind.Task, Status = WbsStatus.InProgress, Assignee = "홍길동", Notes = "" };
            db.WbsItems.Add(t);
            await db.SaveChangesAsync();
            await sp.GetRequiredService<WorkLogService>().UpsertDoneHierarchicalAsync(_pid, DateTime.Today, ["설계"],
                WorkLogMerge.TaskKind, "화면 설계", "홍길동", WorkLogMerge.DoneMarker.Started);
            return t.Id;
        });
    }

    public async Task DisposeAsync() => await _h.DisposeAsync();

    private Task<string> DoneTextAsync() => _h.With(async sp =>
        (await sp.GetRequiredService<AppDbContext>().WorkLogs.FirstOrDefaultAsync(w => w.ProjectId == _pid && w.Date == _today))?.Done ?? "");

    private Task<WbsSubtaskDto?> SetSubtaskDoneAsync(int id, bool done) =>
        _h.Svc<WbsSubtaskService, WbsSubtaskDto?>(s => s.UpdateAsync(id, new UpdateWbsSubtaskDto(IsDone: done)));

    [Fact]
    public async Task Subtask_completion_is_logged_indented_under_its_task_once()
    {
        var subId = (await _h.Svc<WbsSubtaskService, WbsSubtaskDto>(s => s.AddAsync(_taskId, new CreateWbsSubtaskDto("와이어프레임")))).Id;
        var done = await SetSubtaskDoneAsync(subId, true);
        Assert.NotNull(done?.CompletedAt);

        var lines = (await DoneTextAsync()).Split('\n');
        Assert.Contains(lines, l => l.StartsWith("    - [완료] (세부) 와이어프레임 - 홍길동"));
        Assert.DoesNotContain(lines, l => l.TrimEnd() == "  - 화면 설계");          // 컨텍스트 줄 중복 없음
        var iTask = Array.FindIndex(lines, l => l.Contains("(작업) 화면 설계"));
        Assert.True(iTask >= 0);
        Assert.Contains("(세부) 와이어프레임", lines[iTask + 1]);

        // 되돌리면 완료 시각 비움, 다시 완료해도 줄은 하나
        await SetSubtaskDoneAsync(subId, false);
        var undone = await _h.Svc<WbsSubtaskService, IEnumerable<WbsSubtaskDto>>(s => s.ListAsync(_taskId));
        Assert.Null(undone.Single().CompletedAt);
        await SetSubtaskDoneAsync(subId, true);
        Assert.Single((await DoneTextAsync()).Split('\n'), l => l.Contains("(세부) 와이어프레임"));

        // 작업 자체가 [완료]로 바뀌어도 세부 줄은 바로 아래
        await _h.Svc<WorkLogService, int>(async s =>
        {
            await s.UpsertDoneHierarchicalAsync(_pid, DateTime.Today, ["설계"], WorkLogMerge.TaskKind, "화면 설계", "홍길동", WorkLogMerge.DoneMarker.Completed);
            return 0;
        });
        var t3 = (await DoneTextAsync()).Split('\n');
        var i3 = Array.FindIndex(t3, l => l.Contains("[완료] (작업) 화면 설계"));
        Assert.True(i3 >= 0 && t3.Length > i3 + 1);
        Assert.Contains("(세부) 와이어프레임", t3[i3 + 1]);

        // 서브태스크 활동이 ProjectId 와 함께 남는다
        var acts = await _h.With(sp => sp.GetRequiredService<AppDbContext>().ActivityLogs.Where(a => a.EntityType == "WbsSubtask").ToListAsync());
        Assert.True(acts.Count >= 2);
        Assert.All(acts, a => Assert.Equal(_pid, a.ProjectId));
    }

    [Fact]
    public async Task Project_todo_completion_is_logged_to_that_project_only()
    {
        var a = await _h.Svc<TodoService, TodoItemDto>(s => s.CreateAsync(new CreateTodoItemDto("보고서 제출", ProjectId: _pid)));
        var b = await _h.Svc<TodoService, TodoItemDto>(s => s.CreateAsync(new CreateTodoItemDto("개인 메모 정리")));
        Assert.Equal("P", a.ProjectName);
        await _h.Svc<TodoService, bool>(s => s.CompleteAsync(a.Id));
        await _h.Svc<TodoService, bool>(s => s.CompleteAsync(b.Id));

        var text = await DoneTextAsync();
        Assert.Contains(text.Split('\n'), l => l.StartsWith("- [완료] (TODO) 보고서 제출"));
        Assert.DoesNotContain("개인 메모 정리", text);
        Assert.Equal(1, await _h.With(sp => sp.GetRequiredService<AppDbContext>().WorkLogs.CountAsync()));
        Assert.True(await _h.With(sp => sp.GetRequiredService<AppDbContext>().ActivityLogs.CountAsync(x => x.EntityType == "TodoItem")) > 0);

        // 프로젝트를 지우면 TODO 는 남고 귀속만 풀린다
        await _h.Svc<ProjectService, bool>(s => s.DeleteAsync(_pid));
        var orphan = await _h.Svc<TodoService, TodoItemDto?>(s => s.GetByIdAsync(a.Id));
        Assert.NotNull(orphan);
        Assert.Null(orphan!.ProjectId);
    }

    [Fact]
    public async Task Completing_via_update_is_logged_too()
    {
        var c = await _h.Svc<TodoService, TodoItemDto>(s => s.CreateAsync(new CreateTodoItemDto("회의 준비", ProjectId: _pid)));
        await _h.Svc<TodoService, TodoItemDto?>(s => s.UpdateAsync(c.Id, new UpdateTodoItemDto(c.Title, c.Notes, c.AssigneeResourceId, c.DueDate,
            TodoStatus.Done, null, c.Recurrence, c.RecurrenceInterval, c.SortOrder, c.UpdatedAt, c.ProjectId)));
        Assert.Contains("(TODO) 회의 준비", await DoneTextAsync());
    }

    [Fact]
    public async Task Next_occurrence_of_recurring_todo_keeps_the_project()
    {
        var rec = await _h.Svc<TodoService, TodoItemDto>(s => s.CreateAsync(
            new CreateTodoItemDto("주간 보고", Recurrence: TodoRecurrence.Weekly, DueDate: DateTime.Today, ProjectId: _pid)));
        await _h.Svc<TodoService, bool>(s => s.CompleteAsync(rec.Id));
        var next = (await _h.Svc<TodoService, IEnumerable<TodoItemDto>>(s => s.GetAllAsync()))
            .First(x => x.Title == "주간 보고" && x.Status == TodoStatus.Open);
        Assert.Equal(_pid, next.ProjectId);
    }
}
