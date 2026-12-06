using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Application.Services;

// 결정 기록(GitHub #7) — 무엇을 왜 정했고 어떻게 바뀌었나. 1단계: 기록·연결·철회. 2단계: 대체 사슬·회의록 승격·변경이력 복사.
// 스냅샷(WbsVersionId) 칸은 3단계 전까지 쓰지 않는다. 변경이력에서 복사한 출처는 스키마를 늘리지 않고 CustomFieldsJson.fromChangeLogId 에 둔다.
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
        if (f.MeetingId is int m) q = q.Where(x => x.SourceMeetingId == m);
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
        var d = await BuildAsync(dto);
        db.Decisions.Add(d);
        await db.SaveChangesAsync();
        return (await GetByIdAsync(d.Id))!;
    }

    // 새 결정 엔티티(저장 전). 만들기·대체·승격이 같이 쓴다.
    private async Task<Decision> BuildAsync(CreateDecisionDto dto)
    {
        if (!await db.Projects.AnyAsync(p => p.Id == dto.ProjectId))
            throw new DecisionValidationException($"프로젝트 {dto.ProjectId} 가 없습니다.");
        Fail(Validate(dto.Title, dto.Content, dto.Status, dto.DecidedDate, null));
        if (dto.FromChangeLogId is int cl && !await db.ChangeLogs.AnyAsync(x => x.Id == cl && x.ProjectId == dto.ProjectId))
            throw new DecisionValidationException($"변경이력 {cl} 은 이 프로젝트에 없습니다.");
        var d = new Decision
        {
            ProjectId = dto.ProjectId, Title = dto.Title.Trim(), Type = dto.Type, Status = dto.Status,
            DecidedDate = dto.DecidedDate?.Date, Content = dto.Content, Background = dto.Background ?? "",
            Alternatives = dto.Alternatives ?? "", EvidenceLinks = dto.EvidenceLinks ?? "",
            SourceText = dto.SourceText ?? "", Consulted = dto.Consulted ?? "",
            Impact = dto.Impact, ReviewCondition = dto.ReviewCondition ?? "", ReviewDate = dto.ReviewDate?.Date,
            CustomFieldsJson = WithChangeLogId("", dto.FromChangeLogId),
        };
        await ApplyRefsAsync(d, dto.SourceMeetingId, dto.DeciderResourceId, dto.DeciderName);
        await ApplyLinksAsync(d, dto.WbsItemIds ?? [], dto.IssueIds ?? [], dto.DevInfoItemIds ?? []);
        return d;
    }

    // ── 대체 사슬 (#7 5.3) ──

    /// <summary>
    /// 대체 가능 여부 — 확정된 결정만, 그리고 아직 다른 결정(철회 제외)이 대체하고 있지 않을 때만. 사슬이 갈라지지 않게 한다.
    /// </summary>
    public static string? ValidateSupersede(DecisionStatus previousStatus, int? existingReplacementId)
    {
        if (existingReplacementId is int r) return $"이미 결정 #{r} 이(가) 이 결정을 대체하고 있습니다 — 그 결정을 대체하세요.";
        if (previousStatus != DecisionStatus.Accepted) return "확정된 결정만 새 결정으로 대체할 수 있습니다.";
        return null;
    }

    private Task<int?> ReplacementIdAsync(int previousId) => db.Decisions
        .Where(x => x.SupersedesId == previousId && x.Status != DecisionStatus.Withdrawn)
        .OrderByDescending(x => x.Id).Select(x => (int?)x.Id).FirstOrDefaultAsync();

    /// <summary>
    /// 새 결정으로 대체 — 새 결정은 이전 결정을 가리키고, 새 결정이 확정이면 이전 결정은 그 자리에서 '대체됨'.
    /// 제안으로 만들면 이전 결정은 확정 그대로 두고, 나중에 새 결정을 확정할 때 대체된다(UpdateAsync).
    /// </summary>
    public async Task<DecisionDto?> SupersedeAsync(int previousId, CreateDecisionDto dto)
    {
        var prev = await db.Decisions.FirstOrDefaultAsync(x => x.Id == previousId);
        if (prev is null) return null;
        Fail(ValidateSupersede(prev.Status, await ReplacementIdAsync(previousId)));
        var d = await BuildAsync(dto with { ProjectId = prev.ProjectId });
        d.SupersedesId = prev.Id;
        if (d.Status == DecisionStatus.Accepted) MarkSuperseded(prev);
        db.Decisions.Add(d);
        await db.SaveChangesAsync();
        return await GetByIdAsync(d.Id);
    }

    private static void MarkSuperseded(Decision prev)
    {
        if (!IsLive(prev.Status)) return;
        prev.Status = DecisionStatus.Superseded;
        prev.UpdatedAt = DateTime.UtcNow;
    }

    /// <summary>
    /// 사슬 순서 — id 에서 이전 결정을 따라 처음까지 거슬러 갔다가, 대체한 결정을 따라 끝까지. 순환·끊긴 고리는 거기서 멈춘다.
    /// prevOf = 결정 → 이전 결정, nextOf = 결정 → 대체한 결정.
    /// </summary>
    public static IReadOnlyList<int> ChainIds(int id, IReadOnlyDictionary<int, int?> prevOf, IReadOnlyDictionary<int, int> nextOf)
    {
        var seen = new HashSet<int> { id };
        var back = new List<int>();
        var cur = id;
        while (prevOf.TryGetValue(cur, out var p) && p is int pv && prevOf.ContainsKey(pv) && seen.Add(pv)) { back.Add(pv); cur = pv; }
        back.Reverse();
        back.Add(id);
        cur = id;
        while (nextOf.TryGetValue(cur, out var n) && seen.Add(n)) { back.Add(n); cur = n; }
        return back;
    }

    /// <summary>대체 사슬 — 처음 결정부터 지금 결정까지 순서대로. 사슬이 없으면 그 결정 하나.</summary>
    public async Task<IReadOnlyList<DecisionDto>?> GetChainAsync(int id)
    {
        var projectId = await db.Decisions.Where(x => x.Id == id).Select(x => (int?)x.ProjectId).FirstOrDefaultAsync();
        if (projectId is null) return null;
        var rows = await db.Decisions.Where(x => x.ProjectId == projectId)
            .Select(x => new { x.Id, x.SupersedesId, x.Status }).ToListAsync();
        var prevOf = rows.ToDictionary(x => x.Id, x => x.SupersedesId);
        var nextOf = PickReplacements(rows.Where(x => x.SupersedesId != null)
            .Select(x => (x.SupersedesId!.Value, x.Id, x.Status)));
        var ids = ChainIds(id, prevOf, nextOf);
        var list = await Full().Where(x => ids.Contains(x.Id)).ToListAsync();
        var order = ids.Select((v, i) => (v, i)).ToDictionary(t => t.v, t => t.i);
        return await ToDtosAsync(list.OrderBy(x => order[x.Id]));
    }

    // 한 결정을 가리키는 새 결정이 여럿이면(철회된 시도 포함) 철회 아닌 것, 그중 최신을 '대체한 결정'으로 본다.
    private static Dictionary<int, int> PickReplacements(IEnumerable<(int Prev, int Id, DecisionStatus Status)> rows) => rows
        .GroupBy(x => x.Prev)
        .ToDictionary(g => g.Key, g => g.OrderBy(x => x.Status == DecisionStatus.Withdrawn ? 1 : 0).ThenByDescending(x => x.Id).First().Id);

    // ── 회의록 결정 승격 (#7 6.2) ──

    /// <summary>회의록 결정 사항 — JSON 문자열 배열, 아니면 예전 평문을 줄 단위로(프론트 parseDecisions 와 같은 규칙).</summary>
    public static IReadOnlyList<string> ParseMeetingDecisions(string? raw)
    {
        if (string.IsNullOrEmpty(raw)) return [];
        try
        {
            var node = JsonNode.Parse(raw);
            if (node is JsonArray arr && arr.All(n => n is JsonValue v && v.TryGetValue<string>(out _)))
                return arr.Select(n => n!.GetValue<string>()).ToList();
        }
        catch (JsonException) { /* 예전 평문 */ }
        return raw.Split('\n').Where(l => l.Length > 0).ToList();
    }

    /// <summary>참석자 → 협의자 문자열. [{org, members:[…]}] 이면 이름만 모아 쉼표로, 아니면 원문 그대로.</summary>
    public static string AttendeeNames(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "";
        try
        {
            if (JsonNode.Parse(raw) is JsonArray orgs)
            {
                var names = orgs.OfType<JsonObject>()
                    .SelectMany(o => o["members"] is JsonArray m ? m.Select(x => x is JsonValue v && v.TryGetValue<string>(out var s) ? s.Trim() : "") : [])
                    .Where(n => n.Length > 0).Distinct().ToList();
                return string.Join(", ", names);
            }
        }
        catch (JsonException) { /* 예전 평문 */ }
        return raw.Trim();
    }

    /// <summary>문장 → 제목. 첫 줄만, 120자를 넘으면 잘라 '…'. 결정 내용엔 문장 전체를 둔다.</summary>
    public static string TitleFromText(string text)
    {
        var first = text.Replace("\r\n", "\n").Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0) ?? "";
        first = first.TrimStart('-', '*', ' ');
        return first.Length > 120 ? first[..120].TrimEnd() + "…" : first;
    }

    public async Task<IReadOnlyList<DecisionDto>> GetByMeetingAsync(int meetingId)
    {
        var list = await Full().Where(x => x.SourceMeetingId == meetingId).ToListAsync();
        return await ToDtosAsync(Sort(list));
    }

    /// <summary>
    /// 회의록 결정 사항 한 건 → 결정 기록. 출처 = 회의록, 결정일 = 회의 날짜, 협의자 = 참석자, 상태 기본 = 확정.
    /// 같은 회의의 같은 문장으로 만든 결정(철회 제외)이 이미 있으면 거부. 회의록 쪽엔 저장하지 않고 이 대응으로 '승격됨'을 계산한다.
    /// </summary>
    public async Task<DecisionDto?> PromoteFromMeetingAsync(int meetingId, PromoteMeetingDecisionDto dto)
    {
        var meeting = await db.Meetings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == meetingId);
        if (meeting is null) return null;
        var items = ParseMeetingDecisions(meeting.Decisions);
        var index = dto.Index;
        if (dto.Text is { Length: > 0 } want && (index < 0 || index >= items.Count || items[index] != want))
            index = items.ToList().IndexOf(want);
        if (index < 0 || index >= items.Count)
            throw new DecisionValidationException($"회의록 {meetingId} 에 그 결정 사항이 없습니다 (결정 사항 {items.Count}건).");
        var text = items[index];
        var existing = await db.Decisions
            .Where(x => x.SourceMeetingId == meetingId && x.SourceText == text && x.Status != DecisionStatus.Withdrawn)
            .Select(x => (int?)x.Id).FirstOrDefaultAsync();
        if (existing is int ex) throw new DecisionValidationException($"이미 결정 #{ex} 으로 승격된 결정 사항입니다.");
        var d = await BuildAsync(new CreateDecisionDto(
            ProjectId: meeting.ProjectId,
            Title: string.IsNullOrWhiteSpace(dto.Title) ? TitleFromText(text) : dto.Title,
            Type: dto.Type ?? DecisionType.Other,
            Status: dto.Status ?? DecisionStatus.Accepted,
            DecidedDate: meeting.Date.Date,
            Content: text,
            SourceMeetingId: meeting.Id, SourceText: text,
            Consulted: AttendeeNames(meeting.Attendees)));
        db.Decisions.Add(d);
        await db.SaveChangesAsync();
        return await GetByIdAsync(d.Id);
    }

    // ── 변경이력에서 복사한 출처 (CustomFieldsJson) ──

    public static int? ChangeLogIdOf(string? customFieldsJson)
    {
        if (string.IsNullOrWhiteSpace(customFieldsJson)) return null;
        try
        {
            return JsonNode.Parse(customFieldsJson) is JsonObject o && o["fromChangeLogId"] is JsonValue v && v.TryGetValue<int>(out var id)
                ? id : null;
        }
        catch (JsonException) { return null; }
    }

    public static string WithChangeLogId(string? customFieldsJson, int? changeLogId)
    {
        JsonObject o;
        try { o = (string.IsNullOrWhiteSpace(customFieldsJson) ? null : JsonNode.Parse(customFieldsJson) as JsonObject) ?? new JsonObject(); }
        catch (JsonException) { o = new JsonObject(); }
        if (changeLogId is int id) o["fromChangeLogId"] = id; else o.Remove("fromChangeLogId");
        return o.Count == 0 ? "" : o.ToJsonString();
    }

    public async Task<DecisionDto?> UpdateAsync(int id, UpdateDecisionDto dto)
    {
        var d = await db.Decisions.Include(x => x.WbsLinks).Include(x => x.IssueLinks).Include(x => x.DevInfoLinks)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (d is null) return null;
        Fail(Validate(dto.Title, dto.Content, dto.Status, dto.DecidedDate, d.Status));
        var wasAccepted = d.Status == DecisionStatus.Accepted;
        db.Entry(d).Property(x => x.UpdatedAt).OriginalValue = dto.UpdatedAt;
        d.Title = dto.Title.Trim(); d.Type = dto.Type; d.Status = dto.Status; d.DecidedDate = dto.DecidedDate?.Date;
        d.Content = dto.Content; d.Background = dto.Background ?? ""; d.Alternatives = dto.Alternatives ?? "";
        d.EvidenceLinks = dto.EvidenceLinks ?? ""; d.SourceText = dto.SourceText ?? ""; d.Consulted = dto.Consulted ?? "";
        d.Impact = dto.Impact; d.ReviewCondition = dto.ReviewCondition ?? ""; d.ReviewDate = dto.ReviewDate?.Date;
        if (IsLive(d.Status)) d.WithdrawnReason = "";
        // 대체하려던 새 결정을 확정하는 순간 이전 결정이 '대체됨'.
        if (!wasAccepted && d.Status == DecisionStatus.Accepted && d.SupersedesId is int prevId
            && await db.Decisions.FirstOrDefaultAsync(x => x.Id == prevId) is { } prev)
            MarkSuperseded(prev);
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
        // 확정된 대체 결정을 지우면 '없던 일' — 이전 결정을 확정으로 되돌린다. (철회는 되돌리지 않는다: 무효가 됐을 뿐 이전 결정이 다시 유효해지진 않음)
        if (d.Status == DecisionStatus.Accepted && d.SupersedesId is int prevId
            && await db.Decisions.FirstOrDefaultAsync(x => x.Id == prevId) is { Status: DecisionStatus.Superseded } prev)
        {
            prev.Status = DecisionStatus.Accepted;
            prev.UpdatedAt = DateTime.UtcNow;
        }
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
            : PickReplacements((await db.Decisions.Where(x => x.SupersedesId != null && ids.Contains(x.SupersedesId.Value))
                .Select(x => new { Prev = x.SupersedesId!.Value, x.Id, x.Status }).ToListAsync())
                .Select(x => (x.Prev, x.Id, x.Status)));
        return items.Select(d => new DecisionDto(
            d.Id, d.ProjectId, d.Title, d.Type, d.Status, d.DecidedDate,
            d.Content, d.Background, d.Alternatives, d.EvidenceLinks,
            d.SourceMeetingId, d.SourceMeeting?.Topic, d.SourceMeeting?.Date, d.SourceText,
            d.DeciderResourceId, d.DeciderName, d.Consulted,
            d.Impact, d.ReviewCondition, d.ReviewDate, d.WithdrawnReason,
            d.SupersedesId, by.TryGetValue(d.Id, out var s) ? s : null, d.WbsVersionId, ChangeLogIdOf(d.CustomFieldsJson),
            d.WbsLinks.Where(l => l.WbsItem is not null).OrderBy(l => l.WbsItem.SortOrder)
                .Select(l => new DecisionLinkRefDto(l.WbsItemId, l.WbsItem.Name, l.WbsItem.Status.ToString())).ToList(),
            d.IssueLinks.Where(l => l.Issue is not null).OrderBy(l => l.IssueId)
                .Select(l => new DecisionLinkRefDto(l.IssueId, l.Issue.Title, l.Issue.Status.ToString())).ToList(),
            d.DevInfoLinks.Where(l => l.DevInfoItem is not null).OrderBy(l => l.DevInfoItemId)
                .Select(l => new DecisionLinkRefDto(l.DevInfoItemId, l.DevInfoItem.Title, l.DevInfoItem.Type.ToString())).ToList(),
            d.CreatedBy, d.UpdatedBy, d.CreatedAt, d.UpdatedAt)).ToList();
    }
}
