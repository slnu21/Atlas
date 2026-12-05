using Microsoft.EntityFrameworkCore;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Application.Services;

// 결정 기록(GitHub #7) — 무엇을 왜 정했고 어떻게 바뀌었나. 1단계: 기록·연결·철회.
// 대체 사슬(SupersedesId)·스냅샷(WbsVersionId) 칸은 있지만 2·3단계 전까지 여기서 쓰지 않는다.
// 연결 표 3개가 결정 한 건에 딸린 부속이라 별도 repository 없이 DbContext 로 다룬다(ProjectService·MonitoringService 와 같은 방식).
public class DecisionService(AppDbContext db)
{
    public static readonly DecisionStatus[] LiveStatuses = [DecisionStatus.Proposed, DecisionStatus.Accepted];

    public static bool IsLive(DecisionStatus s) => s is DecisionStatus.Proposed or DecisionStatus.Accepted;

    /// <summary>
    /// 입력 규칙 — 제목·결정 내용 필수, 확정이면 결정일 필수, '대체됨'은 직접 지정 불가(새 결정으로 대체할 때만),
    /// 철회는 withdraw 로. previous = 수정 전 상태(새로 만들 땐 null).
    /// </summary>
    public static string? Validate(string title, string content, DecisionStatus status, DateTime? decidedDate, DecisionStatus? previous)
    {
        if (string.IsNullOrWhiteSpace(title)) return "제목(무엇을 정했나)을 입력하세요.";
        if (title.Trim().Length > 300) return "제목은 300자 이내로 입력하세요.";
        if (string.IsNullOrWhiteSpace(content)) return "결정 내용을 입력하세요.";
        if (status == DecisionStatus.Accepted && decidedDate is null) return "확정된 결정은 결정일이 필요합니다.";
        if (status == DecisionStatus.Superseded && previous != DecisionStatus.Superseded)
            return "'대체됨'은 새 결정으로 대체할 때만 붙습니다.";
        if (status == DecisionStatus.Withdrawn && previous != DecisionStatus.Withdrawn)
            return "철회는 철회 기능(withdraw)으로 하세요 — 사유를 함께 남깁니다.";
        return null;
    }

    /// <summary>다시 검토할 날이 지났는가 — 유효한 결정만.</summary>
    public static bool IsReviewDue(DecisionStatus status, DateTime? reviewDate, DateTime today) =>
        IsLive(status) && reviewDate is DateTime r && r.Date <= today.Date;

    private IQueryable<Decision> Full() => db.Decisions
        .Include(x => x.SourceMeeting)
        .Include(x => x.WbsLinks).ThenInclude(l => l.WbsItem)
        .Include(x => x.IssueLinks).ThenInclude(l => l.Issue)
        .Include(x => x.DevInfoLinks).ThenInclude(l => l.DevInfoItem)
        .AsSplitQuery();

    public async Task<IReadOnlyList<DecisionDto>> GetByProjectAsync(int projectId, DecisionListFilter? filter = null)
    {
        var f = filter ?? DecisionListFilter.None;
        var q = Full().Where(x => x.ProjectId == projectId);
        if (f.Statuses is { Count: > 0 }) { var a = f.Statuses.ToArray(); q = q.Where(x => a.Contains(x.Status)); }
        if (f.Types is { Count: > 0 }) { var a = f.Types.ToArray(); q = q.Where(x => a.Contains(x.Type)); }
        if (f.Impacts is { Count: > 0 }) { var a = f.Impacts.ToArray(); q = q.Where(x => a.Contains(x.Impact)); }
        if (f.From is DateTime from) q = q.Where(x => x.DecidedDate >= from.Date);
        if (f.To is DateTime to) { var end = to.Date.AddDays(1); q = q.Where(x => x.DecidedDate < end); }
        if (f.WbsItemId is int w) q = q.Where(x => x.WbsLinks.Any(l => l.WbsItemId == w));
        if (f.IssueId is int i) q = q.Where(x => x.IssueLinks.Any(l => l.IssueId == i));
        if (f.ReviewDue)
        {
            var end = DateTime.Today.AddDays(1);
            q = q.Where(x => (x.Status == DecisionStatus.Proposed || x.Status == DecisionStatus.Accepted)
                             && x.ReviewDate != null && x.ReviewDate < end);
        }
        if (!string.IsNullOrWhiteSpace(f.Keyword))
        {
            var kw = f.Keyword;
            q = q.Where(x => x.Title.Contains(kw) || x.Content.Contains(kw) || x.Background.Contains(kw) || x.Alternatives.Contains(kw));
        }
        var list = await q.ToListAsync();
        return await ToDtosAsync(Sort(list));
    }

