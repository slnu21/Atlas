namespace ProjectManager.Core.DTOs;

// 프로젝트를 완료(Done)로 바꿀 때 남은 미완 WBS 작업(그룹 제외, 완료·중단 아님)을 어떻게 할지.
// 지정하지 않고 완료로 바꾸면 거절된다(ProjectOpenWorkException) — 완료 프로젝트에 미완 작업이 조용히 남아
// 지연 지표에 계속 잡히던 문제(GitHub #6-4)를 막는다.
public enum OpenWorkAction
{
    // 그대로 둔다 — 상태 변경 없이 프로젝트만 완료. (완료 프로젝트의 작업은 주의 피드·위험 목록에서 빠진다)
    Keep,
    // 일괄 완료 — Status=Done, 실적 완료일은 비어 있으면 프로젝트 완료일.
    Complete,
    // 일괄 중단 — Status=Suspended(종료지만 완료 아님, 완료율 분모에서도 빠짐).
    Suspend,
}
