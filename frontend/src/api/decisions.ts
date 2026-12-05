import { api, type RequestOptions } from './client';
import type { Decision, DecisionInput, DecisionLinkKind } from '../types';

// 결정 기록(GitHub #7). 입력 규칙 위반은 400 { error } — client.ts 가 토스트로 보여 준다.
export const decisionsApi = {
  getByProject: (projectId: number) =>
    api.get<Decision[]>(`/projects/${projectId}/decisions`),
  byWbs: (wbsItemId: number) =>
    api.get<Decision[]>(`/decisions/by-wbs/${wbsItemId}`),
  byIssue: (issueId: number) =>
    api.get<Decision[]>(`/decisions/by-issue/${issueId}`),
  create: (projectId: number, data: DecisionInput) =>
    api.post<Decision>(`/projects/${projectId}/decisions`, { ...data, projectId }),
  update: (projectId: number, id: number, data: DecisionInput & { updatedAt: string }, opts?: RequestOptions) =>
    api.put<Decision>(`/projects/${projectId}/decisions/${id}`, data, opts),
  withdraw: (projectId: number, id: number, reason: string) =>
    api.post<Decision>(`/projects/${projectId}/decisions/${id}/withdraw`, { reason }),
  link: (projectId: number, id: number, kind: DecisionLinkKind, targetId: number) =>
    api.post<Decision>(`/projects/${projectId}/decisions/${id}/links`, { kind, targetId }),
  unlink: (projectId: number, id: number, kind: DecisionLinkKind, targetId: number) =>
    api.delete(`/projects/${projectId}/decisions/${id}/links/${kind}/${targetId}`),
  delete: (projectId: number, id: number) =>
    api.delete(`/projects/${projectId}/decisions/${id}`),
};
