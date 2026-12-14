// Uploaded images: identify the format from the bytes (never the file name or
// Content-Type), then decode and re-encode with sharp. Re-encoding applies the
// phone's rotation and keeps no metadata at all (EXIF can carry the GPS
// position where a photo was taken). Every image is stored as WebP at a few
// widths so phones download a small copy.
import sharp from 'sharp';

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function sniffImage(b: Buffer): ImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(PNG_SIG)) return 'image/png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export class ImageError extends Error {}

/** Widths stored for every image (never enlarged). */
export const WIDTHS = [1600, 800, 400] as const;
// About 8000 x 6000: the largest phone photos. Beyond that decoding needs more
// memory than a small container has.
const MAX_PIXELS = 50_000_000;

// One image at a time per process, one libvips thread, no cache: slower, but a
// 512 MB container never runs out of memory on a batch of phone photos.
sharp.concurrency(1);
sharp.cache(false);
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

export interface ImageCopy { width: number; height: number; data: Buffer }
export interface ProcessedImage {
  /** Largest first: the source width capped at 1600, then 800 and 400 where narrower. */
  copies: ImageCopy[];
  /** Dominant colour, shown while the photo loads. */
  color: string;
}

/** Decodes, rotates and re-encodes an upload. Throws ImageError if it isn't a JPEG, PNG or WebP we can read. */
export function processImage(input: Buffer): Promise<ProcessedImage> {
  if (!sniffImage(input)) return Promise.reject(new ImageError('not a JPEG, PNG or WebP image'));
  return oneAtATime(async () => {
    try {
      // First frame only (animations become a still); rotate() applies and drops the EXIF orientation.
      const src = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error', animated: false }).rotate();
      const top = await src.resize({ width: WIDTHS[0], withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
      const copies: ImageCopy[] = [{ width: top.info.width, height: top.info.height, data: top.data }];
      for (const w of WIDTHS.slice(1)) {
        if (w >= top.info.width) continue;
        const c = await sharp(top.data).resize({ width: w }).webp({ quality: 78 }).toBuffer({ resolveWithObject: true });
        copies.push({ width: c.info.width, height: c.info.height, data: c.data });
      }
      const { dominant: d } = await sharp(copies[copies.length - 1].data).stats();
      return { copies, color: '#' + [d.r, d.g, d.b].map((v) => v.toString(16).padStart(2, '0')).join('') };
    } catch (err) {
      throw new ImageError(`unreadable image: ${(err as Error).message}`);
    }
  });
}

/**
 * The `accept` value for every photo input. Naming the formats we process
 * (instead of image/*) makes iPhones convert HEIC photos to JPEG when they are
 * picked, so a photo straight from the camera roll is never rejected.
 */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

/** An iPhone HEIC/HEIF file that reached us unconverted (e.g. picked from the Files app). */
export function looksHeic(filename: string): boolean {
  return /\.(heic|heif)$/i.test(filename);
}
