namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>스킬 설치 결과 — CLI `skill install` 의 JSON 출력과 설정 화면이 같이 쓴다.</summary>
public record SkillInstallResult(
    string Source,
    string Target,
    int Files,
    string[] CommandFiles,
    string? CommandsTarget);
