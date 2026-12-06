using System.CommandLine;
using System.CommandLine.Invocation;
using Microsoft.Extensions.DependencyInjection;
using ProjectManager.Application.Output;
using ProjectManager.Application.Services;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;

namespace ProjectManager.Cli.Commands;

// 결정 기록(GitHub #7) — 무엇을 왜 정했고 어떻게 바뀌었나. 작업 완료 기록은 업무일지, 예전 기록은 changelog.
internal static class DecisionCommands
{
    public static Command Build(IServiceProvider services)
    {
        var cmd = new Command("decision", "결정 기록 = 무엇을 왜 정했나 (list/get/create/update/supersede/chain/withdraw/link/unlink/delete) — 한 일은 업무일지");
        cmd.AddCommand(BuildList(services));
        cmd.AddCommand(BuildGet(services));
        cmd.AddCommand(BuildCreate(services));
        cmd.AddCommand(BuildUpdate(services));
        cmd.AddCommand(BuildSupersede(services));
        cmd.AddCommand(BuildChain(services));
        cmd.AddCommand(BuildWithdraw(services));
        cmd.AddCommand(BuildLink(services, unlink: false));
        cmd.AddCommand(BuildLink(services, unlink: true));
        cmd.AddCommand(BuildDelete(services));
        return cmd;
    }

    // 본문 입력 — 파일/stdin('-') 우선, 없으면 인라인. BOM·앞뒤 공백 제거(ChangeLogCommands 와 같은 규칙).
    private static async Task<string?> ResolveTextAsync(string? filePath, string? inline)
    {
        if (!string.IsNullOrEmpty(filePath))
        {
            var raw = filePath == "-" ? await Console.In.ReadToEndAsync() : await File.ReadAllTextAsync(filePath);
            return raw.Trim('﻿', ' ', '\r', '\n', '\t');
        }
        return inline;
    }

    // 검증 오류는 스택 없이 code=invalid 로.
    private static Task Run(InvocationContext ctx, Func<Task> body) => HandlerHelpers.RunAsync(ctx, async () =>
    {
        try { await body(); }
        catch (DecisionValidationException ex) { ctx.ExitCode = CliJson.WriteError("invalid", ex.Message); }
    });

