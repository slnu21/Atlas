namespace ProjectManager.Core.DTOs;

// 상시형 프로젝트(#6-5) 지표 — "얼마나 처리하고 있나".
// 처리 = 그 주에 완료된 작업 + 해결된 이슈. 열린 일 = 안 끝난 작업 + 미해결 이슈.
// Weekly 는 오래된 주 → 이번 주(마지막, 진행 중) 순. WeeklyAverage 는 이번 주를 뺀 완결 주 평균.
// OpenDelta = 지금 열린 일 − 이번 주 시작 시점 열린 일. AgedOpen = 30일 넘게 열린 일.
// Stalled = 열린 일이 있는데 최근 4주(이번 주 포함) 처리 0. LastDone = 마지막으로 처리한 날.
public record ProjectThroughputDto(
    int ProjectId, string ProjectName,
    int ThisWeek, int ThisWeekTasks, int ThisWeekIssues,
    IReadOnlyList<int> Weekly, double WeeklyAverage,
    int Open, int OpenDelta, int AgedOpen, bool Stalled, DateTime? LastDone);
