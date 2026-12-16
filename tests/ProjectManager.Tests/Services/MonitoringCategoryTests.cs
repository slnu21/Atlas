using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Tests.Support;

namespace ProjectManager.Tests.Services;

/// <summary>모니터링 카테고리 분포 — 빈 카테고리는 서버가 언어 문구를 박지 않고 빈 문자열로 내린다.</summary>
public sealed class MonitoringCategoryTests : IAsyncLifetime
{
    private readonly AtlasTestHost _h = new();
    public Task InitializeAsync() => Task.CompletedTask;
    public async Task DisposeAsync() => await _h.DisposeAsync();

    private Task<ProjectDto> CreateAsync(string name, string category) =>
        _h.Svc<ProjectService, ProjectDto>(s => s.CreateAsync(
            new CreateProjectDto(name, category, "", "", ProjectStatus.InProgress, null, null, null, "", "", "")));

    [Fact]
    public async Task 빈_카테고리는_빈_문자열로_합산되고_공백과_대소문자는_정규화된다()
    {
        await CreateAsync("a", "");
        await CreateAsync("b", "   ");
        await CreateAsync("c", "사업");
        await CreateAsync("d", " 사업 ");
        await CreateAsync("e", "Ops");
        await CreateAsync("f", "ops");

        var rows = await _h.Svc<MonitoringService, IReadOnlyList<CategoryCountDto>>(s => s.GetCategoryBreakdownAsync());

        Assert.Equal(3, rows.Count);
        Assert.Contains(rows, r => r.Category == "" && r.Count == 2);
        Assert.Contains(rows, r => r.Category == "사업" && r.Count == 2);
        Assert.Contains(rows, r => r.Category.Equals("ops", StringComparison.OrdinalIgnoreCase) && r.Count == 2);
        Assert.DoesNotContain(rows, r => r.Category == "미분류");
    }
}
