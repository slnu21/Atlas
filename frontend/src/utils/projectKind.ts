import type { Project, ProjectKind } from '../types';

// 프로젝트 유형(#6-5) 헬퍼 — 상시형은 진척률·지연·D-day 대신 주별 처리 건수로 본다.
export const isOngoing = (p: { kind?: ProjectKind } | null | undefined): boolean => p?.kind === 'Ongoing';

// 회고·진척 비교처럼 '끝이 있는 일'만 다루는 곳의 거르기.
export const scheduledOnly = <T extends Pick<Project, 'kind'>>(list: T[]): T[] => list.filter((p) => !isOngoing(p));

// 막대 높이(%) — 최댓값을 100으로. 0 인 주도 바닥에 보이게 최소 4%. 전부 0 이면 전부 4%.
export function sparkHeights(weekly: number[]): number[] {
  const max = Math.max(0, ...weekly);
  return weekly.map((v) => (max === 0 ? 4 : Math.max(4, Math.round((v / max) * 100))));
}

// 열린 일 증감 표시 — +3 / −2 / ±0. 빼기는 진짜 마이너스 기호.
export function signed(n: number): string {
  if (n > 0) return `+${n}`;
  if (n < 0) return `−${Math.abs(n)}`;
  return '±0';
}