    // 제안(결정일 없음) 먼저, 그다음 결정일 최신순, 같으면 나중에 만든 것 먼저.
    private static IEnumerable<Decision> Sort(IEnumerable<Decision> list) => list
        .OrderBy(x => x.DecidedDate is null ? 0 : 1)
        .ThenByDescending(x => x.DecidedDate)
        .ThenByDescending(x => x.Id);

    public async Task<DecisionDto?> GetByIdAsync(int id)
    {
        var d = await Full().FirstOrDefaultAsync(x => x.Id == id);
        return d is null ? null : (await ToDtosAsync([d]))[0];
    }

    public async Task<IReadOnlyList<DecisionDto>> GetByWbsItemAsync(int wbsItemId)
    {
        var list = await Full().Where(x => x.WbsLinks.Any(l => l.WbsItemId == wbsItemId)).ToListAsync();
        return await ToDtosAsync(Sort(list));
    }

    public async Task<IReadOnlyList<DecisionDto>> GetByIssueAsync(int issueId)
    {
        var list = await Full().Where(x => x.IssueLinks.Any(l => l.IssueId == issueId)).ToListAsync();
        return await ToDtosAsync(Sort(list));
    }

    public async Task<DecisionDto> CreateAsync(CreateDecisionDto dto)
    {
        if (!await db.Projects.AnyAsync(p => p.Id == dto.ProjectId))
            throw new DecisionValidationException($"프로젝트 {dto.ProjectId} 가 없습니다.");
        Fail(Validate(dto.Title, dto.Content, dto.Status, dto.DecidedDate, null));
        var d = new Decision
        {
            ProjectId = dto.ProjectId, Title = dto.Title.Trim(), Type = dto.Type, Status = dto.Status,
            DecidedDate = dto.DecidedDate?.Date, Content = dto.Content, Background = dto.Background ?? "",
            Alternatives = dto.Alternatives ?? "", EvidenceLinks = dto.EvidenceLinks ?? "",
            SourceText = dto.SourceText ?? "", Consulted = dto.Consulted ?? "",
            Impact = dto.Impact, ReviewCondition = dto.ReviewCondition ?? "", ReviewDate = dto.ReviewDate?.Date,
        };
        await ApplyRefsAsync(d, dto.SourceMeetingId, dto.DeciderResourceId, dto.DeciderName);
        await ApplyLinksAsync(d, dto.WbsItemIds ?? [], dto.IssueIds ?? [], dto.DevInfoItemIds ?? []);
        db.Decisions.Add(d);
        await db.SaveChangesAsync();
        return (await GetByIdAsync(d.Id))!;
    }

    public async Task<DecisionDto?> UpdateAsync(int id, UpdateDecisionDto dto)
    {
        var d = await db.Decisions.Include(x => x.WbsLinks).Include(x => x.IssueLinks).Include(x => x.DevInfoLinks)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (d is null) return null;
        Fail(Validate(dto.Title, dto.Content, dto.Status, dto.DecidedDate, d.Status));
        db.Entry(d).Property(x => x.UpdatedAt).OriginalValue = dto.UpdatedAt;
        d.Title = dto.Title.Trim(); d.Type = dto.Type; d.Status = dto.Status; d.DecidedDate = dto.DecidedDate?.Date;
        d.Content = dto.Content; d.Background = dto.Background ?? ""; d.Alternatives = dto.Alternatives ?? "";
        d.EvidenceLinks = dto.EvidenceLinks ?? ""; d.SourceText = dto.SourceText ?? ""; d.Consulted = dto.Consulted ?? "";
        d.Impact = dto.Impact; d.ReviewCondition = dto.ReviewCondition ?? ""; d.ReviewDate = dto.ReviewDate?.Date;
        if (IsLive(d.Status)) d.WithdrawnReason = "";
        await ApplyRefsAsync(d, dto.SourceMeetingId, dto.DeciderResourceId, dto.DeciderName);
        if (dto.WbsItemIds is not null || dto.IssueIds is not null || dto.DevInfoItemIds is not null)
            await ApplyLinksAsync(d, dto.WbsItemIds, dto.IssueIds, dto.DevInfoItemIds);
        d.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        return await GetByIdAsync(id);
    }

