using System.Collections;
using System.Reflection;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Infrastructure.Persistence;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>
/// 프로젝트 백업 zip → 가져오기 왕복. 모든 종류를 채운 프로젝트를 백업했다가 같은 DB 에 새 프로젝트로 가져와
/// 엔티티마다 값이 그대로인지, 연결(FK)이 원본이 아니라 가져온 쪽을 가리키는지 리플렉션으로 훑는다.
/// 새 엔티티·새 필드를 추가하고 가져오기를 잊으면 여기서 실패한다 — 그때는 <c>ProjectService.ImportProjectAsync</c> 를
/// 고치거나, 정말 옮기지 않을 것이면 아래 제외 목록에 사유와 함께 넣는다.
/// </summary>
public class ProjectImportRoundTripTests
{
    // 프로젝트에 속하지 않는 전역 데이터 — 가져오기 대상이 아니다.
    private static readonly HashSet<Type> GlobalTypes =
    [
        typeof(Resource), typeof(ResourceAvailability), typeof(WbsTemplate), typeof(ActivityLog),
        typeof(CalendarDay), typeof(AppSetting),
    ];

    // 어느 엔티티든 새로 찍히는 감사 필드.
    private static readonly HashSet<string> AuditProps = ["CreatedAt", "UpdatedAt", "CreatedBy", "UpdatedBy"];

    // 가져오면서 일부러 바뀌는 값 (아래 테스트가 따로 확인한다).
    private static readonly Dictionary<Type, string[]> Rewritten = new()
    {
        [typeof(Project)] = ["Name", "FolderPath"],                 // 같은 이름이 있으면 '(가져옴 …)', 폴더는 새로
        [typeof(Meeting)] = ["MarkdownPath", "ActionItems"],        // 새 폴더 경로 · 승격 ID 재매핑
        [typeof(DevInfoItem)] = ["FilePath"],                       // Copy 모드 파일은 새 폴더 경로
        [typeof(Decision)] = ["CustomFieldsJson"],                  // fromChangeLogId 재매핑
    };

