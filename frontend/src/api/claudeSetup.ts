import { api } from './client';

// 설정 › Claude Code 연동 — 스킬 설치·CLI 명령어 등록·MCP 등록 (백엔드 ClaudeSetupController).
export type SkillState = 'NotBundled' | 'NotInstalled' | 'Outdated' | 'Installed';

export interface ClaudeSetupStatus {
  // Microsoft Store 설치본 — atlas-cli·atlas-mcp 별칭이 이미 PATH 에 있다.
  packaged: boolean;
  claudePath: string | null;
  cliExe: string | null;
  cliReady: boolean;
  skill: SkillState;
  skillTarget: string;
  mcpCommand: string | null;
  mcpKnown: boolean;
  mcpRegistered: string | null;
  desktopSnippet: string | null;
}

const base = '/claude-setup';
const then = () => api.get<ClaudeSetupStatus>(base);

export const claudeSetupApi = {
  status: () => api.get<ClaudeSetupStatus>(base, { silent: true }),
  installSkill: () => api.post<ClaudeSetupStatus>(`${base}/skill`, {}),
  uninstallSkill: () => api.delete(`${base}/skill`).then(then),
  addCliPath: () => api.post<ClaudeSetupStatus>(`${base}/cli-path`, {}),
  removeCliPath: () => api.delete(`${base}/cli-path`).then(then),
  registerMcp: () => api.post<ClaudeSetupStatus>(`${base}/mcp`, {}),
  unregisterMcp: () => api.delete(`${base}/mcp`).then(then),
};
