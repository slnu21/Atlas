import { useCallback, useRef, useState } from 'react';
import { wbsApi } from '../../api/wbs';
import { issuesApi } from '../../api/issues';
import { devInfoApi } from '../../api/devinfo';
import { meetingsApi } from '../../api/meetings';
import { resourcesApi } from '../../api/resources';
import type { DecisionRefs } from './DecisionForm';

// 결정 작성 창에 필요한 목록 — 창을 처음 열 때 한 번 받는다(fail-soft: 못 받으면 빈 목록).
// 결정 기록·회의록·변경이력 화면이 같이 쓴다.
export function useDecisionRefs(pid: number) {
  const [refs, setRefs] = useState<DecisionRefs | null>(null);
  const started = useRef(false);
  const ensure = useCallback(() => {
    if (started.current) return;
    started.current = true;
    Promise.all([
      wbsApi.getByProject(pid).catch(() => []),
      issuesApi.getByProject(pid).catch(() => []),
      devInfoApi.getByProject(pid).catch(() => []),
      meetingsApi.getByProject(pid).catch(() => []),
      resourcesApi.getAll().catch(() => []),
    ]).then(([wbs, issues, devInfo, meetings, resources]) => setRefs({ wbs, issues, devInfo, meetings, resources }));
  }, [pid]);
  return { refs, ensure };
}
