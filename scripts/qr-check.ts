// Development check of the hand-written QR encoder (src/lib/qr.ts): makes codes
// for real site addresses and for the longest text of every version (1 to 10),
// writes them as PNG, and decodes each one with OpenCV's QR reader when Python
// with cv2 is installed. Not part of `npm test` (CI has no OpenCV); the unit
// tests check the parts against the standard instead.
//
//   node --disable-warning=ExperimentalWarning scripts/qr-check.ts [output dir]
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_VERSION, capacity, qrMatrix, qrSvg } from '../src/lib/qr.ts';

const dir = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'qr-check-'));
mkdirSync(dir, { recursive: true });
const texts = ['https://mare.marcame.pt/', 'https://unhas-da-joana.marcame.pt/marcar', 'Olá, já pode marcar online: https://barbearia-central.marcame.pt/ ✂️'];
for (let v = 1; v <= MAX_VERSION; v++) texts.push(Array.from({ length: capacity(v) }, (_, i) => 'abcdefghijklmnopqrstuvwxyz0123456789'[i % 36]).join(''));

const cases: { png: string; text: string; version: number; mask: number }[] = [];
for (const [i, text] of texts.entries()) {
  const { version, mask } = qrMatrix(text);
  const png = join(dir, `qr-${i}.png`);
  await sharp(Buffer.from(qrSvg(text, { size: 8 * (version * 4 + 25) }))).png().toFile(png);
  cases.push({ png, text, version, mask });
}
writeFileSync(join(dir, 'cases.json'), JSON.stringify(cases));

const py = `
import json, sys, cv2
cases = json.load(open(sys.argv[1], encoding='utf-8'))
det = cv2.QRCodeDetector()
for c in cases:
    got, _, _ = det.detectAndDecode(cv2.imread(c['png']))
    print(('ok  ' if got == c['text'] else 'FAIL') + ' v%d mask %d, %d bytes' % (c['version'], c['mask'], len(c['text'].encode('utf-8'))))
`;
try {
  const out = execFileSync('python3', ['-I', '-c', py, join(dir, 'cases.json')], { encoding: 'utf8' });
  process.stdout.write(out);
  if (out.includes('FAIL')) process.exitCode = 1;
} catch {
  console.log(`OpenCV not available: check the codes in ${dir} with a phone.`);
}
