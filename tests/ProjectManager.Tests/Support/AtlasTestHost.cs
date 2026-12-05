using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ProjectManager.AppHost.Composition;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Core.Interfaces;
using ProjectManager.Infrastructure.Config;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Tests.Support;

/// <summary>
/// 실제 서비스 그래프(<c>AddAtlasServices</c>)를 임시 데이터 폴더의 SQLite 위에 띄운다.
/// 테스트마다 새 인스턴스(= 새 DB) — 사용자 데이터는 건드리지 않는다. 요청 단위처럼 호출마다 새 스코프를 쓴다.
/// </summary>
public sealed class AtlasTestHost : IAsyncDisposable
{
    private readonly string _folder;
    private readonly IHost _host;

    public AtlasTestHost()
    {
        _folder = Path.Combine(Path.GetTempPath(), "atlas-test-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(_folder);
        var b = Host.CreateApplicationBuilder();
        b.Logging.ClearProviders();
        b.Services.AddSingleton<IActorAccessor>(new FixedActorAccessor("test"));
        b.Services.AddSingleton<IWorkLogScopeAccessor>(new FixedWorkLogScopeAccessor());
        b.Services.AddAtlasServices(new PathResolver(_folder), new BootstrapConfig(), includeHostedServices: false);
        _host = b.Build();
        using var s = _host.Services.CreateScope();
        s.ServiceProvider.GetRequiredService<AppDbContext>().Database.Migrate();
    }

    /// <summary>새 스코프(새 DbContext)에서 실행.</summary>
    public async Task<T> With<T>(Func<IServiceProvider, Task<T>> f)
    {
        using var s = _host.Services.CreateScope();
        return await f(s.ServiceProvider);
    }

    public Task<T> Svc<TService, T>(Func<TService, Task<T>> f) where TService : notnull
        => With(sp => f(sp.GetRequiredService<TService>()));

    public async Task<int> CreateProjectAsync(string name, DateTime? start = null, DateTime? end = null)
        => (await Svc<ProjectService, ProjectDto>(s => s.CreateAsync(
            new CreateProjectDto(name, "", "", "", ProjectStatus.InProgress, start, end, null, "", "", "")))).Id;

    public ValueTask DisposeAsync()
    {
        _host.Dispose();
        SqliteConnection.ClearAllPools();
        try { Directory.Delete(_folder, true); } catch (IOException) { /* WAL 잠금이면 남긴다 */ }
        return ValueTask.CompletedTask;
    }
}
