import { describe, expect, it } from 'vitest';
import { localizeServerTitle } from './serverTitles';

const en = { worklog: (d: string) => `${d} work log`, changelog: (id: string) => `Change #${id}` };

describe('localizeServerTitle', () => {
  it('업무일지·빈 변경이력의 서버 제목을 UI 언어로', () => {
    expect(localizeServerTitle('WorkLog', '2026-12-18 업무일지', en)).toBe('2026-12-18 work log');
    expect(localizeServerTitle('ChangeLog', '변경 #42', en)).toBe('Change #42');
  });
  it('형식이 다르거나 다른 종류면 null — 원래 제목을 쓴다', () => {
    expect(localizeServerTitle('ChangeLog', '로그인 화면 변경', en)).toBeNull();
    expect(localizeServerTitle('Issue', '2026-12-18 업무일지', en)).toBeNull();
    expect(localizeServerTitle('WorkLog', '2026-12-18 업무일지 메모', en)).toBeNull();
  });
});
