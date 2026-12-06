import { api, type RequestOptions } from './client';
import type { ChangeLog } from '../types';

// 역방향 카운트 — Issue/WBS 행 배지용.
export interface ChangeLogSourceCounts {
  byIssueId: Record<number, number>;
  byWbsItemId: Record<number, number>;
}

export const changeLogsApi = {
  getByProject: (projectId: number) =>
    api.get<ChangeLog[]>(`/projects/${projectId}/changelogs`),
  get: (projectId: number, id: number) =>
    api.get<ChangeLog>(`/projects/${projectId}/changelogs/${id}`),
  getSourceCounts: (projectId: number) =>
    api.get<ChangeLogSourceCounts>(`/projects/${projectId}/changelogs/source-counts`),
  create: (data: Omit<ChangeLog, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>) =>
    api.post<ChangeLog>(`/projects/${data.projectId}/changelogs`, data),
  update: (projectId: number, id: number, data: Partial<ChangeLog>, opts?: RequestOptions) =>
    api.put<ChangeLog>(`/projects/${projectId}/changelogs/${id}`, data, opts),
  delete: (projectId: number, id: number) =>
    api.delete(`/projects/${projectId}/changelogs/${id}`),
  /** 정리하기 — 여러 건을 그날 업무일지 '한 일'로. deleteOriginals 기본 true. */
  toWorkLog: (projectId: number, ids: number[], deleteOriginals = true) =>
    api.post<{ moved: number[]; skipped: number[]; dates: string[]; deletedOriginals: boolean }>(
      `/projects/${projectId}/changelogs/to-worklog`, { ids, deleteOriginals }),
  toggleFavorite: (projectId: number, id: number, favorite: boolean) =>
    api.patch<void>(`/projects/${projectId}/changelogs/${id}/favorite`, { favorite }),
};
