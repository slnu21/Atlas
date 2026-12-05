namespace ProjectManager.Core.Domain;

// 결정 상태(GitHub #7 5.2). 제안 → 확정 → (새 결정이 대체하면) 대체됨. 제안·확정에서 철회 가능.
// '유효한 결정' = Proposed·Accepted. 대체됨은 새 결정으로 대체할 때만 붙는다(직접 지정 금지).
public enum DecisionStatus { Proposed, Accepted, Superseded, Withdrawn }
