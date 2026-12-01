using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Core.Interfaces;

namespace ProjectManager.Application.Services;

// 변경이력 = 프로젝트의 '방향 전환' 기록(범위·목표·일정 기준·설계 방향의 주요 변화). 작업 완료 기록이 아니다 —
// 그건 업무일지(WBS 상태·서브태스크)가 받는다(GitHub #5). 등록하면 그날 업무일지 '한 일'에도 한 줄 남긴다(#6-1).
public class ChangeLogService(IChangeLogRepository repo, WorkLogService workLogService)
{
    /// <summary>
    /// 업무일지에 남길 한 줄 요약 — "요약:"(또는 "Summary:") 줄이 있으면 그 뒤, 없으면 제목·목록 기호를 뗀 첫 줄. 80자 cap.
    /// 본문 템플릿의 섹션 제목(## 변경 전 …)만 있으면 빈 문자열.
    /// </summary>
    public static string SummaryLine(string content)
    {
        if (string.IsNullOrWhiteSpace(content)) return string.Empty;
        var lines = content.Replace("\r\n", "\n").Split('\n').Select(l => l.Trim()).Where(l => l.Length > 0).ToList();
        foreach (var l in lines)
        {
            foreach (var key in new[] { "요약:", "Summary:" })
                if (l.StartsWith(key, StringComparison.OrdinalIgnoreCase))
                {
                    var rest = l[key.Length..].Trim();
                    if (rest.Length > 0) return Cap(rest);
                }
        }
        foreach (var l in lines)
        {
            if (l.StartsWith('#')) continue; // 섹션 제목
            var t = l.TrimStart('-', '*', '>', ' ');
            if (t.StartsWith("요약:") || t.StartsWith("Summary:", StringComparison.OrdinalIgnoreCase)) continue;
            if (t.Length > 0) return Cap(t);
        }
        return string.Empty;

        static string Cap(string s) => s.Length > 80 ? s[..80] + "…" : s;
    }

    public async Task<IEnumerable<ChangeLogDto>> GetByProjectAsync(int projectId, ChangeLogListFilter? filter = null) =>
        (await repo.GetByProjectAsync(projectId, filter)).Select(ToDto);

    public async Task<ChangeLogDto?> GetByIdAsync(int id)
    {
        var item = await repo.GetByIdAsync(id);
        return item is null ? null : ToDto(item);
    }

    // 즐겨찾기 토글 — IsFavorite 만 갱신(목록 최상단 고정용).
    public async Task<bool> SetFavoriteAsync(int id, bool favorite)
    {
        var item = await repo.GetByIdAsync(id);
        if (item is null) return false;
        item.IsFavorite = favorite;
        await repo.UpdateAsync(item);
        return true;
    }

    public async Task<ChangeLogDto> CreateAsync(CreateChangeLogDto dto)
    {
        var log = new ChangeLog
        {
            ProjectId = dto.ProjectId, Date = dto.Date,
            Content = dto.Content, Impact = dto.Impact,
            RelatedDocLinks = dto.RelatedDocLinks,
            SourceIssueId = dto.SourceIssueId,
            SourceWbsItemId = dto.SourceWbsItemId,
        };
        var created = await repo.CreateAsync(log);
        var summary = SummaryLine(created.Content);
        if (summary.Length > 0)
            await workLogService.AppendDoneAsync(created.ProjectId, created.Date, $"- [방향 전환] {summary}");
        // navigation 채워서 응답 — DTO 의 title/name 이 자연스럽게 보이도록.
        return ToDto(await repo.GetByIdAsync(created.Id) ?? created);
    }

    public async Task<ChangeLogDto?> UpdateAsync(int id, UpdateChangeLogDto dto)
    {
        var log = await repo.GetByIdAsync(id);
        if (log is null) return null;
        log.Date = dto.Date; log.Content = dto.Content;
        log.Impact = dto.Impact; log.RelatedDocLinks = dto.RelatedDocLinks;
        log.SourceIssueId = dto.SourceIssueId;
        log.SourceWbsItemId = dto.SourceWbsItemId;
        var updated = await repo.UpdateAsync(log, dto.UpdatedAt);
        return ToDto(await repo.GetByIdAsync(updated.Id) ?? updated);
    }

    public async Task<bool> DeleteAsync(int id)
    {
        if (await repo.GetByIdAsync(id) is null) return false;
        await repo.DeleteAsync(id);
        return true;
    }

    public async Task<ChangeLogSourceCountsDto> GetSourceCountsAsync(int projectId)
    {
        var (byIssue, byWbs) = await repo.GetSourceCountsAsync(projectId);
        return new ChangeLogSourceCountsDto(byIssue, byWbs);
    }

    private static ChangeLogDto ToDto(ChangeLog c) => new(
        c.Id, c.ProjectId, c.Date, c.Content, c.Impact,
        c.RelatedDocLinks,
        c.SourceIssueId, c.SourceIssue?.Title,
        c.SourceWbsItemId, c.SourceWbsItem?.Name,
        c.CreatedBy, c.UpdatedBy, c.CreatedAt, c.UpdatedAt, c.IsFavorite);
}
