namespace ProjectManager.Core.Domain;

// Decision ↔ Issue 다대다 — 계기가 됐거나 영향받는 이슈. 양쪽 삭제 시 연결만 사라진다(Cascade).
public class DecisionIssueLink
{
    public int Id { get; set; }
    public int DecisionId { get; set; }
    public int IssueId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Decision Decision { get; set; } = null!;
    public Issue Issue { get; set; } = null!;
}
