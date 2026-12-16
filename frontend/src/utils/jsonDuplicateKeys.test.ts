import { describe, expect, it } from 'vitest';
import { findDuplicateKeys, flattenKeys } from './jsonDuplicateKeys';

describe('findDuplicateKeys', () => {
  it('같은 객체 안에서 두 번 나온 키를 줄 번호와 함께 찾는다', () => {
    const text = '{\n  "a": "x",\n  "b": 1,\n  "a": { "c": 2 }\n}';
    expect(findDuplicateKeys(text)).toEqual([{ path: 'a', line: 4 }]);
  });

  it('다른 객체에 같은 이름이 있는 건 중복이 아니다', () => {
    const text = '{ "a": { "title": "1" }, "b": { "title": "2" } }';
    expect(findDuplicateKeys(text)).toEqual([]);
  });

  it('중첩 경로를 점으로 잇는다', () => {
    const text = '{ "picker": { "search": "a", "search": "b" } }';
    expect(findDuplicateKeys(text)).toEqual([{ path: 'picker.search', line: 1 }]);
  });

  it('값 문자열과 배열 안의 객체는 키로 세지 않는다 (이스케이프 포함)', () => {
    const text = '{ "a": "\\"a\\": 1", "list": [ { "a": 1 }, { "a": 2 } ] }';
    expect(findDuplicateKeys(text)).toEqual([]);
  });

  it('배열 안 객체의 중복도 잡는다', () => {
    const text = '{ "list": [ { "k": 1, "k": 2 } ] }';
    expect(findDuplicateKeys(text)).toEqual([{ path: 'list.[].k', line: 1 }]);
  });
});

describe('flattenKeys', () => {
  it('문자열 잎만 경로로 펼친다', () => {
    expect(flattenKeys({ a: 'x', b: { c: 'y', d: { e: 'z' } } })).toEqual(['a', 'b.c', 'b.d.e']);
  });
});

// ---- 실제 로케일 파일 ----
const raw = import.meta.glob('../i18n/locales/*/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const files = Object.entries(raw).map(([path, text]) => {
  const m = path.match(/locales\/([^/]+)\/([^/]+)\.json$/)!;
  return { lang: m[1], ns: m[2], text };
});

describe('로케일 파일', () => {
  it('파일을 찾았다', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it.each(files.map((f) => [`${f.lang}/${f.ns}`, f.text] as const))('%s 에 중복 키가 없다', (_name, text) => {
    expect(findDuplicateKeys(text)).toEqual([]);
  });

  it('ko 와 en 의 네임스페이스·키가 짝이 맞다', () => {
    // i18next 복수형(_one/_other …)은 언어마다 갖추는 형태가 달라 접미사를 떼고 비교한다.
    const base = (k: string) => k.replace(/_(zero|one|two|few|many|other)$/, '');
    const byNs = (lang: string) =>
      new Map(files.filter((f) => f.lang === lang).map((f) => [f.ns, new Set(flattenKeys(JSON.parse(f.text)).map(base))]));
    const ko = byNs('ko');
    const en = byNs('en');
    expect([...ko.keys()].sort()).toEqual([...en.keys()].sort());
    const missing: string[] = [];
    for (const [ns, keys] of ko) {
      const other = en.get(ns)!;
      for (const k of keys) if (!other.has(k)) missing.push(`en/${ns}: ${k}`);
      for (const k of other) if (!keys.has(k)) missing.push(`ko/${ns}: ${k}`);
    }
    expect(missing).toEqual([]);
  });
});
