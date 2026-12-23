/** Checks what the page sends: it shows files from anywhere, so nothing it says is trusted. No VS Code APIs. */
import { DEFAULT_PDF_VIEW, PDF_FIT_ZOOMS, PDF_MAX_ZOOM, PDF_MIN_ZOOM, type PdfView } from '../../shared/pdfViewerProtocol';

const MAX_PNG_BYTES = 200 * 1024 * 1024;
const MAX_TABLE_CELLS = 1_000_000;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const isPageNumber = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1;

/** Fields that are missing or wrong get their default, as in a view saved by another version. */
export function readView(raw: unknown): PdfView {
  const view = (typeof raw === 'object' && raw !== null ? raw : {}) as { readonly [K in keyof PdfView]?: unknown };
  const { zoom, sidebar, rotation } = view;
  const zoomIsNumber = typeof zoom === 'number' && zoom >= PDF_MIN_ZOOM && zoom <= PDF_MAX_ZOOM;
  const fit = PDF_FIT_ZOOMS.find((name) => name === zoom);
  return {
    page: isPageNumber(view.page) ? view.page : DEFAULT_PDF_VIEW.page,
    zoom: zoomIsNumber ? zoom : (fit ?? DEFAULT_PDF_VIEW.zoom),
    rotation: rotation === 90 || rotation === 180 || rotation === 270 ? rotation : 0,
    twoPages: view.twoPages === true,
    sidebar: sidebar === 'contents' || sidebar === 'closed' ? sidebar : 'pages',
    darkPages: view.darkPages === true,
    hand: view.hand === true,
  };
}

/** The bytes of a PNG image, or undefined. */
export function readPng(raw: unknown): Uint8Array | undefined {
  const bytes = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw;
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_PNG_BYTES) return undefined;
  return PNG_SIGNATURE.every((byte, i) => bytes[i] === byte) ? bytes : undefined;
}

/** Rows of text, or undefined. */
export function readTable(raw: unknown): readonly (readonly string[])[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  let cells = 0;
  for (const row of raw as unknown[]) {
    if (!Array.isArray(row) || !row.every((cell) => typeof cell === 'string')) return undefined;
    cells += row.length;
  }
  return cells > 0 && cells <= MAX_TABLE_CELLS ? (raw as string[][]) : undefined;
}
