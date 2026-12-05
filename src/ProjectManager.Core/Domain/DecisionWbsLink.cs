namespace ProjectManager.Core.Domain;

// Decision ↔ WbsItem 다대다 — 영향받는 WBS 작업. 양쪽 삭제 시 연결만 사라진다(Cascade).
public class DecisionWbsLink
{
    public int Id { get; set; }
    public int DecisionId { get; set; }
    public int WbsItemId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Decision Decision { get; set; } = null!;
    public WbsItem WbsItem { get; set; } = null!;
}
