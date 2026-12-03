// 프로젝트 맵 배지 아이콘 — LensScene·범례가 같이 쓴다(±4 상자 선 아이콘). 작업은 상태별, 그 밖은 종류별.
import type { BadgeState } from './lenses';
import type { MapNode } from './model';

export const BADGE_ICON: Partial<Record<string, string>> = {
  meeting: 'M-3.6,-2.6h7.2a.9,.9 0 0 1 .9,.9v3.4a.9,.9 0 0 1-.9,.9h-3.4l-2.2,1.8v-1.8h-1.6a.9,.9 0 0 1-.9-.9v-3.4a.9,.9 0 0 1 .9-.9Z',
  issue: 'M0,-3.4v3.6M0,2.6v.2',
  change: 'M-3,3v-2.2a2.2,2.2 0 0 1 2.2-2.2h4.2M1.4,-3.6l2,2.2-2,2.2',
  doc: 'M-1.6,-3.2l-2.6,3.2 2.6,3.2M1.6,-3.2l2.6,3.2-2.6,3.2',
  done: 'M-3,.2l2,2 3.8-4.2',
  over: 'M0,-3.6v3.6l2.6,1.8',
  blocked: 'M-3,0h6',
  wait: 'M-1.5,-2.6v5.2M1.5,-2.6v5.2',
  susp: 'M-2.6,2.6L2.6,-2.6',
};
export const iconKey = (n: MapNode, s: BadgeState) => (n.type === 'task' ? s : n.type);
