import { CalendarDays, Code2, Coins, Flag, Layers, MoreHorizontal, Users, type LucideIcon } from 'lucide-react';
import type { DecisionType } from '../../types';

// 결정 유형 → 아이콘. 색이 아니라 모양으로 구분한다(색은 상태·영향도가 쓴다).
export const DECISION_TYPE_ICON: Record<DecisionType, LucideIcon> = {
  Schedule: CalendarDays,
  Scope: Layers,
  Technical: Code2,
  Resource: Users,
  Cost: Coins,
  Baseline: Flag,
  Other: MoreHorizontal,
};
