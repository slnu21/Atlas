using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Core.Interfaces;

namespace ProjectManager.Application.Services;

// WbsItem 의 경량 체크리스트(서브태스크) CRUD. 진행률 카운트(완료/전체)는 WbsService 가 WbsItemDto 에 투영한다.
// 완료 전환 시 부모 작업 줄 아래로 업무일지에 기록한다(GitHub #6-1) — 작업(WbsService)과 같은 범위 게이트를 따른다.
public class WbsSubtaskService(
    IWbsSubtaskRepository repo,
    IWbsRepository wbsRepo,
    WorkLogService workLogService,
    IActorAccessor actorAccessor,
    IWorkLogScopeAccessor workLogScope)
{
    public async Task<IEnumerable<WbsSubtaskDto>> ListAsync(int wbsItemId) =>
        (await repo.GetByWbsItemAsync(wbsItemId)).Select(ToDto);

    public async Task<WbsSubtaskDto> AddAsync(int wbsItemId, CreateWbsSubtaskDto dto)
    {
        var existing = (await repo.GetByWbsItemAsync(wbsItemId)).ToList();
        var nextOrder = existing.Count > 0 ? existing.Max(x => x.SortOrder) + 1 : 0;
        // 부모를 먼저 읽어 두면 같은 컨텍스트에서 내비게이션이 채워져 활동 기록에 ProjectId 가 붙는다.
        await wbsRepo.GetByIdAsync(wbsItemId);
        var created = await repo.CreateAsync(new WbsSubtask
        {
            WbsItemId = wbsItemId,
            Title = (dto.Title ?? string.Empty).Trim(),
            SortOrder = nextOrder,
        });
        return ToDto(created);
    }

    // 부분 갱신 — 토글(IsDone)·이름(Title) 각각 단독. null 필드는 미변경.
    public async Task<WbsSubtaskDto?> UpdateAsync(int id, UpdateWbsSubtaskDto dto)
    {
        var s = await repo.GetByIdAsync(id);
        if (s is null) return null;
        var parent = await wbsRepo.GetByIdAsync(s.WbsItemId);
        var becameDone = false;
        if (dto.Title is not null) s.Title = dto.Title.Trim();
        if (dto.IsDone is bool done && done != s.IsDone)
        {
            s.IsDone = done;
            s.CompletedAt = done ? DateTime.Now : null;
            becameDone = done;
        }
        var saved = await repo.UpdateAsync(s);

        // 미완으로 되돌려도 일지 줄은 지우지 않는다 — 작업(WBS) 완료 취소와 같은 규칙(일지는 그날의 기록).
        if (becameDone && parent is not null && WorkLogScopeGate.ShouldAutoLog(workLogScope, actorAccessor, parent.Assignee))
        {
            var all = (await wbsRepo.GetByProjectAsync(parent.ProjectId, null)).ToDictionary(x => x.Id);
            var chain = WbsService.BuildAncestorNames(parent, all).Append(parent.Name).ToList();
            await workLogService.UpsertDoneHierarchicalAsync(parent.ProjectId, DateTime.Today, chain,
                WorkLogMerge.SubtaskKind, saved.Title, parent.Assignee, WorkLogMerge.DoneMarker.Completed);
        }
        return ToDto(saved);
    }

    public Task<bool> DeleteAsync(int id) => repo.DeleteAsync(id);

    private static WbsSubtaskDto ToDto(WbsSubtask s) =>
        new(s.Id, s.WbsItemId, s.Title, s.IsDone, s.SortOrder, s.CompletedAt);
}
