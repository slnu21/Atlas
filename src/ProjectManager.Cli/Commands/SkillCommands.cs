using System.CommandLine;
using ProjectManager.AppHost.ClaudeSetup;

namespace ProjectManager.Cli.Commands;

// Claude Code 스킬 + 커맨드 설치 — 실제 복사는 SkillInstaller(설정 화면의 '스킬 설치' 버튼과 공용).
internal static class SkillCommands
{
    public static Command Build(IServiceProvider services)
    {
        var cmd = new Command("skill", "Claude Code 스킬·커맨드 (atlas-cli/atlas-mcp 사용 가이드) 설치");
        cmd.AddCommand(BuildInstall());
        return cmd;
    }

    private static Command BuildInstall()
    {
        var fromOpt = new Option<string?>("--from", "스킬 소스 디렉토리 (생략 시 실행 파일 옆 동봉본 자동 탐색)");
        var forceOpt = new Option<bool>("--force", "기존 스킬 설치본을 지우고 새로 복사 (커맨드는 항상 파일 단위 덮어쓰기)");
        var c = new Command("install", "Atlas 스킬을 ~/.claude/skills/atlas, 커맨드를 ~/.claude/commands 에 설치/갱신") { fromOpt, forceOpt };
        c.SetHandler(ctx => HandlerHelpers.RunAsync(ctx, () =>
        {
            // --from > 실행파일 옆(배포본: 패키지 루트/포터블 exe 옆) > BaseDirectory·CWD 에서 walk-up(dev).
            var source = SkillInstaller.ResolveSource(ctx.ParseResult.GetValueForOption(fromOpt),
                AppContext.BaseDirectory, Directory.GetCurrentDirectory());
            if (source is null)
            {
                ctx.ExitCode = CliJson.WriteError("not_found",
                    "스킬 소스를 찾을 수 없습니다. 배포본(Atlas-Cli.exe) 옆 skills/atlas 가 없으면 --from <경로> 로 지정하세요.");
                return Task.CompletedTask;
            }

            var r = SkillInstaller.Install(source, SkillInstaller.DefaultClaudeDir(),
                ctx.ParseResult.GetValueForOption(forceOpt));
            CliJson.WriteSuccess(new
            {
                installed = true,
                source = r.Source,
                target = r.Target,
                files = r.Files,
                commandsInstalled = r.CommandFiles.Length,
                commandFiles = r.CommandFiles,
                commandsTarget = r.CommandsTarget,
            });
            return Task.CompletedTask;
        }));
        return c;
    }
}
