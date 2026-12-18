namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>~/.claude 에 깔린 Atlas 스킬·커맨드가 동봉본과 비교해 어떤 상태인가.</summary>
public enum SkillState
{
    /// <summary>동봉본(skills/atlas)을 못 찾음 — 설치 불가.</summary>
    NotBundled,
    /// <summary>~/.claude/skills/atlas/SKILL.md 가 없음.</summary>
    NotInstalled,
    /// <summary>설치돼 있으나 동봉본과 다른 파일이 있음(앱 업데이트 후 등).</summary>
    Outdated,
    /// <summary>동봉본과 같다.</summary>
    Installed,
}
