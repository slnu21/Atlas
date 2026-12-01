import { describe, expect, it } from 'vitest';
import { crc32, unzipStored, zip } from './zip';

describe('stored zip', () => {
  it('CRC-32 표준 확인값', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('쓴 것을 그대로 다시 읽는다 — 한글 경로·빈 파일 포함, 압축 방식은 stored(0)', () => {
    const bytes = zip([
      { path: 'a.txt', data: 'hello' },
      { path: '폴더/한글.xml', data: '<x>가</x>' },
      { path: 'empty', data: new Uint8Array() },
    ]);
    // 로컬 헤더 시그니처로 시작한다(PK\x03\x04), 압축 방식 필드(오프셋 8) = 0
    expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(new DataView(bytes.buffer).getUint16(8, true)).toBe(0);
    const files = unzipStored(bytes);
    const dec = new TextDecoder();
    expect([...files.keys()]).toEqual(['a.txt', '폴더/한글.xml', 'empty']);
    expect(dec.decode(files.get('a.txt'))).toBe('hello');
    expect(dec.decode(files.get('폴더/한글.xml'))).toBe('<x>가</x>');
    expect(files.get('empty')!.length).toBe(0);
  });

  it('같은 입력은 같은 바이트 — 시각을 넣지 않는다', () => {
    const e = [{ path: 'x', data: '1' }];
    expect(zip(e)).toEqual(zip(e));
  });

  it('끝 레코드의 중앙 디렉터리 크기가 실제와 같다 — 어긋나면 엑셀이 못 연다', () => {
    const bytes = zip([{ path: 'a', data: '1' }, { path: 'bb', data: '22' }]);
    const view = new DataView(bytes.buffer);
    const eocd = bytes.length - 22;
    expect(view.getUint32(eocd, true)).toBe(0x06054b50);
    expect(view.getUint16(eocd + 10, true)).toBe(2);
    expect(view.getUint32(eocd + 16, true) + view.getUint32(eocd + 12, true)).toBe(eocd);
  });

  it('읽는 쪽도 크기가 틀린 zip 은 거절한다', () => {
    const bytes = zip([{ path: 'a', data: '1' }]);
    new DataView(bytes.buffer).setUint32(bytes.length - 22 + 12, 999, true);
    expect(() => unzipStored(bytes)).toThrow(/중앙 디렉터리 크기/);
  });
});
