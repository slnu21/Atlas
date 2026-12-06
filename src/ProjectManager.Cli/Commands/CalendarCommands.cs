using System.CommandLine;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Services;
using ProjectManager.Core.DTOs;

namespace ProjectManager.Cli.Commands;

// 근무 달력(5-3) — 앱 전체 하나. 영업일 계산(진척 가중치·용량·일정 재조정·템플릿 날짜)이 공휴일을 건너뛴다.
internal static class CalendarCommands
{
    public static Command Build(IServiceProvider services)
    {
        var cmd = new Command("calendar", "근무 달력 — 공휴일(대한민국 내장 2014~2050, 직접 추가, .ics 가져오기)");
        cmd.AddCommand(BuildShow(services));
        cmd.AddCommand(BuildSet(services));
        cmd.AddCommand(BuildList(services));
        cmd.AddCommand(BuildAdd(services));
        cmd.AddCommand(BuildRemove(services));
        cmd.AddCommand(BuildWorkday(services));
        cmd.AddCommand(BuildImport(services));
        return cmd;
    }

    private static Command BuildShow(IServiceProvider services)
    {
        var c = new Command("show", "설정 — holidays(on|off|ask) · country(KR|none) · 내장 연도 범위");
        c.SetHandler(ctx => HandlerHelpers.RunAsync(ctx, async () =>
            CliJson.WriteSuccess(await services.GetRequiredService<WorkCalendarService>().GetSettingsAsync())));
        return c;
    }

    private static Command BuildSet(IServiceProvider services)
    {
        var holOpt = new Option<string?>("--holidays", "on(공휴일 반영) | off(토·일만) — ask 는 '아직 안 정함'(계산은 off)").FromAmong("on", "off", "ask");
        var countryOpt = new Option<string?>("--country", "KR(대한민국 내장) | none(직접·가져온 날짜만)").FromAmong("KR", "none");
        var c = new Command("set", "설정 바꾸기 — 공휴일 반영을 켜면 진척 가중치·용량이 바뀐다") { holOpt, countryOpt };
        c.SetHandler(ctx => HandlerHelpers.RunAsync(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            CliJson.WriteSuccess(await services.GetRequiredService<WorkCalendarService>().UpdateSettingsAsync(
                new UpdateWorkCalendarSettingsDto(pr.GetValueForOption(holOpt), pr.GetValueForOption(countryOpt))));
        }));
        return c;
    }

    private static Command BuildList(IServiceProvider services)
    {
        var yearOpt = new Option<int?>("--year", "그해 목록(내장 평일 공휴일 + 사용자 항목, source·isWorkday). 생략 시 올해");
        var activeOpt = new Option<bool>("--active", "실제 계산에 쓰이는 쉬는 평일만(반영이 꺼져 있으면 빈 목록) — --from/--to 와 함께");
        var fromOpt = new Option<DateTime?>("--from", "--active 범위 시작 YYYY-MM-DD");
        var toOpt = new Option<DateTime?>("--to", "--active 범위 끝 YYYY-MM-DD");
        var c = new Command("list", "공휴일 목록") { yearOpt, activeOpt, fromOpt, toOpt };
        c.SetHandler(ctx => HandlerHelpers.RunAsync(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            var svc = services.GetRequiredService<WorkCalendarService>();
            if (pr.GetValueForOption(activeOpt))
                CliJson.WriteSuccess(await svc.GetHolidayDatesAsync(pr.GetValueForOption(fromOpt), pr.GetValueForOption(toOpt)));
            else
                CliJson.WriteSuccess(await svc.GetYearAsync(pr.GetValueForOption(yearOpt) ?? DateTime.Today.Year));
        }));
        return c;
    }

    private static Command BuildAdd(IServiceProvider services)
    {
        var dateOpt = new Option<DateTime>("--date", "YYYY-MM-DD") { IsRequired = true };
        var nameOpt = new Option<string>("--name", "이름 (예: 창립기념일, 임시공휴일)") { IsRequired = true };
        var c = new Command("add", "쉬는 날 직접 추가 — 회사 휴무일·임시공휴일·선거일") { dateOpt, nameOpt };
        c.SetHandler(ctx => HandlerHelpers.RunAsync(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            CliJson.WriteSuccess(await services.GetRequiredService<WorkCalendarService>().AddAsync(
                new AddCalendarDayDto(pr.GetValueForOption(dateOpt), pr.GetValueForOption(nameOpt)!)));
        }));
        return c;
    }

    private static Command BuildRemove(IServiceProvider services)
    {
        var idOpt = new Option<int>("--id", "사용자 항목 id (calendar list 의 id)") { IsRequired = true };
        var c = new Command("remove", "직접·가져온 항목 삭제") { idOpt };
        c.SetHandler(ctx => HandlerHelpers.RunAsync(ctx, async () =>
        {
            var id = ctx.ParseResult.GetValueForOption(idOpt);
            if (!await services.GetRequiredService<WorkCalendarService>().RemoveAsync(id))
            { ctx.ExitCode = CliJson.WriteError("not_found", $"달력 항목 {id} 없음"); return; }
            CliJson.WriteSuccess(new { deleted = true, id });
        }));
        return c;
    }

    private static Command BuildWorkday(IServiceProvider services)
    {
        var dateOpt = new Option<DateTime>("--date", "YYYY-MM-DD") { IsRequired = true };
        var undoOpt = new Option<bool>("--undo", "다시 쉬는 날로");
        var c = new Command("workday", "내장 공휴일을 근무일로(쉬지 않는 공휴일)") { dateOpt, undoOpt };
        c.SetHandler(ctx => HandlerHelpers.RunAsync(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            var date = pr.GetValueForOption(dateOpt);
            var workday = !pr.GetValueForOption(undoOpt);
            await services.GetRequiredService<WorkCalendarService>().SetWorkdayAsync(date, workday);
            CliJson.WriteSuccess(new { date = date.ToString("yyyy-MM-dd"), workday });
        }));
        return c;
    }

    private static Command BuildImport(IServiceProvider services)
    {
        var fileArg = new Argument<FileInfo>("file", ".ics 파일 경로");
        var c = new Command("import-ics", ".ics 의 일정을 쉬는 날로 가져오기 — 이미 있는 날짜는 건너뜀") { fileArg };
        c.SetHandler(ctx => HandlerHelpers.RunAsync(ctx, async () =>
        {
            var f = ctx.ParseResult.GetValueForArgument(fileArg);
            if (!f.Exists) { ctx.ExitCode = CliJson.WriteError("not_found", $"파일 없음: {f.FullName}"); return; }
            var content = await File.ReadAllTextAsync(f.FullName);
            CliJson.WriteSuccess(await services.GetRequiredService<WorkCalendarService>().ImportIcsAsync(content));
        }));
        return c;
    }
}
