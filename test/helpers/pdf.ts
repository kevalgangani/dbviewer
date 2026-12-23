/** Writes small PDF files for tests. */
import { createHash } from 'node:crypto';

export interface PdfText {
  readonly text: string;
  readonly x: number;
  /** From the top of the page. */
  readonly y: number;
  readonly size?: number;
}

export interface PdfOptions {
  readonly title?: string;
  /** Asked for when the file is opened. */
  readonly password?: string;
  /** Entries of the table of contents, with the page each goes to. */
  readonly outline?: readonly { readonly title: string; readonly page: number }[];
  /** A web link over the top line of page 1. */
  readonly link?: string;
}

const WIDTH = 612;
const HEIGHT = 792;
const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
const FILE_ID = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');

const md5 = (...parts: Buffer[]): Buffer => createHash('md5').update(Buffer.concat(parts)).digest();

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
  }
  let i = 0;
  let j = 0;
  return Buffer.from(data.map((byte) => {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    [s[i], s[j]] = [s[j], s[i]];
    return byte ^ s[(s[i] + s[j]) & 255];
  }));
}

const literal = (text: string): string => `(${text.replace(/[\\()]/g, '\\$&')})`;

export function makePdf(pages: readonly (readonly PdfText[])[], options: PdfOptions = {}): Buffer {
  const { password, outline = [], link } = options;
  const objects = new Map<number, (string | Buffer)[]>();
  const pageId = (page: number): number => 10 + (page - 1) * 2;
  const outlineId = (i: number): number => 10 + pages.length * 2 + i;

  let encrypt: ((id: number, data: Buffer) => Buffer) | undefined;
  if (password !== undefined) {
    const padded = Buffer.concat([Buffer.from(password, 'latin1'), PAD]).subarray(0, 32);
    const owner = rc4(md5(padded).subarray(0, 5), padded);
    const key = md5(padded, owner, Buffer.from([0xfc, 0xff, 0xff, 0xff]), FILE_ID).subarray(0, 5);
    objects.set(5, [`<</Filter/Standard/V 1/R 2/P -4/O<${owner.toString('hex')}>/U<${rc4(key, PAD).toString('hex')}>>>`]);
    encrypt = (id, data) => rc4(md5(key, Buffer.from([id & 255, (id >> 8) & 255, 0, 0, 0])).subarray(0, 10), data);
  }
  const string = (id: number, text: string): string => (encrypt ? `<${encrypt(id, Buffer.from(text, 'latin1')).toString('hex')}>` : literal(text));

  objects.set(1, [`<</Type/Catalog/Pages 2 0 R${outline.length ? '/Outlines 6 0 R' : ''}>>`]);
  objects.set(2, [`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${pageId(i + 1)} 0 R`).join(' ')}]>>`]);
  objects.set(3, ['<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']);
  objects.set(4, [`<</Title ${string(4, options.title ?? 'Test')}/Author ${string(4, 'Data Studio')}/CreationDate ${string(4, 'D:20261223100000Z')}>>`]);
  if (outline.length) objects.set(6, [`<</Type/Outlines/First ${outlineId(0)} 0 R/Last ${outlineId(outline.length - 1)} 0 R/Count ${outline.length}>>`]);
  if (link) objects.set(7, [`<</Type/Annot/Subtype/Link/Rect[50 ${HEIGHT - 60} 300 ${HEIGHT - 30}]/Border[0 0 0]/A<</S/URI/URI ${string(7, link)}>>>>`]);
  pages.forEach((texts, i) => {
    const id = pageId(i + 1);
    const content = Buffer.from(texts.map(({ text, x, y, size = 12 }) => `BT /F1 ${size} Tf ${x} ${HEIGHT - y} Td ${literal(text)} Tj ET`).join('\n'), 'latin1');
    const data = encrypt ? encrypt(id + 1, content) : content;
    const annotations = link && i === 0 ? '/Annots[7 0 R]' : '';
    objects.set(id, [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${WIDTH} ${HEIGHT}]/Contents ${id + 1} 0 R/Resources<</Font<</F1 3 0 R>>>>${annotations}>>`]);
    objects.set(id + 1, [`<</Length ${data.length}>>stream\n`, data, '\nendstream']);
  });
  outline.forEach((entry, i) => {
    const id = outlineId(i);
    const next = i + 1 < outline.length ? `/Next ${id + 1} 0 R` : '';
    const previous = i > 0 ? `/Prev ${id - 1} 0 R` : '';
    objects.set(id, [`<</Title ${string(id, entry.title)}/Parent 6 0 R${next}${previous}/Dest[${pageId(entry.page)} 0 R/Fit]>>`]);
  });

  const parts: Buffer[] = [];
  let position = 0;
  const write = (part: string | Buffer): void => {
    const bytes = typeof part === 'string' ? Buffer.from(part, 'latin1') : part;
    parts.push(bytes);
    position += bytes.length;
  };
  write('%PDF-1.4\n');
  const count = Math.max(...objects.keys()) + 1;
  const offsets = new Map<number, number>();
  for (const [id, body] of objects) {
    offsets.set(id, position);
    write(`${id} 0 obj\n`);
    body.forEach(write);
    write('\nendobj\n');
  }
  const start = position;
  write(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) {
    const offset = offsets.get(id);
    write(offset === undefined ? '0000000000 00000 f \n' : `${String(offset).padStart(10, '0')} 00000 n \n`);
  }
  const hexId = `<${FILE_ID.toString('hex')}>`;
  write(`trailer<</Size ${count}/Root 1 0 R/Info 4 0 R/ID[${hexId}${hexId}]${encrypt ? '/Encrypt 5 0 R' : ''}>>\nstartxref\n${start}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** Pages with one line of text each: "Page 1", "Page 2", … */
export const numberedPages = (count: number): PdfText[][] => Array.from({ length: count }, (_, i) => [{ text: `Page ${i + 1}`, x: 50, y: 50, size: 24 }]);