    /// <summary>철회 — 대체할 결정 없이 무효가 됐을 때. 제안·확정만 가능.</summary>
    public async Task<DecisionDto?> WithdrawAsync(int id, string? reason)
    {
        var d = await db.Decisions.FindAsync(id);
        if (d is null) return null;
        if (!IsLive(d.Status)) throw new DecisionValidationException("제안·확정 상태의 결정만 철회할 수 있습니다.");
        d.Status = DecisionStatus.Withdrawn;
        d.WithdrawnReason = (reason ?? "").Trim();
        d.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync();
        return await GetByIdAsync(id);
    }

    public async Task<bool> DeleteAsync(int id)
    {
        var d = await db.Decisions.FindAsync(id);
        if (d is null) return false;
        db.Decisions.Remove(d);
        await db.SaveChangesAsync();
        return true;
    }

    /// <summary>연결 하나 추가(이미 있으면 그대로). 다른 프로젝트 항목이면 거부.</summary>
    public async Task<DecisionDto?> LinkAsync(int id, DecisionLinkKind kind, int targetId)
    {
        var d = await db.Decisions.Include(x => x.WbsLinks).Include(x => x.IssueLinks).Include(x => x.DevInfoLinks)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (d is null) return null;
        await CheckTargetsAsync(d.ProjectId, kind, [targetId]);
        switch (kind)
        {
            case DecisionLinkKind.Wbs when d.WbsLinks.All(l => l.WbsItemId != targetId):
                d.WbsLinks.Add(new DecisionWbsLink { WbsItemId = targetId }); break;
            case DecisionLinkKind.Issue when d.IssueLinks.All(l => l.IssueId != targetId):
                d.IssueLinks.Add(new DecisionIssueLink { IssueId = targetId }); break;
            case DecisionLinkKind.DevInfo when d.DevInfoLinks.All(l => l.DevInfoItemId != targetId):
                d.DevInfoLinks.Add(new DecisionDevInfoLink { DevInfoItemId = targetId }); break;
        }
        await db.SaveChangesAsync();
        return await GetByIdAsync(id);
    }

    public async Task<DecisionDto?> UnlinkAsync(int id, DecisionLinkKind kind, int targetId)
    {
        if (!await db.Decisions.AnyAsync(x => x.Id == id)) return null;
        switch (kind)
        {
            case DecisionLinkKind.Wbs: await db.DecisionWbsLinks.Where(l => l.DecisionId == id && l.WbsItemId == targetId).ExecuteDeleteAsync(); break;
            case DecisionLinkKind.Issue: await db.DecisionIssueLinks.Where(l => l.DecisionId == id && l.IssueId == targetId).ExecuteDeleteAsync(); break;
            case DecisionLinkKind.DevInfo: await db.DecisionDevInfoLinks.Where(l => l.DecisionId == id && l.DevInfoItemId == targetId).ExecuteDeleteAsync(); break;
        }
        return await GetByIdAsync(id);
    }

    private static void Fail(string? error)
    {
        if (error is not null) throw new DecisionValidationException(error);
    }

    // 출처 회의록·결정자 — 같은 프로젝트 회의록만. 결정자는 자원을 고르면 그 이름을 함께 남긴다.
    private async Task ApplyRefsAsync(Decision d, int? meetingId, int? resourceId, string? deciderName)
    {
        if (meetingId is int m && !await db.Meetings.AnyAsync(x => x.Id == m && x.ProjectId == d.ProjectId))
            throw new DecisionValidationException($"회의록 {m} 은 이 프로젝트에 없습니다.");
        d.SourceMeetingId = meetingId;
        d.DeciderResourceId = resourceId;
        var name = (deciderName ?? "").Trim();
        if (resourceId is int r)
        {
            var res = await db.Resources.AsNoTracking().FirstOrDefaultAsync(x => x.Id == r)
                ?? throw new DecisionValidationException($"자원 {r} 이 없습니다.");
            if (name.Length == 0) name = res.Name;
        }
        d.DeciderName = name;
    }

