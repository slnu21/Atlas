namespace ProjectManager.Core.Domain;

// WbsItem 의 경량 체크리스트 항목(서브태스크). 중첩 WBS 작업(parentId/Children)과 별개로,
// 한 작업 안에서 TODO 식으로 세부 단계를 추가/완료한다. 진행률(완료/전체)은 목록 배지·간트 % 로 표시.
// IAuditable → ActivityLogInterceptor 가 추가/완료/삭제를 자동 캡처(ActivityIdentifier 에 등록돼 있어야 함). 부모 WBS 삭제 시 cascade.
// 완료하면 부모 작업 줄 아래로 업무일지에 "[완료] (세부) 제목" 이 쌓인다 — 세부 업무를 WBS 작업으로 따로 만들지 않아도
// 일지가 남도록(GitHub #6-1).
public class WbsSubtask : IAuditable
{
    public int Id { get; set; }
    public int WbsItemId { get; set; }
    public string Title { get; set; } = string.Empty;
    public bool IsDone { get; set; }
    // 완료 시각(실적). 완료 전환 시 자동 스탬프, 미완으로 되돌리면 비움.
    public DateTime? CompletedAt { get; set; }
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public string CreatedBy { get; set; } = string.Empty;
    public string UpdatedBy { get; set; } = string.Empty;

    public WbsItem WbsItem { get; set; } = null!;
}
