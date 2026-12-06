/* eslint-disable react-refresh/only-export-components -- 진입 스크립트라 내보낼 것이 없다 */
// 간트 연결선 화면 확인용 — 백엔드·사용자 데이터 없이 GanttChart 를 가짜 WBS 로 띄운다.
// e2e/gantt.html 이 이 파일을 불러오고, e2e/gantt.mjs 가 스크린샷을 찍는다.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import '../src/index.css';
import '../src/i18n';
import { GanttChart } from '../src/pages/wbs/GanttChart';
import type { WbsDependency, WbsDependencyType, WbsItem, WbsStatus } from '../src/types';

let nextId = 1;
const base = { projectId: 1, assignee: '', importance: 2, notes: '', createdAt: '', updatedAt: '', kind: 'Task' as const };
function task(name: string, start: string, end: string, extra: Partial<WbsItem> = {}): WbsItem {
  const id = nextId++;
  return { ...base, id, name, startDate: start, endDate: end, status: 'Waiting' as WbsStatus, isMilestone: false, sortOrder: id, ...extra };
}

// 5개월짜리 프로젝트 — 하루 간격 연결이 화면상 몇 px 에 불과한, 예전 "목 꺾임"이 나던 조건.
const design = task('설계', '2026-01-05', '2026-01-23', { status: 'Done' });
const review = task('설계 검토', '2026-01-26', '2026-01-30', { status: 'Done' }); // FS 하루 간격(주말 건너)
const build = task('구현', '2026-02-02', '2026-04-10', { status: 'InProgress' }); // FS 하루 간격
const docs = task('문서화 (구현과 동시 시작 SS)', '2026-02-02', '2026-03-20');
const sameDay = task('같은 날 시작 (FS 겹침 → 우회)', '2026-04-10', '2026-04-24');
const qa = task('QA (구현과 동시 종료 FF)', '2026-03-16', '2026-04-10');
const ms = task('출시 승인', '2026-04-27', '2026-04-27', { isMilestone: true });
const release = task('출시', '2026-04-28', '2026-05-08');
const sf = task('운영 이관 (SF)', '2026-04-20', '2026-05-29');
const group: WbsItem = {
  ...task('그룹', '2026-01-05', '2026-05-29'),
  kind: 'Group',
  children: [design, review, build, docs, sameDay, qa, ms, release, sf],
};

let depId = 1;
const dep = (p: WbsItem, s: WbsItem, type: WbsDependencyType = 'FinishToStart'): WbsDependency => ({
  id: depId++, predecessorId: p.id, successorId: s.id, type, lagDays: 0,
});
const dependencies = [
  dep(design, review),
  dep(review, build),
  dep(build, docs, 'StartToStart'),
  dep(build, sameDay),
  dep(build, qa, 'FinishToFinish'),
  dep(qa, ms),
  dep(ms, release),
  dep(release, sf, 'StartToFinish'),
];

function Harness() {
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  return (
    <div style={{ padding: 16, width: 1400 }}>
      <GanttChart
        items={[group]}
        projectId={1}
        projectName="E2E 샘플"
        onDoubleClick={() => {}}
        onItemsChanged={() => {}}
        filterStatuses={new Set()}
        filterAssignees={new Set()}
        unassignedOnly={false}
        lateOnly={false}
        dependencies={dependencies}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
      />
    </div>
  );
}

// GanttChart 툴바에 설정 링크(<Link>)가 있어 라우터 안에서 띄운다.
createRoot(document.getElementById('root')!).render(<MemoryRouter><Harness /></MemoryRouter>);
