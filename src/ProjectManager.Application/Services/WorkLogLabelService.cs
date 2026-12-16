using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using ProjectManager.Core.Domain;
using ProjectManager.Core.DTOs;
using ProjectManager.Infrastructure.Persistence;

namespace ProjectManager.Application.Services;

/// <summary>
/// 업무일지 자동 기록 문구 설정 — 서버 AppSetting(<see cref="Key"/>, JSON). 기록은 백엔드가 쓰고 CLI·MCP 의
/// 상태 변경도 기록하므로 프론트 localStorage 가 아니라 여기. 저장값이 없거나 깨졌으면 기본 한국어 문구.
/// </summary>
public class WorkLogLabelService(AppDbContext db)
{
    public const string Key = "worklog.labels";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<WorkLogLabelsDto> GetAsync()
    {
        var raw = await db.AppSettings.AsNoTracking().Where(x => x.Key == Key).Select(x => x.Value).FirstOrDefaultAsync();
        var parsed = Parse(raw);
        return new WorkLogLabelsDto(parsed ?? WorkLogLabels.Korean, parsed is null);
    }

    public async Task<WorkLogLabels> GetLabelsAsync() => (await GetAsync()).Labels;

    public async Task<WorkLogVocabulary> GetVocabularyAsync() => new(await GetLabelsAsync());

    /// <summary>검증 후 저장(앞뒤 공백 제거). 문제가 있으면 ArgumentException(컨트롤러가 400).</summary>
    public async Task<WorkLogLabelsDto> UpdateAsync(WorkLogLabels input)
    {
        if (input is null) throw new ArgumentException("문구가 없습니다.");
        if (WorkLogLabels.Validate(input) is { } error) throw new ArgumentException(error);
        var labels = input.Trimmed();
        var json = JsonSerializer.Serialize(labels, Json);
        var row = await db.AppSettings.FindAsync(Key);
        if (row is null) db.AppSettings.Add(new AppSetting { Key = Key, Value = json });
        else row.Value = json;
        await db.SaveChangesAsync();
        return new WorkLogLabelsDto(labels, false);
    }

    // 깨진 JSON·빠진 칸·허용 안 되는 문구는 저장값이 없는 것으로 본다(기본 문구로 계속 기록).
    internal static WorkLogLabels? Parse(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        try
        {
            var l = JsonSerializer.Deserialize<WorkLogLabels>(raw, Json);
            return l is not null && WorkLogLabels.Validate(l) is null ? l.Trimmed() : null;
        }
        catch (JsonException) { return null; }
    }
}