    private static Command BuildList(IServiceProvider services)
    {
        var projOpt = new Option<int>("--project", "프로젝트 ID") { IsRequired = true };
        var statusOpt = CliOptions.EnumList<DecisionStatus>("--status", "상태 (다중: Proposed,Accepted,Superseded,Withdrawn). 기본 = 유효한 것(Proposed,Accepted)");
        var allOpt = new Option<bool>("--all", "상태 상관없이 전부 (대체됨·철회 포함)");
        var typeOpt = CliOptions.EnumList<DecisionType>("--type", "유형 (다중: Schedule,Scope,Technical,Resource,Cost,Baseline,Other)");
        var impactOpt = CliOptions.EnumList<ImpactLevel>("--impact", "영향도 (다중: High,Critical)");
        var fromOpt = new Option<DateTime?>("--from", "결정일 >= YYYY-MM-DD");
        var toOpt = new Option<DateTime?>("--to", "결정일 <= YYYY-MM-DD");
        var wbsOpt = new Option<int?>("--wbs", "이 WBS 작업에 연결된 결정만");
        var issueOpt = new Option<int?>("--issue", "이 이슈에 연결된 결정만");
        var dueOpt = new Option<bool>("--review-due", "다시 검토할 날이 지난 결정만");
        var meetingOpt = new Option<int?>("--meeting", "이 회의록에서 나온(승격된) 결정만");
        var kwOpt = new Option<string?>("--keyword", "제목·내용·배경·대안 부분일치");
        var view = new ListViewOptions();
        var c = new Command("list", "프로젝트 결정 기록 조회 — 제안 중 먼저, 결정일 최신순")
        { projOpt, statusOpt, allOpt, typeOpt, impactOpt, fromOpt, toOpt, wbsOpt, issueOpt, dueOpt, meetingOpt, kwOpt };
        view.AddTo(c);
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            var st = pr.GetValueForOption(statusOpt);
            var types = pr.GetValueForOption(typeOpt);
            var impacts = pr.GetValueForOption(impactOpt);
            var filter = new DecisionListFilter(
                Statuses: pr.GetValueForOption(allOpt) ? null : st is { Length: > 0 } ? st : DecisionService.LiveStatuses,
                Types: types is { Length: > 0 } ? types : null,
                Impacts: impacts is { Length: > 0 } ? impacts : null,
                From: pr.GetValueForOption(fromOpt), To: pr.GetValueForOption(toOpt),
                WbsItemId: pr.GetValueForOption(wbsOpt), IssueId: pr.GetValueForOption(issueOpt),
                ReviewDue: pr.GetValueForOption(dueOpt), MeetingId: pr.GetValueForOption(meetingOpt), Keyword: pr.GetValueForOption(kwOpt));
            var list = await services.GetRequiredService<DecisionService>().GetByProjectAsync(pr.GetValueForOption(projOpt), filter);
            CliJson.WriteList(list, view.Read(pr, BriefPresets.Decision));
        }));
        return c;
    }

    private static Command BuildGet(IServiceProvider services)
    {
        var idOpt = new Option<int>("--id", "결정 ID") { IsRequired = true };
        var c = new Command("get", "결정 한 건 (연결된 작업·이슈·업무 정보 포함)") { idOpt };
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var id = ctx.ParseResult.GetValueForOption(idOpt);
            var dto = await services.GetRequiredService<DecisionService>().GetByIdAsync(id);
            if (dto is null) { ctx.ExitCode = CliJson.WriteError("not_found", $"Decision {id} 없음"); return; }
            CliJson.WriteSuccess(dto);
        }));
        return c;
    }

    // create/update 공용 옵션 묶음.
    private sealed class Fields
    {
        public readonly Option<string?> Title = new("--title", "무엇을 정했나 (한 줄)");
        public readonly Option<DecisionType?> Type = new("--type", "Schedule|Scope|Technical|Resource|Cost|Baseline|Other");
        public readonly Option<DecisionStatus?> Status = new("--status", "Proposed|Accepted (철회는 withdraw)");
        public readonly Option<DateTime?> Date = CliOptions.DateOrKeyword("--date", "결정일 YYYY-MM-DD|today (확정이면 필수)");
        public readonly Option<string?> Content = new("--content", "결정 내용 (markdown)");
        public readonly Option<string?> ContentFile = new("--content-file", "결정 내용을 파일/stdin('-') 에서. --content 보다 우선");
        public readonly Option<string?> Background = new("--background", "배경 — 왜 정해야 했나 (markdown)");
        public readonly Option<string?> BackgroundFile = new("--background-file", "배경을 파일/stdin('-') 에서");
        public readonly Option<string?> Alternatives = new("--alternatives", "버린 대안과 이유 (markdown)");
        public readonly Option<string?> AlternativesFile = new("--alternatives-file", "버린 대안을 파일/stdin('-') 에서");
        public readonly Option<string?> Evidence = new("--evidence-links", "근거 자유 링크");
        public readonly Option<int?> Meeting = new("--meeting", "출처 회의록 ID");
        public readonly Option<string?> Source = new("--source", "출처 자유 텍스트 (메일·면담·POC…)");
        public readonly Option<int?> DeciderResource = new("--decider-resource", "결정자 자원 ID");
        public readonly Option<string?> Decider = new("--decider", "결정자 이름 (자원에 없는 사람)");
        public readonly Option<string?> Consulted = new("--consulted", "협의한 사람");
        public readonly Option<ImpactLevel?> Impact = new("--impact", "Low|Medium(기본)|High|Critical");
        public readonly Option<string?> ReviewCondition = new("--review-condition", "다시 검토할 조건");
        public readonly Option<DateTime?> ReviewDate = CliOptions.DateOrKeyword("--review-date", "다시 검토할 날");
        public readonly Option<int[]?> Wbs = CliOptions.IntList("--wbs", "영향받는 WBS 작업 ID (쉼표/반복). update 에선 목록 전체 교체");
        public readonly Option<int[]?> Issues = CliOptions.IntList("--issue", "관련 이슈 ID (쉼표/반복). update 에선 목록 전체 교체");
        public readonly Option<int[]?> DevInfo = CliOptions.IntList("--devinfo", "근거 업무 정보 ID (쉼표/반복). update 에선 목록 전체 교체");

        public void AddTo(Command c)
        {
            foreach (var o in new Option[] { Title, Type, Status, Date, Content, ContentFile, Background, BackgroundFile,
                         Alternatives, AlternativesFile, Evidence, Meeting, Source, DeciderResource, Decider, Consulted,
                         Impact, ReviewCondition, ReviewDate, Wbs, Issues, DevInfo })
                c.AddOption(o);
        }
    }

    private static Command BuildCreate(IServiceProvider services)
    {
        var projOpt = new Option<int>("--project", "프로젝트 ID") { IsRequired = true };
        var f = new Fields();
        var c = new Command("create", "결정 기록 생성 — 필수: --title --type --content(또는 -file). --date 를 주면 기본 상태 Accepted, 없으면 Proposed") { projOpt };
        f.AddTo(c);
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            var date = pr.GetValueForOption(f.Date);
            var dto = new CreateDecisionDto(
                ProjectId: pr.GetValueForOption(projOpt),
                Title: pr.GetValueForOption(f.Title) ?? "",
                Type: pr.GetValueForOption(f.Type) ?? DecisionType.Other,
                Status: pr.GetValueForOption(f.Status) ?? (date is null ? DecisionStatus.Proposed : DecisionStatus.Accepted),
                DecidedDate: date,
                Content: await ResolveTextAsync(pr.GetValueForOption(f.ContentFile), pr.GetValueForOption(f.Content)) ?? "",
                Background: await ResolveTextAsync(pr.GetValueForOption(f.BackgroundFile), pr.GetValueForOption(f.Background)),
                Alternatives: await ResolveTextAsync(pr.GetValueForOption(f.AlternativesFile), pr.GetValueForOption(f.Alternatives)),
                EvidenceLinks: pr.GetValueForOption(f.Evidence),
                SourceMeetingId: pr.GetValueForOption(f.Meeting), SourceText: pr.GetValueForOption(f.Source),
                DeciderResourceId: pr.GetValueForOption(f.DeciderResource), DeciderName: pr.GetValueForOption(f.Decider),
                Consulted: pr.GetValueForOption(f.Consulted),
                Impact: pr.GetValueForOption(f.Impact) ?? ImpactLevel.Medium,
                ReviewCondition: pr.GetValueForOption(f.ReviewCondition), ReviewDate: pr.GetValueForOption(f.ReviewDate),
                WbsItemIds: pr.GetValueForOption(f.Wbs), IssueIds: pr.GetValueForOption(f.Issues), DevInfoItemIds: pr.GetValueForOption(f.DevInfo));
            CliJson.WriteSuccess(await services.GetRequiredService<DecisionService>().CreateAsync(dto));
        }));
        return c;
    }

    private static Command BuildUpdate(IServiceProvider services)
    {
        var idOpt = new Option<int>("--id", "결정 ID") { IsRequired = true };
        var f = new Fields();
        var c = new Command("update", "결정 부분 갱신 (지정한 옵션만). 확정된 결정은 오타 정도만 고치고, 내용이 바뀌면 새 결정으로") { idOpt };
        f.AddTo(c);
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            var id = pr.GetValueForOption(idOpt);
            var svc = services.GetRequiredService<DecisionService>();
            var e = await svc.GetByIdAsync(id);
            if (e is null) { ctx.ExitCode = CliJson.WriteError("not_found", $"Decision {id} 없음"); return; }
            var dto = new UpdateDecisionDto(
                Title: pr.GetValueForOption(f.Title) ?? e.Title,
                Type: pr.GetValueForOption(f.Type) ?? e.Type,
                Status: pr.GetValueForOption(f.Status) ?? e.Status,
                DecidedDate: pr.GetValueForOption(f.Date) ?? e.DecidedDate,
                Content: await ResolveTextAsync(pr.GetValueForOption(f.ContentFile), pr.GetValueForOption(f.Content)) ?? e.Content,
                Background: await ResolveTextAsync(pr.GetValueForOption(f.BackgroundFile), pr.GetValueForOption(f.Background)) ?? e.Background,
                Alternatives: await ResolveTextAsync(pr.GetValueForOption(f.AlternativesFile), pr.GetValueForOption(f.Alternatives)) ?? e.Alternatives,
                EvidenceLinks: pr.GetValueForOption(f.Evidence) ?? e.EvidenceLinks,
                SourceMeetingId: pr.GetValueForOption(f.Meeting) ?? e.SourceMeetingId,
                SourceText: pr.GetValueForOption(f.Source) ?? e.SourceText,
                DeciderResourceId: pr.GetValueForOption(f.DeciderResource) ?? e.DeciderResourceId,
                DeciderName: pr.GetValueForOption(f.Decider) ?? e.DeciderName,
                Consulted: pr.GetValueForOption(f.Consulted) ?? e.Consulted,
                Impact: pr.GetValueForOption(f.Impact) ?? e.Impact,
                ReviewCondition: pr.GetValueForOption(f.ReviewCondition) ?? e.ReviewCondition,
                ReviewDate: pr.GetValueForOption(f.ReviewDate) ?? e.ReviewDate,
                UpdatedAt: e.UpdatedAt,
                WbsItemIds: CliOptions.GivenList(pr, f.Wbs), IssueIds: CliOptions.GivenList(pr, f.Issues), DevInfoItemIds: CliOptions.GivenList(pr, f.DevInfo));
            var updated = await svc.UpdateAsync(id, dto);
            if (updated is null) { ctx.ExitCode = CliJson.WriteError("not_found", $"Decision {id} 없음"); return; }
            CliJson.WriteSuccess(updated);
        }));
        return c;
    }

    private static Command BuildSupersede(IServiceProvider services)
    {
        var idOpt = new Option<int>("--id", "대체할(이전) 결정 ID — 확정된 결정만") { IsRequired = true };
        var f = new Fields();
        var c = new Command("supersede", "확정된 결정을 새 결정으로 대체 — 내용이 바뀌면 update 대신 이것. 필수: --title --content. " +
            "기본 상태 Accepted(이전 결정 즉시 '대체됨', --date 없으면 오늘), Proposed 면 새 결정을 확정할 때 대체. " +
            "--type·--impact·--wbs/--issue/--devinfo 를 안 주면 이전 결정 것을 이어받음. --background 첫 줄 = '왜 바뀌었나'") { idOpt };
        f.AddTo(c);
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            var prevId = pr.GetValueForOption(idOpt);
            var svc = services.GetRequiredService<DecisionService>();
            var prev = await svc.GetByIdAsync(prevId);
            if (prev is null) { ctx.ExitCode = CliJson.WriteError("not_found", $"Decision {prevId} 없음"); return; }
            var status = pr.GetValueForOption(f.Status) ?? DecisionStatus.Accepted;
            var dto = new CreateDecisionDto(
                ProjectId: prev.ProjectId,
                Title: pr.GetValueForOption(f.Title) ?? "",
                Type: pr.GetValueForOption(f.Type) ?? prev.Type,
                Status: status,
                DecidedDate: pr.GetValueForOption(f.Date) ?? (status == DecisionStatus.Accepted ? DateTime.Today : null),
                Content: await ResolveTextAsync(pr.GetValueForOption(f.ContentFile), pr.GetValueForOption(f.Content)) ?? "",
                Background: await ResolveTextAsync(pr.GetValueForOption(f.BackgroundFile), pr.GetValueForOption(f.Background)),
                Alternatives: await ResolveTextAsync(pr.GetValueForOption(f.AlternativesFile), pr.GetValueForOption(f.Alternatives)),
                EvidenceLinks: pr.GetValueForOption(f.Evidence),
                SourceMeetingId: pr.GetValueForOption(f.Meeting), SourceText: pr.GetValueForOption(f.Source),
                DeciderResourceId: pr.GetValueForOption(f.DeciderResource), DeciderName: pr.GetValueForOption(f.Decider),
                Consulted: pr.GetValueForOption(f.Consulted),
                Impact: pr.GetValueForOption(f.Impact) ?? prev.Impact,
                ReviewCondition: pr.GetValueForOption(f.ReviewCondition), ReviewDate: pr.GetValueForOption(f.ReviewDate),
                WbsItemIds: CliOptions.GivenList(pr, f.Wbs) ?? prev.WbsItems.Select(x => x.Id).ToArray(),
                IssueIds: CliOptions.GivenList(pr, f.Issues) ?? prev.Issues.Select(x => x.Id).ToArray(),
                DevInfoItemIds: CliOptions.GivenList(pr, f.DevInfo) ?? prev.DevInfoItems.Select(x => x.Id).ToArray());
            CliJson.WriteSuccess(await svc.SupersedeAsync(prevId, dto));
        }));
        return c;
    }

    private static Command BuildChain(IServiceProvider services)
    {
        var idOpt = new Option<int>("--id", "결정 ID (사슬 중 아무거나)") { IsRequired = true };
        var c = new Command("chain", "대체 사슬 — 처음 결정부터 지금 결정까지 순서대로") { idOpt };
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var id = ctx.ParseResult.GetValueForOption(idOpt);
            var chain = await services.GetRequiredService<DecisionService>().GetChainAsync(id);
            if (chain is null) { ctx.ExitCode = CliJson.WriteError("not_found", $"Decision {id} 없음"); return; }
            CliJson.WriteSuccess(chain);
        }));
        return c;
    }

    private static Command BuildWithdraw(IServiceProvider services)
    {
        var idOpt = new Option<int>("--id", "결정 ID") { IsRequired = true };
        var reasonOpt = new Option<string?>("--reason", "철회 사유");
        var c = new Command("withdraw", "결정 철회 — 대체할 결정 없이 무효가 됐을 때 (제안·확정만)") { idOpt, reasonOpt };
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            var id = pr.GetValueForOption(idOpt);
            var dto = await services.GetRequiredService<DecisionService>().WithdrawAsync(id, pr.GetValueForOption(reasonOpt));
            if (dto is null) { ctx.ExitCode = CliJson.WriteError("not_found", $"Decision {id} 없음"); return; }
            CliJson.WriteSuccess(dto);
        }));
        return c;
    }

    private static Command BuildLink(IServiceProvider services, bool unlink)
    {
        var idOpt = new Option<int>("--id", "결정 ID") { IsRequired = true };
        var wbsOpt = CliOptions.IntList("--wbs", "WBS 작업 ID (쉼표/반복)");
        var issueOpt = CliOptions.IntList("--issue", "이슈 ID (쉼표/반복)");
        var devOpt = CliOptions.IntList("--devinfo", "업무 정보 ID (쉼표/반복)");
        var c = new Command(unlink ? "unlink" : "link",
            unlink ? "결정에서 작업·이슈·업무 정보 연결 해제" : "결정에 작업·이슈·업무 정보 연결 (같은 프로젝트만, 이미 있으면 그대로)")
        { idOpt, wbsOpt, issueOpt, devOpt };
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var pr = ctx.ParseResult;
            var id = pr.GetValueForOption(idOpt);
            var svc = services.GetRequiredService<DecisionService>();
            var targets = (pr.GetValueForOption(wbsOpt) ?? []).Select(t => (DecisionLinkKind.Wbs, t))
                .Concat((pr.GetValueForOption(issueOpt) ?? []).Select(t => (DecisionLinkKind.Issue, t)))
                .Concat((pr.GetValueForOption(devOpt) ?? []).Select(t => (DecisionLinkKind.DevInfo, t))).ToList();
            if (targets.Count == 0) { ctx.ExitCode = CliJson.WriteError("invalid", "--wbs·--issue·--devinfo 중 하나는 지정하세요."); return; }
            DecisionDto? dto = null;
            foreach (var (kind, t) in targets)
            {
                dto = unlink ? await svc.UnlinkAsync(id, kind, t) : await svc.LinkAsync(id, kind, t);
                if (dto is null) { ctx.ExitCode = CliJson.WriteError("not_found", $"Decision {id} 없음"); return; }
            }
            CliJson.WriteSuccess(dto);
        }));
        return c;
    }

    private static Command BuildDelete(IServiceProvider services)
    {
        var idOpt = new Option<int>("--id", "결정 ID") { IsRequired = true };
        var c = new Command("delete", "결정 삭제 (연결도 함께). 무효가 된 결정은 삭제 대신 withdraw 권장") { idOpt };
        c.SetHandler(ctx => Run(ctx, async () =>
        {
            var id = ctx.ParseResult.GetValueForOption(idOpt);
            if (!await services.GetRequiredService<DecisionService>().DeleteAsync(id))
            { ctx.ExitCode = CliJson.WriteError("not_found", $"Decision {id} 없음"); return; }
            CliJson.WriteSuccess(new { deleted = true, id });
        }));
        return c;
    }
}
