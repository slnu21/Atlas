namespace ProjectManager.Core.Domain;

// 프로젝트 유형(#6-5). 문자열 저장. 기존 행은 Scheduled 로 채워져 도입 전 동작 그대로.
// Scheduled = 시작·끝이 있는 일(진척률·지연·D-day) / Ongoing = 끝없이 들어오는 일(주별 처리 건수·열린 일).
public enum ProjectKind { Scheduled, Ongoing }
