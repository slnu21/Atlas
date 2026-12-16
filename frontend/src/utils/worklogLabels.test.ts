import { describe, expect, it } from 'vitest';
import { WORKLOG_PRESETS, detectPreset, labelError, labelErrors, previewLines, trimLabels } from './worklogLabels';

describe('labelError', () => {
  it.each([
    ['완료', null],
    ['  Done  ', null],
    ['', 'empty'],
    ['   ', 'empty'],
    ['[완료]', 'brackets'],
    ['끝(남)', 'brackets'],
    ['줄\n바꿈', 'brackets'],
    ['123456789012345678901', 'tooLong'],
    ['12345678901234567890', null],
  ])('%j → %s', (v, expected) => {
    expect(labelError(v)).toBe(expected);
  });
});

describe('labelErrors', () => {
  it('프리셋은 문제 없음', () => {
    expect(labelErrors(WORKLOG_PRESETS.ko)).toEqual({});
    expect(labelErrors(WORKLOG_PRESETS.en)).toEqual({});
  });
  it('문제가 있는 칸만', () => {
    expect(labelErrors({ ...WORKLOG_PRESETS.ko, task: '', todo: '(x)' })).toEqual({ task: 'empty', todo: 'brackets' });
  });
});

describe('detectPreset', () => {
  it('프리셋과 같으면 그 이름(공백 무시)', () => {
    expect(detectPreset(WORKLOG_PRESETS.ko)).toBe('ko');
    expect(detectPreset({ ...WORKLOG_PRESETS.en, completed: ' Done ' })).toBe('en');
  });
  it('한 칸이라도 다르면 custom', () => {
    expect(detectPreset({ ...WORKLOG_PRESETS.ko, completed: '끝' })).toBe('custom');
  });
});

describe('trimLabels / previewLines', () => {
  it('앞뒤 공백을 걷는다', () => {
    expect(trimLabels({ ...WORKLOG_PRESETS.en, task: '  Task ' }).task).toBe('Task');
  });
  it('서버가 쓰는 모양과 같은 줄', () => {
    const lines = previewLines(WORKLOG_PRESETS.en, { parent: 'Build', task: 'Sign-in', subtask: 'Button', task2: 'Search', issue: 'Slow', who: 'Jun', who2: 'Mina', date: '2026-12-17' });
    expect(lines[1]).toBe('  - [Done] (Task) Sign-in - Jun, 2026-12-17');
    expect(lines[4]).toBe('- [In progress] (Issue) Slow - Mina, 2026-12-17');
  });
});
