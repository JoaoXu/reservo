// multipart/form-data uploads (busboy), streamed with limits. Browsers send
// fields in form order, so a CSRF token placed before the file input arrives
// before any file: onFile can check it before anything is stored. Files are
// handed over one at a time, so at most about two are in memory at once.
import busboy from 'busboy';
import { HttpError, type Ctx } from './core.ts';

export interface UploadedFile {
  /** The form field the file came from. */
  field: string;
  name: string;
  data: Buffer;
  /** Over maxFileBytes: data is empty and the file should be refused. */
  tooLarge: boolean;
}

export interface MultipartLimits {
  maxFileBytes: number;
  maxFiles: number;
  /** Text fields (default 20; the sign-up team step has many). */
  maxFields?: number;
}

/**
 * Reads the form, calling onFile for each file in order with the fields that
 * had arrived before that file started (not ones sent after it). Resolves with
 * all the text fields.
 */
export function readMultipart(ctx: Ctx, limits: MultipartLimits, onFile: (f: UploadedFile, fields: Record<string, string>) => Promise<void>): Promise<Record<string, string>> {
  const declared = Number(ctx.req.headers['content-length'] ?? 0);
  if (declared > limits.maxFiles * limits.maxFileBytes + 64 * 1024) return Promise.reject(new HttpError(413, 'Upload too large'));
  return new Promise((resolve, reject) => {
    let bb: busboy.Busboy;
    try {
      const fields = limits.maxFields ?? 20;
      bb = busboy({ headers: ctx.req.headers, limits: { fileSize: limits.maxFileBytes, files: limits.maxFiles, fields, fieldSize: 4096, parts: limits.maxFiles + fields } });
    } catch {
      reject(new HttpError(400, 'Expected a multipart form'));
      return;
    }
    const fields: Record<string, string> = {};
    let chain: Promise<void> = Promise.resolve();
    let failure: unknown = null;
    bb.on('field', (name, value) => { fields[name] = value; });
    bb.on('file', (field, stream, info) => {
      const before = { ...fields };
      const chunks: Buffer[] = [];
      let tooLarge = false;
      stream.on('data', (c: Buffer) => { if (!tooLarge) chunks.push(c); });
      stream.on('limit', () => { tooLarge = true; chunks.length = 0; });
      stream.on('end', () => {
        const file: UploadedFile = { field, name: info.filename ?? '', data: tooLarge ? Buffer.alloc(0) : Buffer.concat(chunks), tooLarge };
        chain = chain.then(() => (failure ? undefined : onFile(file, before))).catch((err) => { failure ??= err; });
      });
    });
    bb.on('error', () => reject(new HttpError(400, 'Malformed upload')));
    bb.on('close', () => { chain.then(() => (failure ? reject(failure) : resolve(fields))); });
    ctx.req.pipe(bb);
  });
}
