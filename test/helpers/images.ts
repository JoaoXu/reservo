// Small but real images built in code, so tests need no binary fixtures.
import { crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

/** A w×h RGB PNG, optionally with a tEXt chunk (metadata that should be stripped). */
export function makePng(w: number, h: number, text?: string): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const rows = Buffer.alloc((w * 3 + 1) * h, 0x80);
  for (let y = 0; y < h; y++) rows[y * (w * 3 + 1)] = 0; // filter: none
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    ...(text ? [pngChunk('tEXt', Buffer.from(`Comment\0${text}`, 'latin1'))] : []),
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * A real w×h phone-style JPEG: EXIF with the camera make, a description and a
 * GPS position (all of which processing must remove), and optionally an
 * orientation flag (6 = "turn 90° to view").
 */
export function makeJpeg(w: number, h: number, opts: { orientation?: number } = {}): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 180, g: 120, b: 90 } } })
    .withMetadata(opts.orientation ? { orientation: opts.orientation } : {})
    .withExif({ IFD0: { Make: 'PhoneCo', ImageDescription: 'made on a phone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '38/1 42/1 41/1' } })
    .jpeg()
    .toBuffer();
}

/** A PNG whose header claims a size it doesn't have (for the pixel limit). */
export function pngClaiming(w: number, h: number): Buffer {
  const png = Buffer.from(makePng(4, 4));
  png.writeUInt32BE(w, 16);
  png.writeUInt32BE(h, 20);
  png.writeUInt32BE(crc32(png.subarray(12, 29)) >>> 0, 29);
  return png;
}
