using System.IO.Compression;
using Microsoft.EntityFrameworkCore;
using ProjectManager.Application.Search;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Core.Interfaces;
using ProjectManager.Infrastructure.Config;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Application.Services;

public class ProjectService(
    IProjectRepository projectRepo,
    IWbsRepository wbsRepo,
    IChangeLogRepository changeLogRepo,
    IMeetingRepository meetingRepo,
    IDevInfoRepository devInfoRepo,
    IIssueRepository issueRepo,
    IWorkLogRepository workLogRepo,
    PathResolver pathResolver,
    AppDbContext db,
    SearchService search)
{
    private static readonly string[] WeekdayLabels = { "월", "화", "수", "목", "금" };
    public async Task<IEnumerable<ProjectDto>> GetAllAsync(ProjectListFilter? filter = null) =>
        (await projectRepo.GetAllAsync(filter)).Select(ToDto);

    public async Task<ProjectDto?> GetByIdAsync(int id)
    {
        var p = await projectRepo.GetByIdAsync(id);
        return p is null ? null : ToDto(p);
    }

    public async Task<ProjectDashboardDto?> GetDashboardAsync(int id)
    {
        var project = await projectRepo.GetByIdAsync(id);
        if (project is null) return null;

        var today = DateTime.Today;
        // WBS 전체 1회 조회 후 milestones + 위험 신호(overdue/dueSoon) 모두 처리 — N+1 회피.
        var allWbs = (await wbsRepo.GetByProjectAsync(id)).ToList();
        // 그룹(그루핑 노드)은 항목 목록·집계에서 제외. 인메모리 경로라 Func 술어를 직접 넘긴다
        // (IQueryable 확장은 EF 전용 — WbsQueryExtensions 주석 참조).
        var milestones = allWbs.Where(WbsPredicates.IsTask)
            .Where(w => w.IsMilestone && w.EndDate.HasValue && w.EndDate.Value.Date >= today)
            .OrderBy(w => w.EndDate)
            .Take(5)
            .Select(WbsToDto);

        var recentChanges = (await changeLogRepo.GetByProjectAsync(id))
            .Take(5)
            .Select(ChangeLogToDto);

        var recentMeetings = (await meetingRepo.GetByProjectAsync(id))
            .Take(5)
            .Select(MeetingToDto);

        var recentDev = (await devInfoRepo.GetByProjectAsync(id))
            .Take(5)
            .Select(DevInfoToDto);

        // 이슈 전체 1회 조회 후 recent + 위험 신호(High Open) 모두 처리.
        var allIssues = (await issueRepo.GetByProjectAsync(id)).ToList();
        var recentIssues = allIssues
            .OrderBy(i => i.Status == IssueStatus.Resolved || i.Status == IssueStatus.Closed ? 1 : 0)
            .ThenByDescending(i => i.CreatedAt)
            .Take(5)
            .Select(IssueToDto)
            .ToList();

        // 위험 신호(D-4):
        // - overdueWbs: EndDate.Date < today AND Status != Done — 가장 오래 지연된 순(EndDate 오름차순). 오늘 마감은 지연 아님(임박).
        // - dueSoonWbs: today <= EndDate.Date <= today+7d AND Status != Done — 가장 가까운 마감 순
        // - highPriorityOpenIssues: Priority=High AND Status in (Open, InProgress) — dueDate 가까운 순(null 마지막)
        // 각 list cap 10. UI 가 섹션당 5건 표시 + "외 N건" 더보기. 그룹(그루핑 노드)은 제외.
        var dueSoonCutoff = today.AddDays(7);
        var openWbs = allWbs.Where(WbsPredicates.IsTask).Where(WbsPredicates.IsOpen).ToList();
        var overdueWbs = openWbs
            .Where(w => w.EndDate.HasValue && w.EndDate.Value.Date < today)
            .OrderBy(w => w.EndDate)
            .Take(10)
            .Select(WbsToDto)
            .ToList();
        var dueSoonWbs = openWbs
            .Where(w => w.EndDate.HasValue && w.EndDate.Value.Date >= today && w.EndDate.Value.Date <= dueSoonCutoff)
            .OrderBy(w => w.EndDate)
            .Take(10)
            .Select(WbsToDto)
            .ToList();
        var highPriorityOpenIssues = allIssues
            .Where(i => i.Priority == IssuePriority.High && (i.Status == IssueStatus.Open || i.Status == IssueStatus.InProgress))
            .OrderBy(i => i.DueDate ?? DateTime.MaxValue)
            .Take(10)
            .Select(IssueToDto)
            .ToList();
        var riskSignals = new RiskSignalsDto(overdueWbs, dueSoonWbs, highPriorityOpenIssues);

        // 이번 주(월~금) 본 프로젝트 업무일지 5일치
        var weekStart = WorkLogService.StartOfWeek(DateTime.Today);
        var weekLogs = (await workLogRepo.GetByProjectWeekAsync(id, weekStart)).ToList();
        var byDayIndex = weekLogs.ToDictionary(l => (l.Date.Date - weekStart).Days, l => l);
        var days = new List<WeeklyWorkLogDayDto>(5);
        for (var i = 0; i < 5; i++)
        {
            byDayIndex.TryGetValue(i, out var log);
            days.Add(new WeeklyWorkLogDayDto(
                i, WeekdayLabels[i],
                weekStart.AddDays(i).ToString("yyyy-MM-dd"),
                log?.Done ?? string.Empty,
                log?.Plan ?? string.Empty,
                log?.Issues ?? string.Empty));
        }
        var thisWeek = new WeeklyWorkLogProjectDto(id, project.Name, days);

        return new ProjectDashboardDto(
            ToDto(project), milestones, recentChanges, recentMeetings, recentDev,
            recentIssues, thisWeek, riskSignals);
    }

    /// <summary>프로젝트 이름은 필수 — 앞뒤 공백을 걷어 낸 값. 비면 ArgumentException(컨트롤러가 400).</summary>
    internal static string RequireName(string? name)
    {
        var trimmed = (name ?? string.Empty).Trim();
        // paramName 을 붙이면 Message 에 " (Parameter 'name')" 이 붙어 화면 토스트로 그대로 나간다.
        if (trimmed.Length == 0) throw new ArgumentException("프로젝트 이름을 입력하세요.");
        return trimmed;
    }

    public async Task<ProjectDto> CreateAsync(CreateProjectDto dto)
    {
        var project = new Project
        {
            Name = RequireName(dto.Name),
            Category = dto.Category ?? string.Empty,
            Kind = dto.Kind,
            Description = dto.Description,
            Goal = dto.Goal,
            Status = dto.Status,
            StartDate = dto.StartDate,
            EndDate = dto.EndDate,
            Budget = dto.Budget,
            Participants = dto.Participants,
            Deliverables = dto.Deliverables,
            RelatedLinks = dto.RelatedLinks,
            GitRepoPath = dto.GitRepoPath ?? string.Empty,
            CompletedDate = dto.CompletedDate ?? (dto.Status == ProjectStatus.Done ? DateTime.Today : null)
        };
        project.FolderPath = pathResolver.GetProjectFolder(project.Name);
        return ToDto(await projectRepo.CreateAsync(project));
    }

    // 미완 WBS 작업 = 집계 대상(그룹 제외) 중 완료·중단이 아닌 것. 지표와 같은 술어(WbsPredicates)를 쓴다.
    private IQueryable<WbsItem> OpenWorkQuery(int projectId) =>
        db.WbsItems.Where(w => w.ProjectId == projectId).OnlyTasks().OnlyOpen();

    public async Task<OpenWorkSummaryDto> GetOpenWorkAsync(int projectId)
    {
        var q = OpenWorkQuery(projectId);
        var count = await q.CountAsync();
        var items = await q
            .OrderBy(w => w.EndDate == null).ThenBy(w => w.EndDate).ThenBy(w => w.SortOrder)
            .Take(10)
            .Select(w => new OpenWorkItemDto(w.Id, w.Name, w.Status, w.EndDate, w.Assignee))
            .ToListAsync();
        return new OpenWorkSummaryDto(count, items);
    }

    // 미완 작업 일괄 정리. 업무일지에는 남기지 않는다 — 정리는 '오늘 한 일'이 아니다(활동 기록은 인터셉터가 남김).
    public async Task<CloseOpenWorkResultDto> CloseOpenWorkAsync(int projectId, OpenWorkAction action, DateTime? completedDate = null)
    {
        if (action == OpenWorkAction.Keep) return new CloseOpenWorkResultDto(action, 0);
        var items = await OpenWorkQuery(projectId).ToListAsync();
        var stamp = (completedDate ?? DateTime.Today).Date;
        foreach (var w in items)
        {
            if (action == OpenWorkAction.Complete)
            {
                w.Status = WbsStatus.Done;
                w.CompletedDate ??= stamp;
            }
            else
            {
                w.Status = WbsStatus.Suspended;
            }
        }
        await db.SaveChangesAsync();
        return new CloseOpenWorkResultDto(action, items.Count);
    }

    /// <summary>
    /// 완료(Done)로 바뀌는데 미완 작업이 남아 있으면 dto.OpenWork 가 필요하다 — 없으면 ProjectOpenWorkException.
    /// 지정돼 있으면 작업 정리와 프로젝트 갱신을 한 트랜잭션으로 묶는다.
    /// </summary>
    public async Task<ProjectDto?> UpdateAsync(int id, UpdateProjectDto dto)
    {
        var project = await projectRepo.GetByIdAsync(id);
        if (project is null) return null;
        RequireName(dto.Name); // 완료 전환의 작업 정리보다 먼저 — 빈 이름이면 아무것도 바꾸지 않는다
        var wasDone = project.Status == ProjectStatus.Done;

        if (!wasDone && dto.Status == ProjectStatus.Done)
        {
            var summary = await GetOpenWorkAsync(id);
            if (summary.Count > 0)
            {
                if (dto.OpenWork is null) throw new ProjectOpenWorkException(summary);
                await using var tx = await db.Database.BeginTransactionAsync();
                await CloseOpenWorkAsync(id, dto.OpenWork.Value, dto.CompletedDate ?? DateTime.Today);
                var updated = await ApplyUpdateAsync(project, dto, wasDone);
                await tx.CommitAsync();
                return updated;
            }
        }
        return await ApplyUpdateAsync(project, dto, wasDone);
    }

    private async Task<ProjectDto> ApplyUpdateAsync(Project project, UpdateProjectDto dto, bool wasDone)
    {
        project.Name = RequireName(dto.Name);
        project.Category = dto.Category ?? string.Empty;
        if (dto.Kind is ProjectKind kind) project.Kind = kind;
        project.Description = dto.Description;
        project.Goal = dto.Goal;
        project.Status = dto.Status;
        project.StartDate = dto.StartDate;
        project.EndDate = dto.EndDate;
        project.Budget = dto.Budget;
        project.Participants = dto.Participants;
        project.Deliverables = dto.Deliverables;
        project.RelatedLinks = dto.RelatedLinks;
        project.GitRepoPath = dto.GitRepoPath ?? string.Empty;
        // 완료일(실적): 클라값 우선. Done 진입 시 없으면 오늘, 벗어나면 클리어.
        project.CompletedDate = dto.CompletedDate;
        if (!wasDone && dto.Status == ProjectStatus.Done && project.CompletedDate is null)
            project.CompletedDate = DateTime.Today;
        else if (wasDone && dto.Status != ProjectStatus.Done)
            project.CompletedDate = null;
        return ToDto(await projectRepo.UpdateAsync(project));
    }

    public async Task<bool> DeleteAsync(int id)
    {
        var project = await projectRepo.GetByIdAsync(id);
        if (project is null) return false;
        await projectRepo.DeleteAsync(id);
        return true;
    }

    public async Task<(Stream Stream, string FileName)?> CreateBackupAsync(int id)
    {
        var project = await projectRepo.GetByIdAsync(id);
        if (project is null) return null;

        var ms = new MemoryStream();
        using (var archive = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
        {
            // 1) DB 백업 (모든 프로젝트 데이터를 포함). DB 는 WAL 모드라 .db 파일만 복사하면 아직 체크포인트되지 않은
            //    최근 변경(.db-wal)이 빠진다 → VACUUM INTO 로 일관 스냅샷을 떠서 넣는다(자동 백업 BackupService 와 같은 방식).
            var dbPath = pathResolver.GetDatabasePath();
            if (File.Exists(dbPath))
            {
                var snapshot = Path.Combine(Path.GetTempPath(), $"atlas-snap-{Guid.NewGuid():N}.db");
                try
                {
                    await using (var conn = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={dbPath};Default Timeout=30"))
                    {
                        await conn.OpenAsync();
                        await using var cmd = conn.CreateCommand();
                        // VACUUM INTO 는 파일명 파라미터 바인딩 미지원 → 리터럴(작은따옴표 이스케이프).
                        cmd.CommandText = $"VACUUM INTO '{snapshot.Replace("'", "''")}'";
                        await cmd.ExecuteNonQueryAsync();
                    }
                    archive.CreateEntryFromFile(snapshot, "db/projectmanager.db", CompressionLevel.Optimal);
                }
                finally
                {
                    try { if (File.Exists(snapshot)) File.Delete(snapshot); } catch { /* best effort */ }
                }
            }

            // 2) 프로젝트 폴더 (DevFiles 등)
            // 주의: 만일 FolderPath가 DB가 들어있는 _basePath와 같다면 DB 파일이 중복 포함되거나
            //      다른 프로젝트의 파일까지 포함될 수 있으므로 건너뛴다.
            static string Norm(string p) => Path.TrimEndingDirectorySeparator(Path.GetFullPath(p));
            var dbFullPath = Path.GetFullPath(dbPath);
            var dbDir = Path.GetDirectoryName(dbFullPath);
            var dbDirNorm = string.IsNullOrEmpty(dbDir) ? null : Norm(dbDir);
            var projectFolderFull = string.IsNullOrEmpty(project.FolderPath) ? null : Norm(project.FolderPath);
            var folderUsable = !string.IsNullOrEmpty(projectFolderFull)
                && Directory.Exists(projectFolderFull)
                && !string.Equals(projectFolderFull, dbDirNorm, StringComparison.OrdinalIgnoreCase);

            if (folderUsable)
            {
                var folderName = Path.GetFileName(projectFolderFull!.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
                if (string.IsNullOrEmpty(folderName)) folderName = $"project_{project.Id}";
                foreach (var filePath in Directory.EnumerateFiles(projectFolderFull!, "*", SearchOption.AllDirectories))
                {
                    var rel = Path.GetRelativePath(projectFolderFull!, filePath).Replace('\\', '/');
                    var entryName = $"projectFolder/{folderName}/{rel}";
                    try
                    {
                        var entry = archive.CreateEntry(entryName, CompressionLevel.Optimal);
                        using var entryStream = entry.Open();
                        using var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                        await fs.CopyToAsync(entryStream);
                    }
                    catch (IOException)
                    {
                        // 파일이 잠겨있는 등 읽을 수 없으면 건너뜀
                    }
                }
            }

            // 3) 메타데이터
            var meta = $"Project: {project.Name}\nId: {project.Id}\nBackupDate: {DateTime.UtcNow:yyyy-MM-ddTHH:mm:ssZ}\n";
            var metaEntry = archive.CreateEntry("backup-info.txt", CompressionLevel.Optimal);
            await using (var metaStream = metaEntry.Open())
            await using (var writer = new StreamWriter(metaStream))
            {
                await writer.WriteAsync(meta);
            }
        }
        ms.Position = 0;

        var safeName = string.Concat((project.Name ?? $"project_{id}").Split(Path.GetInvalidFileNameChars()));
        var fileName = $"{safeName}_backup_{DateTime.UtcNow:yyyyMMdd_HHmmss}.zip";
        return (ms, fileName);
    }

    public static ProjectDto ToDto(Project p) => new(
        p.Id, p.Name, p.Category, p.Description, p.Goal, p.Status,
        p.StartDate, p.EndDate, p.Budget,
        p.Participants, p.Deliverables, p.RelatedLinks,
        p.FolderPath, p.GitRepoPath, p.CreatedAt, p.UpdatedAt, p.CompletedDate, p.Kind);

    internal static WbsItemDto WbsToDto(WbsItem w) => new(
        w.Id, w.ProjectId, w.VersionId, w.ParentId,
        w.Name, w.Assignee, w.StartDate, w.EndDate,
        w.Status, w.Kind, w.IsMilestone, w.Importance, w.Notes,
        w.CreatedAt, w.UpdatedAt, w.SortOrder,
        w.ActualStartDate, w.CompletedDate,
        w.EstimateHours, w.EstimateHours,
        w.BaselineStart, w.BaselineEnd,
        w.Subtasks?.Count ?? 0, w.Subtasks?.Count(s => s.IsDone) ?? 0, null,
        null);

    internal static ChangeLogDto ChangeLogToDto(ChangeLog c) => new(
        c.Id, c.ProjectId, c.Date, c.Content, c.Impact,
        c.RelatedDocLinks,
        c.SourceIssueId, c.SourceIssue?.Title,
        c.SourceWbsItemId, c.SourceWbsItem?.Name,
        c.CreatedBy, c.UpdatedBy, c.CreatedAt, c.UpdatedAt);

    internal static MeetingDto MeetingToDto(Meeting m) => new(
        m.Id, m.ProjectId, m.Date, m.StartTime, m.EndTime,
        m.Category,
        m.Attendees, m.Topic,
        m.Decisions, m.Discussion, m.ActionItems,
        m.MarkdownPath,
        m.CreatedAt, m.UpdatedAt);

    internal static DevInfoItemDto DevInfoToDto(DevInfoItem d) => new(
        d.Id, d.ProjectId, d.Title, d.Type, d.StorageMode, d.Content,
        d.FilePath, d.Url, d.Tags, d.CreatedAt, d.UpdatedAt);

    internal static IssueDto IssueToDto(Issue i) => new(
        i.Id, i.ProjectId, i.Title, i.Description,
        i.Status, i.Priority,
        i.AssigneeResourceId, i.AssigneeResource?.Name,
        i.DueDate, i.OccurredOn, i.CreatedAt, i.UpdatedAt, i.ResolvedDate,
        i.Category, i.CustomFieldsJson, i.IsFavorite, i.SequenceNumber);

    // 이슈 리스트 커스텀 컬럼 정의(Project.IssueCustomColumnsJson) — raw JSON 배열 passthrough.
    // 정의 편집은 프로젝트 다른 필드와 분리해 별도 엔드포인트로 처리(전체 프로젝트 페이로드/동시성 충돌 회피).
    public async Task<string> GetIssueColumnsAsync(int projectId)
    {
        var p = await projectRepo.GetByIdAsync(projectId);
        return string.IsNullOrWhiteSpace(p?.IssueCustomColumnsJson) ? "[]" : p!.IssueCustomColumnsJson;
    }

    public async Task<bool> SetIssueColumnsAsync(int projectId, string json)
    {
        var p = await projectRepo.GetByIdAsync(projectId);
        if (p is null) return false;
        p.IssueCustomColumnsJson = json ?? string.Empty;
        await projectRepo.UpdateAsync(p);
        return true;
    }

    // ============== Import (백업 zip → 단일 프로젝트 머지) ==============
    // 백업 zip 안 db/projectmanager.db 에서 import 가능한 프로젝트 목록 미리보기.
    // 반환 null = zip 안에 백업 db 가 없거나 깨짐.
    public async Task<List<ImportPreviewItemDto>?> ListImportPreviewAsync(Stream zipStream, CancellationToken ct = default)
    {
        var extract = await ExtractZipToTempAsync(zipStream, ct);
        if (extract is null) return null;
        try
        {
            await EnsureBackupSchemaAsync(extract.BackupDbPath, ct);
            using var backupDb = OpenBackupContext(extract.BackupDbPath);
            var projects = await backupDb.Projects.AsNoTracking()
                .OrderByDescending(p => p.UpdatedAt)
                .ToListAsync(ct);
            var result = new List<ImportPreviewItemDto>(projects.Count);
            foreach (var p in projects)
            {
                var issueCount = await backupDb.Issues.AsNoTracking().CountAsync(x => x.ProjectId == p.Id, ct);
                var wbsCount = await backupDb.WbsItems.AsNoTracking().CountAsync(x => x.ProjectId == p.Id, ct);
                var meetingCount = await backupDb.Meetings.AsNoTracking().CountAsync(x => x.ProjectId == p.Id, ct);
                result.Add(new ImportPreviewItemDto(
                    p.Id, p.Name, p.Description, p.CreatedAt, p.UpdatedAt,
                    issueCount, wbsCount, meetingCount));
            }
            return result;
        }
        finally
        {
            TryDeleteDirectory(extract.TempRoot);
        }
    }

    // 백업 zip 의 특정 프로젝트 한 개를 현재 DB 에 새 프로젝트로 머지.
    // 반환 null = 지정된 sourceProjectId 가 백업에 없음.
    // 리소스 마스터 데이터는 import 하지 않고, Issue 의 AssigneeResourceId 는 Email 매칭으로만 보존 시도.
    public async Task<ImportProjectResultDto?> ImportProjectAsync(
        Stream zipStream, int sourceProjectId, CancellationToken ct = default)
    {
        var extract = await ExtractZipToTempAsync(zipStream, ct);
        if (extract is null)
            throw new InvalidOperationException("백업 zip 안에서 db/projectmanager.db 를 찾을 수 없습니다.");
        try
        {
            await EnsureBackupSchemaAsync(extract.BackupDbPath, ct);
            using var backupDb = OpenBackupContext(extract.BackupDbPath);
            var srcProject = await backupDb.Projects.AsNoTracking()
                .FirstOrDefaultAsync(p => p.Id == sourceProjectId, ct);
            if (srcProject is null) return null;

            var warnings = new List<string>();
            var (resourceIdMap, resourceWarnings) = await BuildResourceMapAsync(backupDb, ct);
            warnings.AddRange(resourceWarnings);

            string? createdFolder = null;
            ImportContext.IsImporting = true;
            try
            {
                using var tx = await db.Database.BeginTransactionAsync(ct);
                try
                {
                    // 1) Project 한 행 — 이름 충돌 시 timestamp suffix, 폴더는 빈 폴더 보장.
                    var (newProject, folderPath) = await CreateImportedProjectAsync(srcProject, ct);
                    createdFolder = folderPath;

                    // 2) WbsVersion
                    var versionIdMap = new Dictionary<int, int>();
                    var versionsImported = await ImportWbsVersionsAsync(
                        backupDb, sourceProjectId, newProject.Id, versionIdMap, ct);

                    // 3) WbsItem (2-pass: ParentId=null 로 insert 후 ParentId 갱신)
                    var wbsIdMap = new Dictionary<int, int>();
                    var wbsImported = await ImportWbsItemsAsync(
                        backupDb, sourceProjectId, newProject.Id, versionIdMap, wbsIdMap, ct);

                    // 3b) WBS 에 딸린 것 — 세부 단계 · 의존성 · 자원 배정(자원은 Email 매핑).
                    var subtasksImported = await ImportSubtasksAsync(backupDb, wbsIdMap, ct);
                    var dependenciesImported = await ImportDependenciesAsync(backupDb, wbsIdMap, ct);
                    var (assignmentsImported, assignWarnings) = await ImportAssignmentsAsync(
                        backupDb, wbsIdMap, resourceIdMap, ct);
                    warnings.AddRange(assignWarnings);

                    // 4) Issue — AssigneeResourceId 는 Email 매핑 결과로 치환.
                    var issueIdMap = new Dictionary<int, int>();
                    var (issuesImported, assigneeMatched, assigneeMissing) = await ImportIssuesAsync(
                        backupDb, sourceProjectId, newProject.Id, resourceIdMap, issueIdMap, ct);

                    // 5) Meeting — MarkdownPath 절대경로 rewrite, 액션 아이템의 승격 ID 재매핑.
                    var meetingIdMap = new Dictionary<int, int>();
                    var meetingsImported = await ImportMeetingsAsync(
                        backupDb, sourceProjectId, newProject, issueIdMap, wbsIdMap, meetingIdMap, ct);

                    // 6) DevInfoItem — FilePath 절대경로 rewrite (Copy 모드만).
                    var devInfoIdMap = new Dictionary<int, int>();
                    var (devInfoImported, devWarnings) = await ImportDevInfoAsync(
                        backupDb, sourceProjectId, newProject, devInfoIdMap, ct);
                    warnings.AddRange(devWarnings);

                    // 7) WorkLog — Unique(ProjectId, Date) 는 새 ProjectId 라 충돌 없음.
                    var workLogsImported = await ImportWorkLogsAsync(
                        backupDb, sourceProjectId, newProject.Id, ct);

                    // 8) ChangeLog — SourceIssue/SourceWbs FK 재매핑.
                    var changeLogIdMap = new Dictionary<int, int>();
                    var changeLogsImported = await ImportChangeLogsAsync(
                        backupDb, sourceProjectId, newProject.Id, issueIdMap, wbsIdMap, changeLogIdMap, ct);

                    // 9) IssueWbsLink — 양측 FK 재매핑, 한쪽이라도 매핑 실패면 skip.
                    var (linksImported, linkWarnings) = await ImportIssueWbsLinksAsync(
                        backupDb, sourceProjectId, issueIdMap, wbsIdMap, ct);
                    warnings.AddRange(linkWarnings);

                    // 9b) WBS ↔ 업무 정보 연결.
                    var wbsDevInfoLinksImported = await ImportWbsDevInfoLinksAsync(
                        backupDb, wbsIdMap, devInfoIdMap, ct);

                    // 9c) 결정 기록 + 연결 3종 — 대체 사슬(SupersedesId)은 2-pass.
                    var decisionsImported = await ImportDecisionsAsync(
                        backupDb, sourceProjectId, newProject.Id,
                        new ImportIdMaps(versionIdMap, wbsIdMap, issueIdMap, meetingIdMap, devInfoIdMap, changeLogIdMap, resourceIdMap), ct);

                    // 9d) 프로젝트에 속한 TODO (프로젝트 없는 TODO 는 백업 대상 아님).
                    var todosImported = await ImportTodosAsync(
                        backupDb, sourceProjectId, newProject.Id, resourceIdMap, ct);

                    // 10) 프로젝트 폴더 복사 (DB commit 전 — 파일 실패 시 DB 도 함께 롤백)
                    if (extract.ProjectFolderDir is not null)
                    {
                        CopyDirectoryContents(extract.ProjectFolderDir, folderPath);
                    }
                    else
                    {
                        warnings.Add("백업에 프로젝트 폴더가 포함되어 있지 않아 첨부 파일은 가져오지 않았습니다.");
                    }

                    // 11) 요약 ActivityLog 1행 (인터셉터 가드 중이라 자식 Create 는 안 쌓임)
                    db.ActivityLogs.Add(new ActivityLog
                    {
                        ProjectId = newProject.Id,
                        EntityType = "Project",
                        EntityId = newProject.Id,
                        EntityTitle = newProject.Name,
                        Action = ActivityAction.Create,
                        Actor = newProject.CreatedBy ?? string.Empty,
                        Timestamp = DateTime.UtcNow,
                        ChangesJson = null,
                    });
                    await db.SaveChangesAsync(ct);

                    await tx.CommitAsync(ct);

                    // commit 후 검색 인덱스 1회 rebuild (인터셉터 가드 중이라 자동 동기화 안 됨)
                    try { await search.RebuildAllAsync(db, ct); }
                    catch (Exception ex) { Console.Error.WriteLine("[import] search rebuild failed: " + ex.Message); }

                    return new ImportProjectResultDto(
                        newProject.Id, newProject.Name, newProject.FolderPath,
                        issuesImported, assigneeMatched, assigneeMissing,
                        wbsImported, versionsImported,
                        meetingsImported, devInfoImported,
                        workLogsImported, changeLogsImported, linksImported,
                        warnings,
                        decisionsImported, subtasksImported, dependenciesImported,
                        assignmentsImported, wbsDevInfoLinksImported, todosImported);
                }
                catch
                {
                    try { await tx.RollbackAsync(CancellationToken.None); } catch { }
                    if (createdFolder is not null) TryDeleteDirectory(createdFolder);
                    throw;
                }
            }
            finally
            {
                ImportContext.IsImporting = false;
            }
        }
        finally
        {
            TryDeleteDirectory(extract.TempRoot);
        }
    }

    // ---- import 헬퍼들 ----

    private record ZipExtract(string TempRoot, string BackupDbPath, string? ProjectFolderDir);

    // zip 을 임시 폴더에 풀고 (db 파일, 프로젝트 폴더 경로) 를 반환. db 가 없으면 null.
    private static async Task<ZipExtract?> ExtractZipToTempAsync(Stream zipStream, CancellationToken ct)
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "atlas-import-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempRoot);
        try
        {
            using var archive = new ZipArchive(zipStream, ZipArchiveMode.Read, leaveOpen: true);
            foreach (var entry in archive.Entries)
            {
                if (string.IsNullOrEmpty(entry.Name)) continue; // 디렉토리 entry skip
                var target = Path.GetFullPath(Path.Combine(tempRoot, entry.FullName));
                // zip-slip 방어
                if (!target.StartsWith(Path.GetFullPath(tempRoot) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    continue;
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                await using var ts = File.Create(target);
                await using var es = entry.Open();
                await es.CopyToAsync(ts, ct);
            }

            var backupDbPath = Path.Combine(tempRoot, "db", "projectmanager.db");
            if (!File.Exists(backupDbPath))
            {
                TryDeleteDirectory(tempRoot);
                return null;
            }

            // projectFolder/<one-folder>/ 내부를 잡는다. 폴더가 없으면 null.
            var projectFolderRoot = Path.Combine(tempRoot, "projectFolder");
            string? projectFolderDir = null;
            if (Directory.Exists(projectFolderRoot))
            {
                projectFolderDir = Directory.EnumerateDirectories(projectFolderRoot).FirstOrDefault();
            }

            return new ZipExtract(tempRoot, backupDbPath, projectFolderDir);
        }
        catch
        {
            TryDeleteDirectory(tempRoot);
            throw;
        }
    }

    // 백업 DB 가 더 옛 스키마면 임시 위치에서 Migrate 로 현재 스키마까지 끌어올림.
    // 실패하면 "지원되지 않는 백업 버전" 으로 통일된 예외.
    private static async Task EnsureBackupSchemaAsync(string backupDbPath, CancellationToken ct)
    {
        try
        {
            var opts = new DbContextOptionsBuilder<AppDbContext>()
                .UseSqlite($"Data Source={backupDbPath}")
                .Options;
            using var migrationDb = new AppDbContext(opts);
            await migrationDb.Database.MigrateAsync(ct);
        }
        catch (Exception ex)
        {
            throw new InvalidOperationException(
                "백업 DB 스키마를 현재 버전으로 끌어올리지 못했습니다. 백업이 더 신버전에서 만들어졌거나 손상되었을 수 있습니다.", ex);
        }
    }

    private static AppDbContext OpenBackupContext(string backupDbPath)
    {
        var opts = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite($"Data Source={backupDbPath}")
            .Options;
        return new AppDbContext(opts);
    }

    // 백업측 Resource.Id → 현재 DB Resource.Id 매핑. Email 매칭만 사용.
    // 매칭 실패면 dict 에 키 없음 (호출자는 null 로 처리).
    private async Task<(Dictionary<int, int> Map, List<string> Warnings)> BuildResourceMapAsync(
        AppDbContext backupDb, CancellationToken ct)
    {
        var warnings = new List<string>();
        var map = new Dictionary<int, int>();

        var currentResources = await db.Resources.AsNoTracking()
            .Select(r => new { r.Id, r.Email }).ToListAsync(ct);
        var currentByEmail = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        var duplicateEmails = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var r in currentResources)
        {
            var key = (r.Email ?? string.Empty).Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(key)) continue;
            if (currentByEmail.ContainsKey(key))
                duplicateEmails.Add(key);
            else
                currentByEmail[key] = r.Id;
        }
        foreach (var dup in duplicateEmails)
            warnings.Add($"현재 DB 에 동일 이메일을 가진 리소스가 둘 이상 있습니다 ('{dup}'). 첫 번째 행으로 매핑됩니다.");

        var backupResources = await backupDb.Resources.AsNoTracking()
            .Select(r => new { r.Id, r.Email }).ToListAsync(ct);
        foreach (var br in backupResources)
        {
            var key = (br.Email ?? string.Empty).Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(key)) continue;
            if (currentByEmail.TryGetValue(key, out var currentId))
                map[br.Id] = currentId;
        }
        return (map, warnings);
    }

    private async Task<(Project Project, string FolderPath)> CreateImportedProjectAsync(
        Project src, CancellationToken ct)
    {
        // 이름 충돌 시 timestamp suffix (사용자 식별 가능). 그래도 충돌이면 _2, _3.
        var newName = src.Name ?? string.Empty;
        if (await db.Projects.AsNoTracking().AnyAsync(p => p.Name == newName, ct))
        {
            var stamped = $"{src.Name} (가져옴 {DateTime.Now:yyyyMMdd_HHmmss})";
            var candidate = stamped;
            var n = 2;
            while (await db.Projects.AsNoTracking().AnyAsync(p => p.Name == candidate, ct))
            {
                candidate = $"{stamped}_{n++}";
                if (n > 100) throw new InvalidOperationException("프로젝트 이름 충돌이 100회 이상 발생했습니다.");
            }
            newName = candidate;
        }

        // 폴더는 PathResolver 가 같은 이름이면 같은 경로를 반환하므로 빈 폴더가 보장될 때까지 suffix.
        var folderName = newName;
        var folder = pathResolver.GetProjectFolder(folderName);
        var iter = 1;
        while (Directory.EnumerateFileSystemEntries(folder).Any())
        {
            folderName = $"{newName} ({iter++})";
            folder = pathResolver.GetProjectFolder(folderName);
            if (iter > 1000) throw new InvalidOperationException("프로젝트 폴더 충돌이 1000회 이상 발생했습니다.");
        }

        var newProject = new Project
        {
            Name = newName,
            Category = src.Category ?? string.Empty,
            Kind = src.Kind,
            Description = src.Description ?? string.Empty,
            Goal = src.Goal ?? string.Empty,
            Status = src.Status,
            StartDate = src.StartDate,
            EndDate = src.EndDate,
            Budget = src.Budget,
            Participants = src.Participants ?? string.Empty,
            Deliverables = src.Deliverables ?? string.Empty,
            RelatedLinks = src.RelatedLinks ?? string.Empty,
            FolderPath = folder,
            CompletedDate = src.CompletedDate,
            IssueCustomColumnsJson = src.IssueCustomColumnsJson ?? string.Empty,
            AutoGroupParents = src.AutoGroupParents,
            GitRepoPath = src.GitRepoPath ?? string.Empty,
        };
        db.Projects.Add(newProject);
        await db.SaveChangesAsync(ct);
        return (newProject, folder);
    }

    private async Task<int> ImportWbsVersionsAsync(
        AppDbContext backupDb, int srcProjectId, int newProjectId,
        Dictionary<int, int> versionIdMap, CancellationToken ct)
    {
        var srcVersions = await backupDb.WbsVersions.AsNoTracking()
            .Where(v => v.ProjectId == srcProjectId).ToListAsync(ct);
        if (srcVersions.Count == 0) return 0;
        var newVersions = srcVersions.Select(v => new WbsVersion
        {
            ProjectId = newProjectId,
            VersionName = v.VersionName ?? string.Empty,
            Description = v.Description ?? string.Empty,
            CreatedAt = v.CreatedAt,
            IsCurrent = v.IsCurrent,
        }).ToList();
        db.WbsVersions.AddRange(newVersions);
        await db.SaveChangesAsync(ct);
        for (var i = 0; i < srcVersions.Count; i++)
            versionIdMap[srcVersions[i].Id] = newVersions[i].Id;
        return newVersions.Count;
    }

    private async Task<int> ImportWbsItemsAsync(
        AppDbContext backupDb, int srcProjectId, int newProjectId,
        Dictionary<int, int> versionIdMap, Dictionary<int, int> wbsIdMap, CancellationToken ct)
    {
        var srcItems = await backupDb.WbsItems.AsNoTracking()
            .Where(w => w.ProjectId == srcProjectId).OrderBy(w => w.Id).ToListAsync(ct);
        if (srcItems.Count == 0) return 0;

        // 1-pass: ParentId=null 로 모두 insert, version 만 즉시 매핑.
        var newItems = srcItems.Select(w => new WbsItem
        {
            ProjectId = newProjectId,
            VersionId = w.VersionId.HasValue && versionIdMap.TryGetValue(w.VersionId.Value, out var nv) ? nv : null,
            ParentId = null,
            Name = w.Name ?? string.Empty,
            Assignee = w.Assignee ?? string.Empty,
            StartDate = w.StartDate,
            EndDate = w.EndDate,
            Status = w.Status,
            // 역할을 반드시 복사할 것 — 빠뜨리면 백업에서 가져온 그룹이 전부 Task 로 되살아나 전 지표를 오염시킨다.
            Kind = w.Kind,
            IsMilestone = w.IsMilestone,
            Importance = w.Importance,
            SortOrder = w.SortOrder,
            Notes = w.Notes ?? string.Empty,
            CompletedDate = w.CompletedDate,
            ActualStartDate = w.ActualStartDate,
            EstimateHours = w.EstimateHours,
            BaselineStart = w.BaselineStart,
            BaselineEnd = w.BaselineEnd,
        }).ToList();
        db.WbsItems.AddRange(newItems);
        await db.SaveChangesAsync(ct);
        for (var i = 0; i < srcItems.Count; i++)
            wbsIdMap[srcItems[i].Id] = newItems[i].Id;

        // 2-pass: ParentId 재매핑 (있는 것만).
        var hasParents = false;
        for (var i = 0; i < srcItems.Count; i++)
        {
            var srcParent = srcItems[i].ParentId;
            if (srcParent.HasValue && wbsIdMap.TryGetValue(srcParent.Value, out var newParentId))
            {
                newItems[i].ParentId = newParentId;
                hasParents = true;
            }
        }
        if (hasParents) await db.SaveChangesAsync(ct);
        return newItems.Count;
    }

    private async Task<(int Imported, int Matched, int Missing)> ImportIssuesAsync(
        AppDbContext backupDb, int srcProjectId, int newProjectId,
        Dictionary<int, int> resourceIdMap, Dictionary<int, int> issueIdMap, CancellationToken ct)
    {
        var srcIssues = await backupDb.Issues.AsNoTracking()
            .Where(i => i.ProjectId == srcProjectId).OrderBy(i => i.Id).ToListAsync(ct);
        if (srcIssues.Count == 0) return (0, 0, 0);

        var matched = 0;
        var missing = 0;
        var newIssues = srcIssues.Select(i =>
        {
            int? assignee = null;
            if (i.AssigneeResourceId.HasValue)
            {
                if (resourceIdMap.TryGetValue(i.AssigneeResourceId.Value, out var newId))
                {
                    assignee = newId;
                    matched++;
                }
                else
                {
                    missing++;
                }
            }
            return new Issue
            {
                ProjectId = newProjectId,
                Title = i.Title ?? string.Empty,
                Description = i.Description ?? string.Empty,
                Status = i.Status,
                Priority = i.Priority,
                AssigneeResourceId = assignee,
                DueDate = i.DueDate,
                OccurredOn = i.OccurredOn,
                ResolvedDate = i.ResolvedDate,
                Category = i.Category ?? string.Empty,
                CustomFieldsJson = i.CustomFieldsJson ?? string.Empty,
                // 프로젝트 안 이슈 번호(#N) — 새 프로젝트라 원래 번호를 그대로 써도 겹치지 않는다.
                // 0 으로 두면 다음 앱 시작의 백필 전까지 '#0' 으로 보인다.
                SequenceNumber = i.SequenceNumber,
                IsFavorite = i.IsFavorite,
            };
        }).ToList();
        db.Issues.AddRange(newIssues);
        await db.SaveChangesAsync(ct);
        for (var i = 0; i < srcIssues.Count; i++)
            issueIdMap[srcIssues[i].Id] = newIssues[i].Id;
        return (newIssues.Count, matched, missing);
    }

    private async Task<int> ImportMeetingsAsync(
        AppDbContext backupDb, int srcProjectId, Project newProject,
        Dictionary<int, int> issueIdMap, Dictionary<int, int> wbsIdMap, Dictionary<int, int> meetingIdMap,
        CancellationToken ct)
    {
        var srcMeetings = await backupDb.Meetings.AsNoTracking()
            .Where(m => m.ProjectId == srcProjectId).OrderBy(m => m.Id).ToListAsync(ct);
        if (srcMeetings.Count == 0) return 0;

        var meetingsDir = pathResolver.GetMeetingsFolder(newProject.FolderPath);
        var newMeetings = srcMeetings.Select(m =>
        {
            string? rewrittenPath = null;
            if (!string.IsNullOrEmpty(m.MarkdownPath))
            {
                var fileName = Path.GetFileName(m.MarkdownPath);
                if (!string.IsNullOrEmpty(fileName))
                {
                    var candidate = Path.Combine(meetingsDir, fileName);
                    // 파일 존재 확인은 폴더 복사 후 시점이 더 정확하지만, 폴더 복사가 같은 트랜잭션 안에서 일어나므로
                    // 여기서는 경로만 rewrite 하고 실제 존재 여부는 사용자가 열 때 확인.
                    rewrittenPath = candidate;
                }
            }
            return new Meeting
            {
                ProjectId = newProject.Id,
                Date = m.Date,
                StartTime = m.StartTime,
                EndTime = m.EndTime,
                Category = m.Category,
                Attendees = m.Attendees ?? string.Empty,
                Topic = m.Topic ?? string.Empty,
                Decisions = m.Decisions ?? string.Empty,
                Discussion = m.Discussion ?? string.Empty,
                ActionItems = RemapPromotedIds(m.ActionItems ?? string.Empty, issueIdMap, wbsIdMap),
                MarkdownPath = rewrittenPath,
                IsFavorite = m.IsFavorite,
            };
        }).ToList();
        db.Meetings.AddRange(newMeetings);
        await db.SaveChangesAsync(ct);
        for (var i = 0; i < srcMeetings.Count; i++)
            meetingIdMap[srcMeetings[i].Id] = newMeetings[i].Id;
        return newMeetings.Count;
    }

    /// <summary>
    /// 액션 아이템 JSON 배열의 <c>promotedIssueId</c>·<c>promotedWbsItemId</c> 를 새 ID 로 바꾼다.
    /// 가져온 프로젝트에 대응이 없으면(다른 프로젝트 항목이었거나 삭제됨) 키를 지운다 — 원래 DB 의 ID 를 그대로 두면
    /// 이 DB 의 엉뚱한 항목을 '승격됨'으로 가리킨다. JSON 이 아니면 원문 그대로.
    /// </summary>
    public static string RemapPromotedIds(string actionItemsJson, IReadOnlyDictionary<int, int> issueIdMap, IReadOnlyDictionary<int, int> wbsIdMap)
    {
        if (string.IsNullOrWhiteSpace(actionItemsJson)) return actionItemsJson;
        System.Text.Json.Nodes.JsonArray arr;
        try
        {
            if (System.Text.Json.Nodes.JsonNode.Parse(actionItemsJson) is not System.Text.Json.Nodes.JsonArray a) return actionItemsJson;
            arr = a;
        }
        catch (System.Text.Json.JsonException) { return actionItemsJson; }

        var changed = false;
        foreach (var node in arr)
        {
            if (node is not System.Text.Json.Nodes.JsonObject obj) continue;
            changed |= Remap(obj, "promotedIssueId", issueIdMap);
            changed |= Remap(obj, "promotedWbsItemId", wbsIdMap);
        }
        return changed ? arr.ToJsonString() : actionItemsJson;

        static bool Remap(System.Text.Json.Nodes.JsonObject obj, string key, IReadOnlyDictionary<int, int> map)
        {
            if (!obj.ContainsKey(key)) return false;
            if (obj[key] is System.Text.Json.Nodes.JsonValue v && v.TryGetValue<int>(out var old) && map.TryGetValue(old, out var now))
                obj[key] = now;
            else
                obj.Remove(key);
            return true;
        }
    }

    private async Task<(int Imported, List<string> Warnings)> ImportDevInfoAsync(
        AppDbContext backupDb, int srcProjectId, Project newProject, Dictionary<int, int> devInfoIdMap, CancellationToken ct)
    {
        var warnings = new List<string>();
        var srcItems = await backupDb.DevInfoItems.AsNoTracking()
            .Where(d => d.ProjectId == srcProjectId).OrderBy(d => d.Id).ToListAsync(ct);
        if (srcItems.Count == 0) return (0, warnings);

        var devFilesDir = pathResolver.GetDevFilesFolder(newProject.FolderPath);
        var refCount = 0;
        var newItems = srcItems.Select(d =>
        {
            var filePath = d.FilePath ?? string.Empty;
            if (d.Type == DevInfoType.File && !string.IsNullOrEmpty(filePath))
            {
                if (d.StorageMode == DevInfoStorageMode.Copy)
                {
                    var fileName = Path.GetFileName(filePath);
                    if (!string.IsNullOrEmpty(fileName))
                        filePath = Path.Combine(devFilesDir, fileName);
                }
                else
                {
                    refCount++;
                }
            }
            return new DevInfoItem
            {
                ProjectId = newProject.Id,
                Title = d.Title ?? string.Empty,
                Type = d.Type,
                StorageMode = d.StorageMode,
                Content = d.Content ?? string.Empty,
                FilePath = filePath,
                Url = d.Url ?? string.Empty,
                Tags = d.Tags ?? string.Empty,
                IsFavorite = d.IsFavorite,
            };
        }).ToList();
        db.DevInfoItems.AddRange(newItems);
        await db.SaveChangesAsync(ct);
        for (var i = 0; i < srcItems.Count; i++)
            devInfoIdMap[srcItems[i].Id] = newItems[i].Id;
        if (refCount > 0)
            warnings.Add($"업무 정보 {refCount} 건은 외부 경로 참조(Reference) 모드라 원본 머신의 경로를 그대로 유지합니다. 이 머신에서 파일이 없을 수 있습니다.");
        return (newItems.Count, warnings);
    }

    private async Task<int> ImportWorkLogsAsync(
        AppDbContext backupDb, int srcProjectId, int newProjectId, CancellationToken ct)
    {
        var srcLogs = await backupDb.WorkLogs.AsNoTracking()
            .Where(w => w.ProjectId == srcProjectId).OrderBy(w => w.Id).ToListAsync(ct);
        if (srcLogs.Count == 0) return 0;
        var newLogs = srcLogs.Select(w => new WorkLog
        {
            ProjectId = newProjectId,
            Date = w.Date,
            Done = w.Done ?? string.Empty,
            Plan = w.Plan ?? string.Empty,
            Issues = w.Issues ?? string.Empty,
        }).ToList();
        db.WorkLogs.AddRange(newLogs);
        await db.SaveChangesAsync(ct);
        return newLogs.Count;
    }

    private async Task<int> ImportChangeLogsAsync(
        AppDbContext backupDb, int srcProjectId, int newProjectId,
        Dictionary<int, int> issueIdMap, Dictionary<int, int> wbsIdMap, Dictionary<int, int> changeLogIdMap, CancellationToken ct)
    {
        var srcLogs = await backupDb.ChangeLogs.AsNoTracking()
            .Where(c => c.ProjectId == srcProjectId).OrderBy(c => c.Id).ToListAsync(ct);
        if (srcLogs.Count == 0) return 0;
        var newLogs = srcLogs.Select(c => new ChangeLog
        {
            ProjectId = newProjectId,
            Date = c.Date,
            Content = c.Content ?? string.Empty,
            Impact = c.Impact,
            RelatedDocLinks = c.RelatedDocLinks ?? string.Empty,
            SourceIssueId = c.SourceIssueId.HasValue && issueIdMap.TryGetValue(c.SourceIssueId.Value, out var ni) ? ni : null,
            SourceWbsItemId = c.SourceWbsItemId.HasValue && wbsIdMap.TryGetValue(c.SourceWbsItemId.Value, out var nw) ? nw : null,
            IsFavorite = c.IsFavorite,
        }).ToList();
        db.ChangeLogs.AddRange(newLogs);
        await db.SaveChangesAsync(ct);
        for (var i = 0; i < srcLogs.Count; i++)
            changeLogIdMap[srcLogs[i].Id] = newLogs[i].Id;
        return newLogs.Count;
    }

    private async Task<(int Imported, List<string> Warnings)> ImportIssueWbsLinksAsync(
        AppDbContext backupDb, int srcProjectId,
        Dictionary<int, int> issueIdMap, Dictionary<int, int> wbsIdMap, CancellationToken ct)
    {
        var warnings = new List<string>();
        // IssueWbsLink 자체에 ProjectId 가 없으므로 Issue.ProjectId 로 join.
        var srcLinks = await backupDb.IssueWbsLinks.AsNoTracking()
            .Include(l => l.Issue)
            .Where(l => l.Issue.ProjectId == srcProjectId)
            .ToListAsync(ct);
        if (srcLinks.Count == 0) return (0, warnings);

        var skipped = 0;
        var newLinks = new List<IssueWbsLink>(srcLinks.Count);
        foreach (var l in srcLinks)
        {
            if (!issueIdMap.TryGetValue(l.IssueId, out var newIssueId) ||
                !wbsIdMap.TryGetValue(l.WbsItemId, out var newWbsId))
            {
                skipped++;
                continue;
            }
            newLinks.Add(new IssueWbsLink
            {
                IssueId = newIssueId,
                WbsItemId = newWbsId,
                Type = l.Type,
            });
        }
        if (newLinks.Count > 0)
        {
            db.IssueWbsLinks.AddRange(newLinks);
            await db.SaveChangesAsync(ct);
        }
        if (skipped > 0)
            warnings.Add($"이슈-WBS 링크 {skipped} 건은 양쪽 매핑 실패로 가져오지 못했습니다.");
        return (newLinks.Count, warnings);
    }

    // 가져오기 중 원래 ID → 새 ID 대응표 묶음 (결정 기록처럼 여러 종류를 가리키는 엔티티용).
    private sealed record ImportIdMaps(
        Dictionary<int, int> Versions, Dictionary<int, int> Wbs, Dictionary<int, int> Issues,
        Dictionary<int, int> Meetings, Dictionary<int, int> DevInfo, Dictionary<int, int> ChangeLogs,
        Dictionary<int, int> Resources);

    private static int? MapId(int? id, Dictionary<int, int> map)
        => id is int v && map.TryGetValue(v, out var now) ? now : null;

    private async Task<int> ImportSubtasksAsync(
        AppDbContext backupDb, Dictionary<int, int> wbsIdMap, CancellationToken ct)
    {
        if (wbsIdMap.Count == 0) return 0;
        var srcIds = wbsIdMap.Keys.ToList();
        var src = await backupDb.WbsSubtasks.AsNoTracking()
            .Where(s => srcIds.Contains(s.WbsItemId)).OrderBy(s => s.Id).ToListAsync(ct);
        if (src.Count == 0) return 0;
        db.WbsSubtasks.AddRange(src.Select(s => new WbsSubtask
        {
            WbsItemId = wbsIdMap[s.WbsItemId],
            Title = s.Title ?? string.Empty,
            IsDone = s.IsDone,
            CompletedAt = s.CompletedAt,
            SortOrder = s.SortOrder,
        }));
        await db.SaveChangesAsync(ct);
        return src.Count;
    }

    private async Task<int> ImportDependenciesAsync(
        AppDbContext backupDb, Dictionary<int, int> wbsIdMap, CancellationToken ct)
    {
        if (wbsIdMap.Count == 0) return 0;
        var srcIds = wbsIdMap.Keys.ToList();
        var src = await backupDb.WbsDependencies.AsNoTracking()
            .Where(d => srcIds.Contains(d.PredecessorId) && srcIds.Contains(d.SuccessorId))
            .OrderBy(d => d.Id).ToListAsync(ct);
        if (src.Count == 0) return 0;
        db.WbsDependencies.AddRange(src.Select(d => new WbsDependency
        {
            PredecessorId = wbsIdMap[d.PredecessorId],
            SuccessorId = wbsIdMap[d.SuccessorId],
            Type = d.Type,
            LagDays = d.LagDays,
        }));
        await db.SaveChangesAsync(ct);
        return src.Count;
    }

    // 자원 배정 — 자원은 마스터 데이터라 가져오지 않고 Email 로 현재 DB 자원에 붙인다. 못 찾으면 건너뛰고 경고.
    private async Task<(int Imported, List<string> Warnings)> ImportAssignmentsAsync(
        AppDbContext backupDb, Dictionary<int, int> wbsIdMap, Dictionary<int, int> resourceIdMap, CancellationToken ct)
    {
        var warnings = new List<string>();
        if (wbsIdMap.Count == 0) return (0, warnings);
        var srcIds = wbsIdMap.Keys.ToList();
        var src = await backupDb.WbsAssignments.AsNoTracking()
            .Where(a => srcIds.Contains(a.WbsItemId)).OrderBy(a => a.Id).ToListAsync(ct);
        var mapped = src.Where(a => resourceIdMap.ContainsKey(a.ResourceId)).ToList();
        if (mapped.Count > 0)
        {
            db.WbsAssignments.AddRange(mapped.Select(a => new WbsAssignment
            {
                WbsItemId = wbsIdMap[a.WbsItemId],
                ResourceId = resourceIdMap[a.ResourceId],
                AllocationPercent = a.AllocationPercent,
            }));
            await db.SaveChangesAsync(ct);
        }
        var skipped = src.Count - mapped.Count;
        if (skipped > 0)
            warnings.Add($"자원 배정 {skipped} 건은 같은 이메일의 자원이 이 DB 에 없어 가져오지 못했습니다.");
        return (mapped.Count, warnings);
    }

    private async Task<int> ImportWbsDevInfoLinksAsync(
        AppDbContext backupDb, Dictionary<int, int> wbsIdMap, Dictionary<int, int> devInfoIdMap, CancellationToken ct)
    {
        if (wbsIdMap.Count == 0 || devInfoIdMap.Count == 0) return 0;
        var srcIds = wbsIdMap.Keys.ToList();
        var src = await backupDb.WbsDevInfoLinks.AsNoTracking()
            .Where(l => srcIds.Contains(l.WbsItemId)).OrderBy(l => l.Id).ToListAsync(ct);
        var mapped = src.Where(l => devInfoIdMap.ContainsKey(l.DevInfoItemId)).ToList();
        if (mapped.Count == 0) return 0;
        db.WbsDevInfoLinks.AddRange(mapped.Select(l => new WbsDevInfoLink
        {
            WbsItemId = wbsIdMap[l.WbsItemId],
            DevInfoItemId = devInfoIdMap[l.DevInfoItemId],
        }));
        await db.SaveChangesAsync(ct);
        return mapped.Count;
    }

    private async Task<int> ImportDecisionsAsync(
        AppDbContext backupDb, int srcProjectId, int newProjectId, ImportIdMaps maps, CancellationToken ct)
    {
        var src = await backupDb.Decisions.AsNoTracking()
            .Where(d => d.ProjectId == srcProjectId).OrderBy(d => d.Id).ToListAsync(ct);
        if (src.Count == 0) return 0;

        // 1-pass: 대체 사슬 없이 insert.
        var created = src.Select(d => new Decision
        {
            ProjectId = newProjectId,
            Title = d.Title ?? string.Empty,
            Type = d.Type,
            Status = d.Status,
            DecidedDate = d.DecidedDate,
            Content = d.Content ?? string.Empty,
            Background = d.Background ?? string.Empty,
            Alternatives = d.Alternatives ?? string.Empty,
            EvidenceLinks = d.EvidenceLinks ?? string.Empty,
            SourceMeetingId = MapId(d.SourceMeetingId, maps.Meetings),
            SourceText = d.SourceText ?? string.Empty,
            DeciderResourceId = MapId(d.DeciderResourceId, maps.Resources),
            DeciderName = d.DeciderName ?? string.Empty,
            Consulted = d.Consulted ?? string.Empty,
            Impact = d.Impact,
            ReviewCondition = d.ReviewCondition ?? string.Empty,
            ReviewDate = d.ReviewDate,
            WithdrawnReason = d.WithdrawnReason ?? string.Empty,
            WbsVersionId = MapId(d.WbsVersionId, maps.Versions),
            // 변경이력에서 옮긴 결정이면 그 출처 ID 도 새 ID 로 (대응이 없으면 키 제거).
            CustomFieldsJson = DecisionService.ChangeLogIdOf(d.CustomFieldsJson) is int cl
                ? DecisionService.WithChangeLogId(d.CustomFieldsJson, MapId(cl, maps.ChangeLogs))
                : d.CustomFieldsJson ?? string.Empty,
        }).ToList();
        db.Decisions.AddRange(created);
        await db.SaveChangesAsync(ct);
        var decisionIdMap = new Dictionary<int, int>();
        for (var i = 0; i < src.Count; i++) decisionIdMap[src[i].Id] = created[i].Id;

        // 2-pass: 대체 사슬.
        var chained = false;
        for (var i = 0; i < src.Count; i++)
        {
            if (MapId(src[i].SupersedesId, decisionIdMap) is int sup) { created[i].SupersedesId = sup; chained = true; }
        }
        if (chained) await db.SaveChangesAsync(ct);

        // 연결 3종 — 대상이 가져온 프로젝트에 없으면 건너뛴다.
        var srcIds = decisionIdMap.Keys.ToList();
        var wbsLinks = await backupDb.DecisionWbsLinks.AsNoTracking()
            .Where(l => srcIds.Contains(l.DecisionId)).OrderBy(l => l.Id).ToListAsync(ct);
        db.DecisionWbsLinks.AddRange(wbsLinks.Where(l => maps.Wbs.ContainsKey(l.WbsItemId))
            .Select(l => new DecisionWbsLink { DecisionId = decisionIdMap[l.DecisionId], WbsItemId = maps.Wbs[l.WbsItemId] }));
        var issueLinks = await backupDb.DecisionIssueLinks.AsNoTracking()
            .Where(l => srcIds.Contains(l.DecisionId)).OrderBy(l => l.Id).ToListAsync(ct);
        db.DecisionIssueLinks.AddRange(issueLinks.Where(l => maps.Issues.ContainsKey(l.IssueId))
            .Select(l => new DecisionIssueLink { DecisionId = decisionIdMap[l.DecisionId], IssueId = maps.Issues[l.IssueId] }));
        var devLinks = await backupDb.DecisionDevInfoLinks.AsNoTracking()
            .Where(l => srcIds.Contains(l.DecisionId)).OrderBy(l => l.Id).ToListAsync(ct);
        db.DecisionDevInfoLinks.AddRange(devLinks.Where(l => maps.DevInfo.ContainsKey(l.DevInfoItemId))
            .Select(l => new DecisionDevInfoLink { DecisionId = decisionIdMap[l.DecisionId], DevInfoItemId = maps.DevInfo[l.DevInfoItemId] }));
        await db.SaveChangesAsync(ct);
        return created.Count;
    }

    private async Task<int> ImportTodosAsync(
        AppDbContext backupDb, int srcProjectId, int newProjectId, Dictionary<int, int> resourceIdMap, CancellationToken ct)
    {
        var src = await backupDb.TodoItems.AsNoTracking()
            .Where(t => t.ProjectId == srcProjectId).OrderBy(t => t.Id).ToListAsync(ct);
        if (src.Count == 0) return 0;
        db.TodoItems.AddRange(src.Select(t => new TodoItem
        {
            ProjectId = newProjectId,
            Title = t.Title ?? string.Empty,
            Notes = t.Notes ?? string.Empty,
            AssigneeResourceId = MapId(t.AssigneeResourceId, resourceIdMap),
            DueDate = t.DueDate,
            Status = t.Status,
            CompletedDate = t.CompletedDate,
            Recurrence = t.Recurrence,
            RecurrenceInterval = t.RecurrenceInterval,
            SortOrder = t.SortOrder,
        }));
        await db.SaveChangesAsync(ct);
        return src.Count;
    }

    // 디렉토리 내용을 다른 디렉토리로 재귀 복사 (덮어쓰기).
    private static void CopyDirectoryContents(string source, string target)
    {
        foreach (var file in Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories))
        {
            var rel = Path.GetRelativePath(source, file);
            var dst = Path.Combine(target, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
            File.Copy(file, dst, overwrite: true);
        }
    }

    private static void TryDeleteDirectory(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, recursive: true); }
        catch { /* best-effort cleanup */ }
    }
}