    [Fact]
    public async Task Import_copies_every_project_scoped_entity_and_field()
    {
        await using var h = new AtlasTestHost();
        // 실제 앱처럼 WAL — 최근 변경이 .db-wal 에만 있어도 백업에 들어가야 한다.
        await h.With(async sp => { await sp.GetRequiredService<AppDbContext>().Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL;"); return 0; });

        var srcId = await h.CreateProjectAsync("왕복 원본");
        var seeded = await h.With(sp => SeedAsync(sp.GetRequiredService<AppDbContext>(), srcId));

        // 가져오기 전 각 테이블의 최대 Id — 이보다 큰 행이 가져온 것.
        var preMax = await h.With(sp => Task.FromResult(MaxIds(sp.GetRequiredService<AppDbContext>())));

        var backup = await h.Svc<ProjectService, (Stream Stream, string FileName)?>(s => s.CreateBackupAsync(srcId));
        Assert.NotNull(backup);
        var result = await h.Svc<ProjectService, ProjectManager.Core.DTOs.ImportProjectResultDto?>(s => s.ImportProjectAsync(backup!.Value.Stream, srcId));
        Assert.NotNull(result);
        Assert.Equal(2, result!.DecisionsImported);   // 대체 사슬 2건
        Assert.Equal(1, result.SubtasksImported);
        Assert.Equal(1, result.DependenciesImported);
        Assert.Equal(1, result.AssignmentsImported);
        Assert.Equal(1, result.WbsDevInfoLinksImported);
        Assert.Equal(1, result.TodosImported);

        await h.With(sp =>
        {
            var db = sp.GetRequiredService<AppDbContext>();
            var covered = db.Model.GetEntityTypes().Select(e => e.ClrType).Where(t => !GlobalTypes.Contains(t)).ToList();
            foreach (var t in covered)
            {
                var et = db.Model.FindEntityType(t)!;
                var rows = Rows(db, t);
                var src = t == typeof(Project)
                    ? rows.Where(r => IdOf(r) == srcId).ToList()
                    : rows.Where(r => IdOf(r) <= preMax[t]).ToList();
                var imported = t == typeof(Project)
                    ? rows.Where(r => IdOf(r) == result.NewProjectId).ToList()
                    : rows.Where(r => IdOf(r) > preMax[t]).ToList();

                Assert.True(src.Count > 0, $"{t.Name}: 시드에 행이 없다 — SeedAsync 에 이 엔티티를 채울 것");
                Assert.True(src.Count == imported.Count, $"{t.Name}: 원본 {src.Count}건인데 가져온 것은 {imported.Count}건 — ImportProjectAsync 가 이 엔티티를 옮기지 않는다");

                var fkProps = et.GetForeignKeys().SelectMany(f => f.Properties).Select(p => p.Name).ToHashSet();
                var skip = Rewritten.TryGetValue(t, out var rw) ? rw.ToHashSet() : [];
                foreach (var p in et.GetProperties())
                {
                    if (p.IsPrimaryKey() || fkProps.Contains(p.Name) || AuditProps.Contains(p.Name) || skip.Contains(p.Name) || p.PropertyInfo is null) continue;
                    for (var i = 0; i < src.Count; i++)
                    {
                        var a = p.PropertyInfo.GetValue(src[i]);
                        var b = p.PropertyInfo.GetValue(imported[i]);
                        Assert.True(Equals(a, b), $"{t.Name}.{p.Name}: 원본 '{a}' ≠ 가져온 값 '{b}' — ImportProjectAsync 에서 복사를 빠뜨렸다");
                    }
                }

                // 연결: 원본에 값이 있으면 가져온 쪽에도 있고, 원본 데이터가 아니라 가져온 행을 가리켜야 한다(자원은 같은 DB 라 그대로).
                foreach (var fk in et.GetForeignKeys())
                {
                    var prop = fk.Properties.Single().PropertyInfo!;
                    var principal = fk.PrincipalEntityType.ClrType;
                    for (var i = 0; i < src.Count; i++)
                    {
                        var a = (int?)prop.GetValue(src[i]);
                        var b = (int?)prop.GetValue(imported[i]);
                        Assert.True(a.HasValue == b.HasValue, $"{t.Name}.{prop.Name}: 원본 {a} → 가져온 값 {b} — 연결이 빠졌다");
                        if (b is not int v) continue;
                        if (principal == typeof(Resource)) Assert.Equal(a, b);
                        else if (principal == typeof(Project)) Assert.Equal(result.NewProjectId, v);
                        else Assert.True(v > preMax[principal], $"{t.Name}.{prop.Name}={v} 가 가져온 {principal.Name} 이 아니라 원본을 가리킨다");
                    }
                }
            }

            // JSON 안의 ID 들.
            var newIssue = db.Issues.AsNoTracking().Single(i => i.ProjectId == result.NewProjectId).Id;
            var newWbs = db.WbsItems.AsNoTracking().Where(w => w.ProjectId == result.NewProjectId).OrderBy(w => w.Id).Select(w => w.Id).ToList()[1];
            var action = (JsonArray)JsonNode.Parse(db.Meetings.AsNoTracking().Single(m => m.ProjectId == result.NewProjectId).ActionItems)!;
            Assert.Equal(newIssue, (int)action[0]!["promotedIssueId"]!);
            Assert.Equal(newWbs, (int)action[0]!["promotedWbsItemId"]!);
            Assert.False(((JsonObject)action[1]!).ContainsKey("promotedIssueId")); // 이 프로젝트에 없던 ID 는 지운다
            var newChangeLog = db.ChangeLogs.AsNoTracking().Single(c => c.ProjectId == result.NewProjectId).Id;
            var withSource = db.Decisions.AsNoTracking().Where(d => d.ProjectId == result.NewProjectId).AsEnumerable()
                .Single(d => DecisionService.ChangeLogIdOf(d.CustomFieldsJson) is not null);
            Assert.Equal(newChangeLog, DecisionService.ChangeLogIdOf(withSource.CustomFieldsJson));
            Assert.NotEqual(seeded.ChangeLogId, newChangeLog);
            return Task.FromResult(0);
        });
    }

    [Fact]
    public void RemapPromotedIds_maps_known_ids_and_drops_unknown_ones()
    {
        var json = """[{"text":"a","promotedIssueId":1,"promotedWbsItemId":9},{"text":"b"}]""";
        var outJson = ProjectService.RemapPromotedIds(json, new Dictionary<int, int> { [1] = 101 }, new Dictionary<int, int>());
        var arr = (JsonArray)JsonNode.Parse(outJson)!;
        Assert.Equal(101, (int)arr[0]!["promotedIssueId"]!);
        Assert.False(((JsonObject)arr[0]!).ContainsKey("promotedWbsItemId"));
        Assert.Equal("b", (string)arr[1]!["text"]!);
        // JSON 이 아니거나 승격 키가 없으면 원문 그대로.
        Assert.Equal("not json", ProjectService.RemapPromotedIds("not json", new Dictionary<int, int>(), new Dictionary<int, int>()));
        Assert.Equal("""[{"text":"x"}]""", ProjectService.RemapPromotedIds("""[{"text":"x"}]""", new Dictionary<int, int>(), new Dictionary<int, int>()));
    }

    private sealed record Seeded(int ChangeLogId);

    // 프로젝트에 속하는 모든 엔티티를 하나 이상, 모든 필드를 기본값이 아닌 값으로 채운다.
    private static async Task<Seeded> SeedAsync(AppDbContext db, int projectId)
    {
        var n = 0;
        var project = await db.Projects.SingleAsync(p => p.Id == projectId);
        Fill(db, project, ++n, "Name", "FolderPath");

        var res = Fill(db, new Resource(), ++n); res.Email = "roundtrip@example.test";
        db.Resources.Add(res);
        await db.SaveChangesAsync();

        var version = Fill(db, new WbsVersion { ProjectId = projectId }, ++n);
        db.WbsVersions.Add(version);
        await db.SaveChangesAsync();

        WbsItem Wbs(int? parent) => Fill(db, new WbsItem { ProjectId = projectId, VersionId = version.Id, ParentId = parent }, ++n);
        var group = Wbs(null); db.WbsItems.Add(group); await db.SaveChangesAsync();
        var a = Wbs(group.Id); var b = Wbs(group.Id);
        db.WbsItems.AddRange(a, b); await db.SaveChangesAsync();

        db.WbsSubtasks.Add(Fill(db, new WbsSubtask { WbsItemId = a.Id }, ++n));
        db.WbsDependencies.Add(Fill(db, new WbsDependency { PredecessorId = a.Id, SuccessorId = b.Id }, ++n));
        db.WbsAssignments.Add(Fill(db, new WbsAssignment { WbsItemId = a.Id, ResourceId = res.Id }, ++n));

        var issue = Fill(db, new Issue { ProjectId = projectId, AssigneeResourceId = res.Id }, ++n);
        db.Issues.Add(issue);
        await db.SaveChangesAsync();
        db.IssueWbsLinks.Add(Fill(db, new IssueWbsLink { IssueId = issue.Id, WbsItemId = a.Id }, ++n));

        var meeting = Fill(db, new Meeting { ProjectId = projectId }, ++n);
        meeting.Attendees = "[]"; meeting.Decisions = """["결정 문장"]""";
        meeting.ActionItems = $$"""[{"text":"승격됨","promotedIssueId":{{issue.Id}},"promotedWbsItemId":{{a.Id}}},{"text":"남의 것","promotedIssueId":999999}]""";
        var dev = Fill(db, new DevInfoItem { ProjectId = projectId }, ++n);
        var change = Fill(db, new ChangeLog { ProjectId = projectId, SourceIssueId = issue.Id, SourceWbsItemId = a.Id }, ++n);
        db.Meetings.Add(meeting); db.DevInfoItems.Add(dev); db.ChangeLogs.Add(change);
        db.WorkLogs.Add(Fill(db, new WorkLog { ProjectId = projectId }, ++n));
        db.TodoItems.Add(Fill(db, new TodoItem { ProjectId = projectId, AssigneeResourceId = res.Id }, ++n));
        await db.SaveChangesAsync();

        db.WbsDevInfoLinks.Add(Fill(db, new WbsDevInfoLink { WbsItemId = a.Id, DevInfoItemId = dev.Id }, ++n));

        Decision Dec() => Fill(db, new Decision
        {
            ProjectId = projectId, SourceMeetingId = meeting.Id, DeciderResourceId = res.Id, WbsVersionId = version.Id,
        }, ++n);
        var older = Dec();
        older.CustomFieldsJson = DecisionService.WithChangeLogId("", change.Id);
        db.Decisions.Add(older); await db.SaveChangesAsync();
        var newer = Dec(); newer.SupersedesId = older.Id; newer.CustomFieldsJson = "";
        db.Decisions.Add(newer); await db.SaveChangesAsync();
        db.DecisionWbsLinks.Add(Fill(db, new DecisionWbsLink { DecisionId = newer.Id, WbsItemId = a.Id }, ++n));
        db.DecisionIssueLinks.Add(Fill(db, new DecisionIssueLink { DecisionId = newer.Id, IssueId = issue.Id }, ++n));
        db.DecisionDevInfoLinks.Add(Fill(db, new DecisionDevInfoLink { DecisionId = newer.Id, DevInfoItemId = dev.Id }, ++n));
        await db.SaveChangesAsync();
        return new Seeded(change.Id);
    }

    /// <summary>매핑된 스칼라 속성(키·FK·감사 필드 제외)을 기본값이 아닌 값으로 채운다 — 새 필드도 자동으로 채워져 위 비교에 걸린다.</summary>
    private static T Fill<T>(AppDbContext db, T entity, int n, params string[] keep) where T : class
    {
        var et = db.Model.FindEntityType(typeof(T))!;
        var fk = et.GetForeignKeys().SelectMany(f => f.Properties).Select(p => p.Name).ToHashSet();
        foreach (var p in et.GetProperties())
        {
            if (p.IsPrimaryKey() || fk.Contains(p.Name) || AuditProps.Contains(p.Name) || keep.Contains(p.Name) || p.PropertyInfo is not { CanWrite: true } pi) continue;
            pi.SetValue(entity, Sample(Nullable.GetUnderlyingType(pi.PropertyType) ?? pi.PropertyType, p.Name, n));
        }
        return entity;
    }

    private static object Sample(Type t, string name, int n) =>
        t == typeof(string) ? $"{name}-{n}"
        : t == typeof(int) ? 3 + n
        : t == typeof(bool) ? true
        : t == typeof(double) ? 1.5 + n
        : t == typeof(decimal) ? 2.5m + n
        : t == typeof(DateTime) ? new DateTime(2026, 3, 1).AddDays(n)
        : t.IsEnum ? Enum.GetValues(t).Cast<object>().Last()
        : throw new NotSupportedException($"{name}: {t.Name} 의 시드 값을 정할 것");

    private static Dictionary<Type, int> MaxIds(AppDbContext db) =>
        db.Model.GetEntityTypes().ToDictionary(e => e.ClrType, e => Rows(db, e.ClrType).Select(IdOf).DefaultIfEmpty(0).Max());

    private static List<object> Rows(AppDbContext db, Type t)
    {
        var set = typeof(DbContext).GetMethod(nameof(DbContext.Set), Type.EmptyTypes)!.MakeGenericMethod(t).Invoke(db, null)!;
        var noTracking = typeof(EntityFrameworkQueryableExtensions).GetMethod(nameof(EntityFrameworkQueryableExtensions.AsNoTracking))!
            .MakeGenericMethod(t).Invoke(null, [set])!;
        return ((IEnumerable)noTracking).Cast<object>().OrderBy(IdOf).ToList();
    }

    private static int IdOf(object row) =>
        row.GetType().GetProperty("Id", BindingFlags.Public | BindingFlags.Instance) is { } p && p.GetValue(row) is int id ? id : 0;
}
