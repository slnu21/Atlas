namespace ProjectManager.Core.Domain;

// 처리 단위 하나(작업 또는 이슈). Opened = 등록일(로컬 날짜), Done = 완료/해결일(없으면 null).
// IsOpen = 지금 안 끝남. 닫혔는데 Done 이 없는 것(중단 작업, 해결일 없는 옛 이슈)은 처리에도 열린 일에도 안 잡힌다.
public readonly record struct WorkUnit(DateTime Opened, DateTime? Done, bool IsOpen, bool IsIssue);
