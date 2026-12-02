// 테스트용 최소 픽스처 — 맵이 읽는 필드만 채운다.
import type { ChangeLog, DevInfoItem, Issue, WbsDependency, WbsItem } from '../../types';
import type { MapInput, MeetingRow } from './model';

let seq = 0;
export function w(id: number, name: string, extra: Partial<WbsItem> = {}, children: WbsItem[] = []): WbsItem {
  return {
    id, projectId: 1, name, assignee: '', status: 'Planned', kind: 'Task', isMilestone: false, importance: 2, notes: '',
    createdAt: '2026-09-01T00:00:00', updatedAt: '2026-09-01T00:00:00', sortOrder: seq++, children, ...extra,
  } as WbsItem;
}
export const g = (id: number, name: string, children: WbsItem[]) => w(id, name, { kind: 'Group' }, children);
export const issue = (id: number, title: string, status: Issue['status'] = 'Open', extra: Partial<Issue> = {}): Issue =>
  ({ id, projectId: 1, title, description: '', status, priority: 'Medium', createdAt: '2026-11-20T03:00:00', updatedAt: '2026-11-20T03:00:00', ...extra }) as Issue;
export const doc = (id: number, title: string): DevInfoItem =>
  ({ id, projectId: 1, title, type: 'Document', storageMode: 'Link', content: '', filePath: '', url: '', tags: '', createdAt: '2026-10-01T00:00:00', updatedAt: '2026-10-01T00:00:00' }) as unknown as DevInfoItem;
export const change = (id: number, content: string, extra: Partial<ChangeLog> = {}): ChangeLog =>
  ({ id, projectId: 1, date: '2026-11-24', content, impact: 'Medium', relatedDocLinks: '', createdBy: '', updatedBy: '', createdAt: '', updatedAt: '', ...extra }) as ChangeLog;
export const dep = (p: number, s: number): WbsDependency => ({ id: p * 1000 + s, predecessorId: p, successorId: s, type: 'FinishToStart', lagDays: 0 });

export function sampleInput(): MapInput {
  return {
    wbs: [
      g(1, '기획', [
        w(11, '요구사항', { status: 'Done', startDate: '2026-09-01', endDate: '2026-09-10', completedDate: '2026-09-09' }),
        w(12, '범위 정의', { status: 'Done', startDate: '2026-09-11', endDate: '2026-09-20', completedDate: '2026-09-21' }),
      ]),
      g(2, '구현', [
        w(21, 'API', { status: 'InProgress', startDate: '2026-11-01', endDate: '2026-11-20', actualStartDate: '2026-11-02' }),
        w(22, '화면', { status: 'Planned', startDate: '2026-11-21', endDate: '2026-12-20' }, [
          w(221, '목록 화면', { status: 'Planned', startDate: '2026-11-21', endDate: '2026-12-05' }),
        ]),
        g(23, '하위 묶음', [w(231, '알림', { status: 'Waiting', startDate: '2026-11-10', endDate: '2026-12-30', actualStartDate: '2026-11-10' })]),
      ]),
      w(3, '잡일', { status: 'Suspended' }),
    ],
    deps: [dep(11, 12), dep(12, 21), dep(21, 22), dep(999, 21)],
    issues: [issue(1, '페이징 불일치'), issue(2, '연결 없는 이슈'), issue(3, '해결된 이슈', 'Resolved', { resolvedDate: '2026-11-25' })],
    issueLinks: [{ issueId: 1, wbsItemId: 22, type: 'Blocks' }, { issueId: 3, wbsItemId: 21, type: 'RelatesTo' }],
    docs: [doc(1, 'API 계약'), doc(2, '외톨이 문서')],
    docLinks: [{ wbsItemId: 21, devInfoItemId: 1 }],
    changes: [change(1, '## 범위 축소\n자세한 내용', { sourceIssueId: 1 }), change(2, '독립 변경')],
    pulse: [
      { entityType: 'WbsItem', entityId: 21, timestamp: '2026-11-25T05:00:00' },
      { entityType: 'WbsItem', entityId: 231, timestamp: '2026-11-12T05:00:00' },
      { entityType: 'Issue', entityId: 1, timestamp: '2026-11-27T05:00:00Z' },
      { entityType: 'Meeting', entityId: 5, timestamp: '2026-11-27T05:00:00Z' },
    ],
    ungroupedName: '그룹 없음',
  };
}

export const meeting = (id: number, date: string, topic: string, actionItems: unknown[] = [], attendees = ''): MeetingRow =>
  ({ id, date, topic, attendees, actionItems: JSON.stringify(actionItems) });

/** sampleInput + 회의 3건: 완료 사이(9/15, 연결 없음) · 승격 연결(이슈 #1) · 길 끝 너머(12/10, 연결 없음). */
export function meetingInput(): MapInput {
  return {
    ...sampleInput(),
    meetings: [
      meeting(1, '2026-09-15T00:00:00', '범위 검토', [], JSON.stringify([{ org: '우리', members: ['김', '이'] }])),
      meeting(2, '2026-11-18', '페이징 논의', [{ id: 'a', content: 'x', assignee: '', deadline: '', promotedIssueId: 1 }]),
      meeting(3, '2026-12-10', '', []),
    ],
  };
}
