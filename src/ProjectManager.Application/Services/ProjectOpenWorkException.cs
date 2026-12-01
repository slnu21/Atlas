using ProjectManager.Core.DTOs;

namespace ProjectManager.Application.Services;

// 미완 작업이 남은 프로젝트를 처리 방법(OpenWorkAction) 없이 완료로 바꾸려 할 때.
// REST 는 409(code=open_work), CLI 는 error code open_work, MCP 는 도구 오류로 노출된다.
public class ProjectOpenWorkException(OpenWorkSummaryDto summary)
    : Exception($"미완료 작업 {summary.Count}건이 남아 있습니다. 처리 방법을 지정하세요 — Keep(그대로) | Complete(일괄 완료) | Suspend(일괄 중단).")
{
    public OpenWorkSummaryDto Summary { get; } = summary;
}
