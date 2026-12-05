namespace ProjectManager.Core.Domain;

// 결정 기록(GitHub #7) — 무엇을 왜 정했고 어떻게 바뀌었나. 변경이력(ChangeLog)과 별개 엔티티이며
// 변경이력은 '이전 기록'으로 그대로 둔다. 1단계에서 이슈 5.1 의 칸을 모두 만든다 —
// SupersedesId(대체 사슬)·WbsVersionId(기준계획 스냅샷)는 2·3단계 기능이 쓰지만 마이그레이션을 다시 하지 않도록 지금 둔다.
public class Decision : IAuditable
{
    public int Id { get; set; }
    public int ProjectId { get; set; }
    public string Title { get; set; } = string.Empty;
    public DecisionType Type { get; set; } = DecisionType.Other;
    public DecisionStatus Status { get; set; } = DecisionStatus.Proposed;
    // 확정된 날. 제안 상태면 비어 있을 수 있다.
    public DateTime? DecidedDate { get; set; }
    // 마크다운 세 칸 — 결정 내용(필수) · 배경 · 버린 대안.
    public string Content { get; set; } = string.Empty;
    public string Background { get; set; } = string.Empty;
    public string Alternatives { get; set; } = string.Empty;
    // 근거 중 자유 링크(업무 정보 연결은 DecisionDevInfoLink).
    public string EvidenceLinks { get; set; } = string.Empty;
    // 출처 — 회의록 또는 자유 텍스트(둘 다 가능).
    public int? SourceMeetingId { get; set; }
    public string SourceText { get; set; } = string.Empty;
    // 결정자 — 자원에서 고르면 Id 와 그때 이름을 함께 남긴다(자원이 지워져도 이름은 보존). 자원 밖 사람은 이름만.
    public int? DeciderResourceId { get; set; }
    public string DeciderName { get; set; } = string.Empty;
    public string Consulted { get; set; } = string.Empty;
    public ImpactLevel Impact { get; set; } = ImpactLevel.Medium;
    public string ReviewCondition { get; set; } = string.Empty;
    public DateTime? ReviewDate { get; set; }
    public string WithdrawnReason { get; set; } = string.Empty;
    // 2단계: 이 결정이 대체한 이전 결정. 3단계: 기준계획 변경 결정의 WBS 스냅샷.
    public int? SupersedesId { get; set; }
    public int? WbsVersionId { get; set; }
    public string CustomFieldsJson { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    public string CreatedBy { get; set; } = string.Empty;
    public string UpdatedBy { get; set; } = string.Empty;

    public Project Project { get; set; } = null!;
    public Meeting? SourceMeeting { get; set; }
    public Resource? DeciderResource { get; set; }
    public Decision? Supersedes { get; set; }
    public WbsVersion? WbsVersion { get; set; }
    public ICollection<DecisionWbsLink> WbsLinks { get; set; } = new List<DecisionWbsLink>();
    public ICollection<DecisionIssueLink> IssueLinks { get; set; } = new List<DecisionIssueLink>();
    public ICollection<DecisionDevInfoLink> DevInfoLinks { get; set; } = new List<DecisionDevInfoLink>();
}