    private async Task ApplyLinksAsync(Decision d, IReadOnlyList<int>? wbs, IReadOnlyList<int>? issues, IReadOnlyList<int>? devinfo)
    {
        if (wbs is not null)
        {
            var want = wbs.Distinct().ToList();
            await CheckTargetsAsync(d.ProjectId, DecisionLinkKind.Wbs, want);
            foreach (var l in d.WbsLinks.Where(l => !want.Contains(l.WbsItemId)).ToList()) d.WbsLinks.Remove(l);
            foreach (var t in want.Where(t => d.WbsLinks.All(l => l.WbsItemId != t))) d.WbsLinks.Add(new DecisionWbsLink { WbsItemId = t });
        }
        if (issues is not null)
        {
            var want = issues.Distinct().ToList();
            await CheckTargetsAsync(d.ProjectId, DecisionLinkKind.Issue, want);
            foreach (var l in d.IssueLinks.Where(l => !want.Contains(l.IssueId)).ToList()) d.IssueLinks.Remove(l);
            foreach (var t in want.Where(t => d.IssueLinks.All(l => l.IssueId != t))) d.IssueLinks.Add(new DecisionIssueLink { IssueId = t });
        }
        if (devinfo is not null)
        {
            var want = devinfo.Distinct().ToList();
            await CheckTargetsAsync(d.ProjectId, DecisionLinkKind.DevInfo, want);
            foreach (var l in d.DevInfoLinks.Where(l => !want.Contains(l.DevInfoItemId)).ToList()) d.DevInfoLinks.Remove(l);
            foreach (var t in want.Where(t => d.DevInfoLinks.All(l => l.DevInfoItemId != t))) d.DevInfoLinks.Add(new DecisionDevInfoLink { DevInfoItemId = t });
        }
    }

    private async Task CheckTargetsAsync(int projectId, DecisionLinkKind kind, IReadOnlyCollection<int> ids)
    {
        if (ids.Count == 0) return;
        var arr = ids.ToArray();
        var found = kind switch
        {
            DecisionLinkKind.Wbs => await db.WbsItems.Where(x => arr.Contains(x.Id) && x.ProjectId == projectId).Select(x => x.Id).ToListAsync(),
            DecisionLinkKind.Issue => await db.Issues.Where(x => arr.Contains(x.Id) && x.ProjectId == projectId).Select(x => x.Id).ToListAsync(),
            _ => await db.DevInfoItems.Where(x => arr.Contains(x.Id) && x.ProjectId == projectId).Select(x => x.Id).ToListAsync(),
        };
        var missing = arr.Except(found).ToList();
        if (missing.Count > 0)
        {
            var label = kind switch { DecisionLinkKind.Wbs => "WBS 작업", DecisionLinkKind.Issue => "이슈", _ => "업무 정보" };
            throw new DecisionValidationException($"{label} {string.Join(", ", missing)} 은(는) 이 프로젝트에 없습니다.");
        }
    }

    // 역방향 '이 결정을 대체한 결정'은 저장하지 않고 조회로 계산한다(#7 5.3).
    private async Task<IReadOnlyList<DecisionDto>> ToDtosAsync(IEnumerable<Decision> list)
    {
        var items = list.ToList();
        var ids = items.Select(x => x.Id).ToArray();
        var by = ids.Length == 0
            ? new Dictionary<int, int>()
            : await db.Decisions.Where(x => x.SupersedesId != null && ids.Contains(x.SupersedesId.Value))
                .Select(x => new { Prev = x.SupersedesId!.Value, x.Id })
                .ToDictionaryAsync(x => x.Prev, x => x.Id);
        return items.Select(d => new DecisionDto(
            d.Id, d.ProjectId, d.Title, d.Type, d.Status, d.DecidedDate,
            d.Content, d.Background, d.Alternatives, d.EvidenceLinks,
            d.SourceMeetingId, d.SourceMeeting?.Topic, d.SourceMeeting?.Date, d.SourceText,
            d.DeciderResourceId, d.DeciderName, d.Consulted,
            d.Impact, d.ReviewCondition, d.ReviewDate, d.WithdrawnReason,
            d.SupersedesId, by.TryGetValue(d.Id, out var s) ? s : null, d.WbsVersionId,
            d.WbsLinks.Where(l => l.WbsItem is not null).OrderBy(l => l.WbsItem.SortOrder)
                .Select(l => new DecisionLinkRefDto(l.WbsItemId, l.WbsItem.Name, l.WbsItem.Status.ToString())).ToList(),
            d.IssueLinks.Where(l => l.Issue is not null).OrderBy(l => l.IssueId)
                .Select(l => new DecisionLinkRefDto(l.IssueId, l.Issue.Title, l.Issue.Status.ToString())).ToList(),
            d.DevInfoLinks.Where(l => l.DevInfoItem is not null).OrderBy(l => l.DevInfoItemId)
                .Select(l => new DecisionLinkRefDto(l.DevInfoItemId, l.DevInfoItem.Title, l.DevInfoItem.Type.ToString())).ToList(),
            d.CreatedBy, d.UpdatedBy, d.CreatedAt, d.UpdatedAt)).ToList();
    }
}
