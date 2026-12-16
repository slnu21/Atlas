// JSON.parse 는 같은 객체 안의 중복 키를 조용히 삼킨다(뒤의 값이 이긴다). 로케일 파일에서 그게
// 일어나면 화면에 "key ... returned an object instead of string" 이 뜬다(devinfo.json tagManage 사례).
// 원문을 토큰 단위로 훑어 같은 객체 안에서 두 번 나온 키를 찾는다.

export interface DuplicateKey {
  /** 점으로 이은 경로 (예: "tagManage", "picker.search") */
  path: string;
  /** 두 번째로 나온 줄 번호 (1부터) */
  line: number;
}

type Frame = { kind: 'object'; keys: Set<string>; path: string; pendingKey: string | null } | { kind: 'array'; path: string };

export function findDuplicateKeys(text: string): DuplicateKey[] {
  const out: DuplicateKey[] = [];
  const stack: Frame[] = [];
  let line = 1;
  let i = 0;

  const readString = (): string => {
    // text[i] === '"'
    let s = '';
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === '\\') {
        s += text[i] + (text[i + 1] ?? '');
        i += 2;
        continue;
      }
      if (text[i] === '\n') line++;
      s += text[i++];
    }
    i++; // closing quote
    return s;
  };
  const nextNonWs = (from: number): string => {
    let j = from;
    while (j < text.length && /\s/.test(text[j])) j++;
    return text[j] ?? '';
  };
  const childPath = (key: string | null): string => {
    const top = stack[stack.length - 1];
    if (!top) return '';
    const base = top.kind === 'object' ? (key ?? '') : '[]';
    return top.path ? `${top.path}.${base}` : base;
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      line++;
      i++;
    } else if (ch === '"') {
      const startLine = line;
      const s = readString();
      const top = stack[stack.length - 1];
      if (top?.kind === 'object' && nextNonWs(i) === ':') {
        const path = top.path ? `${top.path}.${s}` : s;
        if (top.keys.has(s)) out.push({ path, line: startLine });
        top.keys.add(s);
        top.pendingKey = s;
      }
    } else if (ch === '{') {
      const top = stack[stack.length - 1];
      stack.push({ kind: 'object', keys: new Set(), path: childPath(top?.kind === 'object' ? top.pendingKey : null), pendingKey: null });
      i++;
    } else if (ch === '[') {
      const top = stack[stack.length - 1];
      stack.push({ kind: 'array', path: childPath(top?.kind === 'object' ? top.pendingKey : null) });
      i++;
    } else if (ch === '}' || ch === ']') {
      stack.pop();
      i++;
    } else {
      i++;
    }
  }
  return out;
}

/** 중첩 객체의 문자열 잎을 "a.b.c" 경로 집합으로 (ko/en 키 짝 비교용). */
export function flattenKeys(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return prefix ? [prefix] : [];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => flattenKeys(v, prefix ? `${prefix}.${k}` : k));
}
