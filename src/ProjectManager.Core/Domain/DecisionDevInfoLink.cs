namespace ProjectManager.Core.Domain;

// Decision ↔ DevInfoItem 다대다 — 근거 업무 정보(POC·자료·문서). 양쪽 삭제 시 연결만 사라진다(Cascade).
public class DecisionDevInfoLink
{
    public int Id { get; set; }
    public int DecisionId { get; set; }
    public int DevInfoItemId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Decision Decision { get; set; } = null!;
    public DevInfoItem DevInfoItem { get; set; } = null!;
}
