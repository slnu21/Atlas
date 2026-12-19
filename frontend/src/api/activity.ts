import { api } from './client';
import type { ActivityAction, ActivityEntityType, ActivityLog } from '../types';
import type { RhythmSlot } from '../utils/workRhythm';

export interface ActivityPulse { entityType: string; entityId: number; timestamp: string }

// 전역 활동 피드 필터 (ActivityPage 사용). 모두 optional — 미지정 시 미적용.
export interface ActivityListFilter {
  projectId?: number | null;
  entityTypes?: ActivityEntityType[];
  actions?: ActivityAction[];
  actors?: string[];
  from?: string | null;  // 'yyyy-MM-dd'
  to?: string | null;    // 'yyyy-MM-dd'
  limit?: number;
  offset?: number;
}

function buildQuery(f: ActivityListFilter): string {
  const params = new URLSearchParams();
  if (f.projectId != null) params.set('projectId', String(f.projectId));
  if (f.entityTypes?.length) params.set('entityType', f.entityTypes.join(','));
  if (f.actions?.length) params.set('action', f.actions.join(','));
  if (f.actors?.length) params.set('actor', f.actors.join(','));
  if (f.from) params.set('from', f.from);
  if (f.to) params.set('to', f.to);
  params.set('limit', String(f.limit ?? 100));
  params.set('offset', String(f.offset ?? 0));
  return params.toString();
}

export const activityApi = {
  // 작업 리듬 — '사람 × 10분' 칸(UTC). 회고·대시보드 최근 4주 카드.
  getRhythm: (projectId: number, days = 400) =>
    api.get<RhythmSlot[]>(`/projects/${projectId}/activity/rhythm?days=${days}`),
  getByProject: (projectId: number, limit = 20) =>
    api.get<ActivityLog[]>(`/projects/${projectId}/activity?limit=${limit}`),
  // 전역 활동 피드 — /activity 페이지가 호출. limit 은 서버에서 1~200 으로 clamp.
  getAll: (filter: ActivityListFilter = {}) =>
    api.get<ActivityLog[]>(`/activity?${buildQuery(filter)}`),
  // 프로젝트 맵 — 항목별 활동 시각만(본문·diff 없음). 서브태스크 활동은 부모 작업(WbsItem)으로 접혀 온다.
  getPulse: (projectId: number, days = 180) =>
    api.get<ActivityPulse[]>(`/projects/${projectId}/activity/pulse?days=${days}`),
  // 액터 필터 dropdown 옵션 — 빈도순 distinct actors.
  getActors: () => api.get<string[]>(`/activity/actors`),
};
