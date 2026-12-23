/** Writes small PDF files for tests. */

export interface PdfText {
  readonly text: string;
  readonly x: number;
  /** From the top of the page. */
  readonly y: number;
  readonly size?: number;
}

export interface PdfOptions {
  readonly title?: string;
  /** Entries of the table of contents, with the page each goes to. */
  readonly outline?: readonly { readonly title: string; readonly page: number }[];
  /** A web link over the top line of page 1. */
  readonly link?: string;
}

const WIDTH = 612;
const HEIGHT = 792;

const literal = (text: string): string => `(${text.replace(/[\\()]/g, '\\$&')})`;

export function makePdf(pages: readonly (readonly PdfText[])[], options: PdfOptions = {}): Buffer {
  const { outline = [], link } = options;
  const objects = new Map<number, (string | Buffer)[]>();
  const pageId = (page: number): number => 10 + (page - 1) * 2;
  const outlineId = (i: number): number => 10 + pages.length * 2 + i;

  objects.set(1, [`<</Type/Catalog/Pages 2 0 R${outline.length ? '/Outlines 6 0 R' : ''}>>`]);
  objects.set(2, [`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${pageId(i + 1)} 0 R`).join(' ')}]>>`]);
  objects.set(3, ['<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']);
  objects.set(4, [`<</Title ${literal(options.title ?? 'Test')}/Author ${literal('Data Studio')}/CreationDate ${literal('D:20261223100000Z')}>>`]);
  if (outline.length) objects.set(6, [`<</Type/Outlines/First ${outlineId(0)} 0 R/Last ${outlineId(outline.length - 1)} 0 R/Count ${outline.length}>>`]);
  if (link) objects.set(7, [`<</Type/Annot/Subtype/Link/Rect[50 ${HEIGHT - 60} 300 ${HEIGHT - 30}]/Border[0 0 0]/A<</S/URI/URI ${literal(link)}>>>>`]);
  pages.forEach((texts, i) => {
    const id = pageId(i + 1);
    const content = Buffer.from(texts.map(({ text, x, y, size = 12 }) => `BT /F1 ${size} Tf ${x} ${HEIGHT - y} Td ${literal(text)} Tj ET`).join('\n'), 'latin1');
    const annotations = link && i === 0 ? '/Annots[7 0 R]' : '';
    objects.set(id, [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${WIDTH} ${HEIGHT}]/Contents ${id + 1} 0 R/Resources<</Font<</F1 3 0 R>>>>${annotations}>>`]);
    objects.set(id + 1, [`<</Length ${content.length}>>stream\n`, content, '\nendstream']);
  });
  outline.forEach((entry, i) => {
    const id = outlineId(i);
    const next = i + 1 < outline.length ? `/Next ${id + 1} 0 R` : '';
    const previous = i > 0 ? `/Prev ${id - 1} 0 R` : '';
    objects.set(id, [`<</Title ${literal(entry.title)}/Parent 6 0 R${next}${previous}/Dest[${pageId(entry.page)} 0 R/Fit]>>`]);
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
  write(`trailer<</Size ${count}/Root 1 0 R/Info 4 0 R>>\nstartxref\n${start}\n%%EOF\n`);
  return Buffer.concat(parts);
}

/** Pages with one line of text each: "Page 1", "Page 2", … */
export const numberedPages = (count: number): PdfText[][] => Array.from({ length: count }, (_, i) => [{ text: `Page ${i + 1}`, x: 50, y: 50, size: 24 }]);

/** A page that says "Page 1", encrypted (40-bit RC4, PDF 1.4) with the password "open sesame". */
export const lockedPdf = (): Buffer => Buffer.from(LOCKED, 'base64');
const LOCKED = [
  'JVBERi0xLjQKNSAwIG9iago8PC9GaWx0ZXIvU3RhbmRhcmQvViAxL1IgMi9QIC00L088Mjk1ODE1MDk2MjkwZDg5Zjg4MWFkODUwMDg0MGJjYTc3ZmFiOWU5MDI3NjIxZDFiMGFmNGE2ZDYyMmE2Zj',
  'lhZj4vVTw4MmQ0NjJjMzYyMmZlNmIyZjI1MTMwMGExYTk2ZjM3N2ViNzIzNDVlN2QyYjAzZWNkM2VlMzBlMGY5YTRiMzM5Pj4+CmVuZG9iagoxIDAgb2JqCjw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAy',
  'IDAgUj4+CmVuZG9iagoyIDAgb2JqCjw8L1R5cGUvUGFnZXMvQ291bnQgMS9LaWRzWzEwIDAgUl0+PgplbmRvYmoKMyAwIG9iago8PC9UeXBlL0ZvbnQvU3VidHlwZS9UeXBlMS9CYXNlRm9udC9IZW',
  'x2ZXRpY2E+PgplbmRvYmoKNCAwIG9iago8PC9UaXRsZSA8NmJlYWQ4NjU+L0F1dGhvciA8N2JlZWRmNzA2M2FjODMyNTJlNDc0Zj4vQ3JlYXRpb25EYXRlIDw3YmI1OTkyMTcxYzljNjYyNzgxZDEx',
  'NDMwMmRlZjIwZDAzPj4+CmVuZG9iagoxMCAwIG9iago8PC9UeXBlL1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA2MTIgNzkyXS9Db250ZW50cyAxMSAwIFIvUmVzb3VyY2VzPDwvRm9udD',
  'w8L0YxIDMgMCBSPj4+Pj4+CmVuZG9iagoxMSAwIG9iago8PC9MZW5ndGggMzc+PnN0cmVhbQqOmdK+87hKrajZWSkhwuw4pMt/hnhf+zCtGPpSSvf1fs/itgyzCmVuZHN0cmVhbQplbmRvYmoKeHJl',
  'ZgowIDEyCjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDE5NCAwMDAwMCBuIAowMDAwMDAwMjM5IDAwMDAwIG4gCjAwMDAwMDAyOTEgMDAwMDAgbiAKMDAwMDAwMDM1NCAwMDAwMCBuIAowMDAwMD',
  'AwMDA5IDAwMDAwIG4gCjAwMDAwMDAwMDAgMDAwMDAgZiAKMDAwMDAwMDAwMCAwMDAwMCBmIAowMDAwMDAwMDAwIDAwMDAwIGYgCjAwMDAwMDAwMDAgMDAwMDAgZiAKMDAwMDAwMDQ3MyAwMDAwMCBu',
  'IAowMDAwMDAwNTg3IDAwMDAwIG4gCnRyYWlsZXI8PC9TaXplIDEyL1Jvb3QgMSAwIFIvSW5mbyA0IDAgUi9JRFs8MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY+PDAxMjM0NTY3ODlhYm',
  'NkZWYwMTIzNDU2Nzg5YWJjZGVmPl0vRW5jcnlwdCA1IDAgUj4+CnN0YXJ0eHJlZgo2NzIKJSVFT0YK',
].join('');
