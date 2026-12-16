using ProjectManager.Core.Domain;

namespace ProjectManager.Core.DTOs;

/// <summary>업무일지 자동 기록 문구. IsDefault = 한 번도 저장한 적 없음(기본 한국어 문구로 동작 중).</summary>
public record WorkLogLabelsDto(WorkLogLabels Labels, bool IsDefault);
