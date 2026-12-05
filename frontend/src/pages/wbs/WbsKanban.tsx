import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KanbanBoardView, type KanbanBacklog, type KanbanStatusColumn } from '../../components/kanban/KanbanBoardView';
import { issuesApi } from '../../api/issues';
import { issueWbsLinksApi } from '../../api/issueWbsLinks';
import { isTaskWbs } from '../../utils/wbsHelpers';
import { isBacklogCard, issueStats, wbsPaths, type IssueStat } from '../../utils/kanbanCard';
import type { KanbanItem, WbsItem, WbsStatus } from '../../types';

// 프로젝트 일정/WBS 칸반 — 통합 모니터링 칸반(KanbanBoardView) 재활용.
// 작업(Task)만 카드로. 상태축 5컬럼(예정·대기·진행·완료·중단) 1:1 매핑 + 맨 왼쪽 백로그(날짜 없는 열린 작업).
// 카드는 B 정보 카드: 상위 경로·중요도·세부 단계·공수에 연결 이슈 수·막힘까지(이슈 링크는 한 번 더 불러온다, 실패해도 보드는 뜬다).
const WBS_STATUS_ORDER: WbsStatus[] = ['Planned', 'Waiting', 'InProgress', 'Done', 'Suspended'];

// 그룹은 카드로 만들지 않는다(상태가 파생값이라 드래그로 바꿀 게 없다). 자식이 있어도 Task 면 카드로 낸다 —
// 그게 '상위 작업' 이다. 그룹이어도 그 아래로는 계속 내려가야 자손 작업을 놓치지 않는다.
function collectTasks(items: WbsItem[], out: WbsItem[] = []): WbsItem[] {
  for (const it of items) {
    if (isTaskWbs(it)) out.push(it);
    if (it.children?.length) collectTasks(it.children, out);
  }
  return out;
}

interface Props {
  projectId: number;
  items: WbsItem[];
  onMoveStatus: (id: number, status: WbsStatus) => Promise<void>;
  onSchedule: (id: number, status: WbsStatus, start: string, end: string) => Promise<void>;
  onOpen: (item: WbsItem) => void;
}

export function WbsKanban({ projectId, items, onMoveStatus, onSchedule, onOpen }: Props) {
  const { t } = useTranslation();
  const [stats, setStats] = useState<Map<number, IssueStat>>(new Map());

  useEffect(() => {
    let alive = true;
    Promise.all([issueWbsLinksApi.byProject(projectId), issuesApi.getByProject(projectId)])
      .then(([links, issues]) => { if (alive) setStats(issueStats(links, issues)); })
      .catch(() => { /* fail-soft — 이슈 표시만 빠진다 */ });
    return () => { alive = false; };
  }, [projectId, items]);

  const leaves = useMemo(() => collectTasks(items), [items]);
  const leafById = useMemo(() => new Map(leaves.map((l) => [l.id, l])), [leaves]);
  const paths = useMemo(() => wbsPaths(items), [items]);

  const cards: KanbanItem[] = useMemo(
    () => leaves.map((it) => {
      const st = stats.get(it.id);
      return {
        kind: 'wbs',
        id: it.id,
        projectId: it.projectId,
        projectName: '',
        title: it.name,
        status: it.status,
        isMilestone: it.isMilestone,
        priority: null,
        assignee: it.assignee || null,
        dueDate: it.endDate ? it.endDate.slice(0, 10) : null,
        startDate: it.startDate ? it.startDate.slice(0, 10) : null,
        path: paths.get(it.id),
        importance: it.importance,
        subtaskTotal: it.subtaskTotal,
        subtaskDone: it.subtaskDone,
        estimateHours: it.estimateHours,
        issueCount: st?.count,
        blocked: st?.blocked,
      };
    }),
    [leaves, paths, stats],
  );

  const statusColumns: KanbanStatusColumn[] = useMemo(
    () => WBS_STATUS_ORDER.map((s) => ({ id: s, label: t(`status:wbs.${s}`) })),
    [t],
  );

  const backlog: KanbanBacklog = useMemo(() => ({
    isBacklog: isBacklogCard,
    askDates: (s) => s !== 'Done' && s !== 'Suspended',
    onSchedule: (it, _col, newStatus, r) => onSchedule(it.id, newStatus as WbsStatus, r.start, r.end),
  }), [onSchedule]);

  return (
    <KanbanBoardView
      items={cards}
      statusColumns={statusColumns}
      itemStatusColumn={(it) => it.status}
      columnToStatus={(_it, col) => col}
      onMove={(it, _col, newStatus) => onMoveStatus(it.id, newStatus as WbsStatus)}
      onOpen={(it) => { const w = leafById.get(it.id); if (w) onOpen(w); }}
      groupDims={['status', 'assignee']}
      showKindFilter={false}
      showProjectTag={false}
      backlog={backlog}
    />
  );
}
