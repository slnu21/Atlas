namespace ProjectManager.Application.Services;

// 결정 기록 입력이 규칙에 어긋날 때 — REST 400, CLI error code invalid, MCP 도구 오류.
public class DecisionValidationException(string message) : Exception(message);
