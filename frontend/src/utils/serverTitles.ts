// 서버가 한국어로 지어 저장·색인한 제목(검색 색인·활동 로그) 을 UI 언어로 바꿔 보여 준다.
// 저장된 값은 그대로 둔다(활동 로그는 기록이고, 검색 색인은 다시 만들어야 바뀐다) — 화면에서만 알아보고 바꾼다.
//   업무일지: 'YYYY-MM-DD 업무일지'  (SearchIndexer.FromWorkLog · ActivityIdentifier)
//   변경이력: '변경 #N'               (SearchIndexer.FromChangeLog — 내용이 빈 변경이력)
const WORKLOG_TITLE = /^(\d{4}-\d{2}-\d{2}) 업무일지$/;
const CHANGELOG_TITLE = /^변경 #(\d+)$/;

export interface ServerTitleLabels {
  worklog: (date: string) => string;
  changelog: (id: string) => string;
}

/** 알아본 형식이면 바꾼 제목, 아니면 null(원래 제목을 그대로 쓴다). title 은 <mark> 등 태그를 뺀 평문. */
export function localizeServerTitle(entityType: string, title: string, labels: ServerTitleLabels): string | null {
  if (entityType === 'WorkLog') {
    const m = WORKLOG_TITLE.exec(title.trim());
    return m ? labels.worklog(m[1]) : null;
  }
  if (entityType === 'ChangeLog') {
    const m = CHANGELOG_TITLE.exec(title.trim());
    return m ? labels.changelog(m[1]) : null;
  }
  return null;
}
