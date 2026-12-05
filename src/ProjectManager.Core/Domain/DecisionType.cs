namespace ProjectManager.Core.Domain;

// 결정 유형(GitHub #7 5.1). 1차는 고정 목록 + 기타. DB 에는 string 으로 저장(순서 변경 안전).
public enum DecisionType { Schedule, Scope, Technical, Resource, Cost, Baseline, Other }
