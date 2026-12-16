import { api } from './client';
import i18n from '../i18n';
import type { WbsTemplate, WbsTemplateSummary, WbsTemplateNode } from '../types';

export interface ApplyTemplatePayload {
  templateId?: number | null;
  builtinKey?: string | null;
  anchorDate?: string | null;
  versionId?: number | null;
  skipWeekends: boolean;
}

// 빌트인 템플릿은 서버가 한국어·영어를 함께 갖고 있다 — 지금 UI 언어로 받는다(커스텀 템플릿은 저장된 그대로).
const lang = () => encodeURIComponent(i18n.language || 'ko');

export const wbsTemplatesApi = {
  list: () => api.get<WbsTemplateSummary[]>(`/wbs-templates?lang=${lang()}`),
  get: (id: number) => api.get<WbsTemplate>(`/wbs-templates/${id}`),
  getBuiltin: (key: string) => api.get<WbsTemplate>(`/wbs-templates/builtin/${encodeURIComponent(key)}?lang=${lang()}`),
  create: (data: { name: string; description: string; category: string; nodes: WbsTemplateNode[] }) =>
    api.post<WbsTemplate>('/wbs-templates', data),
  update: (id: number, data: { name: string; description: string; category: string; nodes: WbsTemplateNode[]; updatedAt: string }) =>
    api.put<WbsTemplate>(`/wbs-templates/${id}`, data),
  delete: (id: number) => api.delete(`/wbs-templates/${id}`),
  fromProject: (data: { projectId: number; name: string; description: string; category: string; versionId?: number | null }) =>
    api.post<WbsTemplate>('/wbs-templates/from-project', data),
  apply: (projectId: number, data: ApplyTemplatePayload) =>
    api.post<{ createdCount: number }>(`/projects/${projectId}/wbs/apply-template`, { ...data, language: i18n.language || 'ko' }),
};
