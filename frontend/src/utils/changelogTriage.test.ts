import { describe, expect, it } from 'vitest';
import { firstLine, guessChangeLog, summaryLine, weekdayDate, workLogLine } from './changelogTriage';
import type { ImpactLevel } from '../types';

const c = (content: string, impact: ImpactLevel = 'Low', src: { wbs?: number; issue?: number } = {}) =>
  ({ content, impact, sourceWbsItemId: src.wbs ?? null, sourceIssueId: src.issue ?? null });

describe('변경이력 추정', () => {
  it('커밋 머리말·출처·완료류 말은 작업 기록', () => {
    expect(guessChangeLog(c('feat: 카드번호 마스킹 추가', 'Low', { wbs: 1 }))).toEqual({ kind: 'work', reasons: ['prefix', 'source', 'workWord', 'short'] });
    expect(guessChangeLog(c('결제 화면 1차 구현 완료', 'Low', { wbs: 1 })).kind).toBe('work');
    expect(guessChangeLog(c('fix(pg): 콜백 타임아웃 30초', 'Low', { issue: 3 })).kind).toBe('work');
    expect(guessChangeLog(c('API 문서 업데이트')).kind).toBe('work');
  });
  it('영향 높음 + 전환류 말은 방향 전환', () => {
    expect(guessChangeLog(c('해외 카드 결제를 2차로 미루기로 고객과 합의 — 1차 범위 축소', 'High'))).toEqual({ kind: 'dir', reasons: ['impact', 'dirWord'] });
    expect(guessChangeLog(c('자체 결제 모듈 개발 중단, 외부 PG 연동으로 방향 전환', 'Critical')).kind).toBe('dir');
    // 전환류 말 + 영향 높음이면 출처가 있어도 방향 전환 쪽
    expect(guessChangeLog(c('인증 방식을 OAuth 로 변경하기로', 'High', { wbs: 2 })).kind).toBe('dir');
    expect(guessChangeLog(c('일정 2주 연기')).kind).toBe('dir');
  });
  it('영향만 높은 작업 기록은 방향 전환으로 보지 않는다', () => {
    expect(guessChangeLog(c('1.4 핫픽스 — 다크 모드 패널 톤 회귀 수정.', 'Critical')).kind).toBe('unk');
    expect(guessChangeLog(c('Modal 컴포넌트 추출 + 8 사이트 일괄 마이그', 'High')).kind).toBe('unk');
  });
  it('근거가 약하면 판단 필요', () => {
    expect(guessChangeLog(c('디자인 시안 v3 반영', 'Medium'))).toEqual({ kind: 'unk', reasons: [] });
    expect(guessChangeLog(c('일정 조정 검토', 'Medium')).kind).toBe('unk');
  });
  it('첫 줄은 제목(#) 줄을 건너뛴다', () => {
    expect(firstLine('## 변경 전\n\n실제 문장\n다음')).toBe('실제 문장');
    expect(firstLine('')).toBe('');
  });
});

describe('업무일지로 옮길 줄', () => {
  const issue = (t: string) => `이슈: ${t}`;
  it('머리말을 떼고 출처를 괄호로', () => {
    expect(workLogLine({ content: 'feat: 카드번호 마스킹', sourceWbsItemName: '결제 화면' }, issue)).toBe('- 카드번호 마스킹 (결제 화면)');
    expect(workLogLine({ content: 'fix(pg)!: 타임아웃 30초', sourceIssueTitle: '콜백 실패' }, issue)).toBe('- 타임아웃 30초 (이슈: 콜백 실패)');
    expect(workLogLine({ content: '## 변경 전\n요약: 요약 문장' }, issue)).toBe('- 요약 문장');
    expect(workLogLine({ content: '## 제목만' }, issue)).toBe('');
  });
  it('요약 줄 80자 cap', () => {
    expect(summaryLine('가'.repeat(90))).toHaveLength(81);
  });
  it('주말은 금요일 일지로', () => {
    expect(weekdayDate('2026-12-05')).toBe('2026-12-04');
    expect(weekdayDate('2026-12-06T00:00:00')).toBe('2026-12-04');
    expect(weekdayDate('2026-12-02')).toBe('2026-12-02');
  });
});
