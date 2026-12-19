import type { WbsItem } from '../types';
import { wbsWeightOf } from './wbsWeight';

// 항목의 진행률(0~1). 표시 우선순위:
//   1) 서브태스크(경량 체크리스트)가 있으면 완료/전체 — 그 항목 자체의 진척이라 가장 구체적이다.
//   2) 자손이 있으면 서버가 계산한 rollupStatus/rollupProgress(자손 Task 의 가중 완료율).
//   3) 그 외 null(진행률 바 미표시).
//
// rollupProgress 는 트리 조회에서만 채워진다(단건·평면 조회는 undefined) → 그 경우 로컬 트리로 계산해 fallback.
// 백엔드 정의와 동일: 분모 = 자손 중 Kind==Task && !isMilestone && status != Suspended 의 가중치 합
// (wbsWeight — 공수 → 영업일 → 1, #6-2), 분자 = 그 중 Done 의 가중치 합.
// 중단(Suspended)은 종료지만 완료가 아니라 분모에서 뺀다 — 안 그러면 [완료+중단]만 남아도 100% 에 못 닿는다.
export function wbsProgressOf(item: WbsItem): number | null {
  const stTotal = item.subtaskTotal ?? 0;
  if (stTotal > 0) return Math.min(1, (item.subtaskDone ?? 0) / stTotal);

  if (item.rollupProgress != null) return item.rollupProgress;

  if ((item.children?.length ?? 0) > 0) return wbsTreeProgress(item.children ?? []);
  return null;
}

// 트리 전체(루트 목록)의 가중 완료율 0~1 — 프로젝트 대시보드 진척률. 작업이 없으면 null.
// 정의는 위 wbsProgressOf 의 자손 계산과 같다(그룹·마일스톤·중단 제외, 가중치 = wbsWeight).
export function wbsTreeProgress(roots: WbsItem[]): number | null {
  let total = 0, done = 0;
  const visit = (n: WbsItem) => {
    if (n.kind !== 'Group' && !n.isMilestone && n.status !== 'Suspended') {
      const w = wbsWeightOf(n, (n.children?.length ?? 0) > 0);
      total += w;
      if (n.status === 'Done') done += w;
    }
    n.children?.forEach(visit);
  };
  roots.forEach(visit);
  return total > 0 ? done / total : null;
}
