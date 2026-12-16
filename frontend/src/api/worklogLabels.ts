import { api } from './client';
import type { WorkLogLabels, WorkLogLabelsSettings } from '../types';

// 업무일지 자동 기록 문구(설정 › 업무일지) — 서버 AppSetting, 앱 전체 하나.
export const worklogLabelsApi = {
  get: (silent = false) => api.get<WorkLogLabelsSettings>('/settings/worklog-labels', { silent }),
  update: (labels: WorkLogLabels, silent = false) => api.put<WorkLogLabelsSettings>('/settings/worklog-labels', labels, { silent }),
};

/**
 * 첫 실행 기본값 — 문구를 한 번도 저장하지 않았고 UI 언어가 영어면 English 프리셋을 한 번 저장한다
 * (한국어 사용자는 그대로 = 기존 동작). 조용히(실패해도 토스트 없음 — 예: 이 기능이 없는 옛 서버에 Client 모드로 연결).
 */
let ensuring: Promise<boolean> | null = null; // 한 번만 — StrictMode(dev)가 시작 효과를 두 번 돌려도 요청은 1회
export function ensureWorkLogLabelsForLanguage(language: string, presets: { en: WorkLogLabels }): Promise<boolean> {
  if (!language.startsWith('en')) return Promise.resolve(false);
  ensuring ??= (async () => {
    try {
      const cur = await worklogLabelsApi.get(true);
      if (!cur.isDefault) return false;
      await worklogLabelsApi.update(presets.en, true);
      return true;
    } catch {
      return false;
    }
  })();
  return ensuring;
}
