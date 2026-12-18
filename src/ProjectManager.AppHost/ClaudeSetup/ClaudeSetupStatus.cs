namespace ProjectManager.AppHost.ClaudeSetup;

/// <summary>설정 › Claude Code 연동 화면이 그리는 현재 상태.</summary>
/// <param name="Packaged">Microsoft Store(MSIX) 설치본 — atlas-cli·atlas-mcp 별칭이 이미 PATH 에 있다.</param>
/// <param name="ClaudePath">찾은 Claude Code CLI 경로. 없으면 null(MCP 자동 등록 불가).</param>
/// <param name="CliExe">Atlas-Cli.exe 경로(비 Store). Store 는 null — 별칭 사용.</param>
/// <param name="CliReady">터미널에서 `atlas-cli` 로 부를 수 있는가(Store 별칭 또는 exe 폴더가 사용자 PATH 에 있음).</param>
/// <param name="Skill">스킬 설치 상태 — <see cref="SkillState"/> 이름.</param>
/// <param name="SkillTarget">스킬 설치 위치(~/.claude/skills/atlas).</param>
/// <param name="McpCommand">MCP 로 등록할 명령(Store=atlas-mcp, 그 외=Atlas-Mcp.exe 절대경로). 못 찾으면 null.</param>
/// <param name="McpKnown">~/.claude.json 을 읽어 등록 여부를 판정할 수 있었는가.</param>
/// <param name="McpRegistered">Claude Code 사용자 범위에 등록된 atlas 서버의 명령. 없으면 null.</param>
/// <param name="DesktopSnippet">Claude Desktop 설정에 붙여 넣을 JSON. McpCommand 가 없으면 null.</param>
public record ClaudeSetupStatus(
    bool Packaged,
    string? ClaudePath,
    string? CliExe,
    bool CliReady,
    string Skill,
    string SkillTarget,
    string? McpCommand,
    bool McpKnown,
    string? McpRegistered,
    string? DesktopSnippet);
