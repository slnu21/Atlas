/**
 * 압축하지 않는(stored) zip 작성기. xlsx 는 "XML 몇 개를 zip 으로 묶은 것"이라 이것만 있으면 된다.
 *
 * 출처: Cairn `src/app/core/zip.ts` (같은 저자, MIT) 를 옮겨 왔다.
 * 라이브러리를 들이지 않는 이유: 의존성을 늘리지 않는다. 압축을 하지 않는 이유 —
 * WBS 한 장은 수십~수백 KB 라 압축 이득이 작고, deflate 를 직접 짜면 그게 이 파일의 대부분이 된다.
 *
 * 순수 함수만 둔다(`TextEncoder` 는 브라우저·Node 공통 전역).
 */

export interface ZipEntry {
  /** zip 안 경로. `/` 로 나눈다. */
  path: string;
  data: Uint8Array | string;
}

let crcTable: Uint32Array | null = null;

function table(): Uint32Array {
  if (crcTable) return crcTable;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  crcTable = t;
  return t;
}

/** CRC-32(IEEE). zip 은 항목마다 요구한다. */
export function crc32(bytes: Uint8Array): number {
  const t = table();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 1980-01-01 00:00 고정 — 현재 시각을 넣으면 같은 입력이 다른 바이트가 되어 테스트가 흔들린다. */
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
/** 범용 플래그 비트 11 — 파일 이름이 UTF-8. */
const UTF8_FLAG = 0x0800;

export function zip(entries: readonly ZipEntry[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const files = entries.map((e) => {
    const name = enc.encode(e.path);
    const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    return { name, data, crc: crc32(data) };
  });

  const localSize = files.reduce((n, f) => n + 30 + f.name.length + f.data.length, 0);
  const centralSize = files.reduce((n, f) => n + 46 + f.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  let p = 0;
  const u16 = (v: number) => {
    view.setUint16(p, v, true);
    p += 2;
  };
  const u32 = (v: number) => {
    view.setUint32(p, v >>> 0, true);
    p += 4;
  };
  const bytes = (b: Uint8Array) => {
    out.set(b, p);
    p += b.length;
  };

  const offsets: number[] = [];
  for (const f of files) {
    offsets.push(p);
    u32(0x04034b50);
    u16(20); // 풀 때 필요한 버전 2.0
    u16(UTF8_FLAG);
    u16(0); // stored
    u16(DOS_TIME);
    u16(DOS_DATE);
    u32(f.crc);
    u32(f.data.length);
    u32(f.data.length);
    u16(f.name.length);
    u16(0);
    bytes(f.name);
    bytes(f.data);
  }

  const centralStart = p;
  files.forEach((f, i) => {
    u32(0x02014b50);
    u16(20); // 만든 버전
    u16(20);
    u16(UTF8_FLAG);
    u16(0);
    u16(DOS_TIME);
    u16(DOS_DATE);
    u32(f.crc);
    u32(f.data.length);
    u32(f.data.length);
    u16(f.name.length);
    u16(0); // extra
    u16(0); // comment
    u16(0); // disk
    u16(0); // 내부 속성
    u32(0); // 외부 속성
    u32(offsets[i]);
    bytes(f.name);
  });

  // 크기는 끝 레코드를 쓰기 **전에** 잰다 — 쓰는 중에 재면 12바이트 커져 .NET 은 넘기지만 엑셀은 못 연다(Cairn 2026-11-30 실측)
  const centralLength = p - centralStart;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(files.length);
  u16(files.length);
  u32(centralLength);
  u32(centralStart);
  u16(0);
  return out;
}

/**
 * 테스트·검증용 — 이 파일이 쓴 zip 을 다시 푼다(경로 → 바이트). 실제로 압축된 항목은 다루지 않는다(던진다).
 * 중앙 디렉터리를 읽으므로 이 파일이 쓴 zip 의 표준 구조인지도 함께 확인한다.
 */
export function unzipStored(buf: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = buf.length - 22;
  while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('zip 끝 레코드가 없다');
  const count = view.getUint16(eocd + 10, true);
  const centralLength = view.getUint32(eocd + 12, true);
  let p = view.getUint32(eocd + 16, true);
  // 엑셀은 이 값이 실제와 다르면 파일을 열지 않는다 — 읽는 쪽에서도 엄격하게 본다
  if (p + centralLength !== eocd) throw new Error(`중앙 디렉터리 크기가 맞지 않는다: ${centralLength} (실제 ${eocd - p})`);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('중앙 디렉터리가 깨졌다');
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    if (method !== 0) throw new Error(`압축된 항목은 다루지 않는다: ${name}`);
    const lNameLen = view.getUint16(local + 26, true);
    const lExtraLen = view.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`CRC 가 맞지 않는다: ${name}`);
    out.set(name, data);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
