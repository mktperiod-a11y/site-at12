// 이미지 메타데이터 제거(외부 패키지 없이).
// PNG: 그림에 필요한 덩어리만 남긴다. JPEG: EXIF·XMP 등 APP1~APP15와 주석을 뺀다.
const KEEP_PNG = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA']);
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function kind(buf) {
  if (buf.subarray(0, 8).equals(SIG)) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  return null;
}

function png(buf) {
  const parts = [SIG];
  for (let at = 8; at < buf.length;) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    const end = at + 12 + len;
    if (KEEP_PNG.has(type)) parts.push(buf.subarray(at, end));
    at = end;
    if (type === 'IEND') break;
  }
  return Buffer.concat(parts);
}

function jpg(buf) {
  const parts = [buf.subarray(0, 2)];
  let at = 2;
  while (at < buf.length) {
    const marker = buf[at + 1];
    if (marker === 0xda) { parts.push(buf.subarray(at)); break; } // 화상 데이터 시작부터 끝까지
    const len = buf.readUInt16BE(at + 2);
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) parts.push(buf.subarray(at, at + 2 + len));
    at += 2 + len;
  }
  return Buffer.concat(parts);
}

export function strip(buf) {
  const k = kind(buf);
  if (k === 'png') return png(buf);
  if (k === 'jpg') return jpg(buf);
  throw new Error('PNG·JPEG가 아님');
}
