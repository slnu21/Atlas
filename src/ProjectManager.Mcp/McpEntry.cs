using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ModelContextProtocol.Server;
using ProjectManager.AppHost.Composition;
using ProjectManager.Core.Interfaces;
using ProjectManager.Infrastructure.Config;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Mcp;

/// <summary>
/// stdio MCP 서버 본체.
///
/// 진입점이 둘이다 — 단독 실행되는 <c>Atlas-Mcp.exe</c>(Program.cs), 그리고 MSIX 에서
/// <c>atlas-mcp</c> 별칭으로 불린 <c>Atlas-Cli.exe</c>(<c>ProjectManager.Cli.LaunchMode</c>).
/// 한 exe 가 두 별칭을 겸해야 MSIX 앱 목록 항목이 하나로 유지된다 → docs/pitfalls.md.
/// </summary>
public static class McpEntry
{
    public static async Task<int> RunAsync(string[] args)
    {
        // stdio 가 MCP 통신 통로 — stdout 오염 절대 금지 (Logging.ClearProviders + Console UTF-8).
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = Encoding.UTF8;

        // 데이터 폴더는 BootstrapConfig 가 자동 해석 (%LOCALAPPDATA%\Atlas\config.json 의 dataFolder
        // 또는 기본 %USERPROFILE%\Documents\ProjectManager). Atlas.exe / Atlas-Cli.exe 와 같은 위치 공유.
        var bootstrap = BootstrapConfig.Load();
        var pathResolver = new PathResolver(bootstrap.ResolveDataFolder());

        var builder = Host.CreateApplicationBuilder(args);
        builder.Logging.ClearProviders();

        // actor: env ATLAS_MCP_ACTOR > ATLAS_CLI_ACTOR > 기본 "claude-code-mcp".
        // CLI 의 "claude-code" 와 구분되어 활동 페이지 필터에서 진입로 분리 가능.
        var actor = Environment.GetEnvironmentVariable("ATLAS_MCP_ACTOR")
                    ?? Environment.GetEnvironmentVariable("ATLAS_CLI_ACTOR");
        if (string.IsNullOrWhiteSpace(actor)) actor = "claude-code-mcp";
        builder.Services.AddSingleton<IActorAccessor>(new FixedActorAccessor(actor));
        builder.Services.AddSingleton<IWorkLogScopeAccessor>(new FixedWorkLogScopeAccessor());

        // MCP 서버는 long-lived — ActivityLogCleanupService 활성화 (24h 주기 prune).
        builder.Services.AddAtlasServices(pathResolver, bootstrap, includeHostedServices: true);

        builder.Services
            .AddMcpServer()
            .WithStdioServerTransport()
            // **인자 없는 WithToolsFromAssembly() 를 쓰면 안 된다** — 그건 진입 어셈블리를 스캔한다.
            // Atlas-Cli.exe 로 들어온 경로에서는 진입 어셈블리가 Cli 라 도구가 조용히 0개가 된다.
            .WithToolsFromAssembly(typeof(McpEntry).Assembly);

        // 도구 묶음 — 기본은 핵심 25개만. ATLAS_MCP_TOOLSETS=all|묶음,... 로 더 켠다(McpToolsets).
        // 클라이언트가 도구 설명 전체를 대화마다 싣기 때문에 기본 노출을 줄인다. 모르는 묶음 이름은 stderr 로 알린다(stdout 은 프로토콜).
        var allowed = McpToolsets.Resolve(Environment.GetEnvironmentVariable(McpToolsets.EnvVar), out var unknownSets);
        if (unknownSets.Count > 0)
            Console.Error.WriteLine(
                $"[atlas-mcp] 알 수 없는 도구 묶음: {string.Join(", ", unknownSets)} — 사용 가능: core, {string.Join(", ", McpToolsets.Optional.Keys)}, all");

        // 읽기 전용 모드 — ATLAS_MCP_READONLY=1|true 면 ReadOnly 표시가 없는 도구(추가·수정·삭제)를 목록에서 뺀다.
        // 조회만 맡길 에이전트용. 도구마다 McpServerTool(ReadOnly/Destructive/...) 표시가 근거라, 새 도구에도 반드시 표시를 붙인다.
        var readOnly = McpReadOnlyMode.IsEnabled(Environment.GetEnvironmentVariable(McpReadOnlyMode.EnvVar));

        builder.Services.PostConfigure<McpServerOptions>(o =>
        {
            if (o.ToolCollection is not { } tools) return;
            foreach (var tool in tools.ToArray())
            {
                var outOfSet = allowed is not null && !allowed.Contains(tool.ProtocolTool.Name);
                var writes = readOnly && tool.ProtocolTool.Annotations?.ReadOnlyHint != true;
                if (outOfSet || writes) { tools.Remove(tool); continue; }
                // 남는 도구의 입력 스키마에서 뜻 없는 바이트(default:null 등)를 덜어 낸다 — McpSchemaSlimmer.
                tool.ProtocolTool.InputSchema = McpSchemaSlimmer.Slim(tool.ProtocolTool.InputSchema);
            }
        });

        using var app = builder.Build();
        using (var scope = app.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Database.Migrate();
            // WAL 보장 — Atlas.exe / Atlas-Cli.exe 와 같은 DB 동시 안전.
            db.Database.ExecuteSqlRaw("PRAGMA journal_mode=WAL;");
        }

        await app.RunAsync();
        return 0;
    }
}
