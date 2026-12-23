/** Messages between the extension host and the PDF viewer. The host reads the file; the page parses and draws it. */

/** Zoom that follows the size of the tab. */
export const PDF_FIT_ZOOMS = ['page-width', 'page-fit', 'auto'] as const;
export const PDF_MIN_ZOOM = 0.1;
export const PDF_MAX_ZOOM = 10;

export type PdfSidebar = 'pages' | 'contents' | 'closed';

/** How the user was looking at a file, so that it opens the same way next time. */
export interface PdfView {
  readonly page: number;
  /** One of PDF_FIT_ZOOMS, or a number where 1 is 100%. */
  readonly zoom: (typeof PDF_FIT_ZOOMS)[number] | number;
  readonly rotation: 0 | 90 | 180 | 270;
  /** Two pages side by side. */
  readonly twoPages: boolean;
  readonly sidebar: PdfSidebar;
  readonly darkPages: boolean;
  /** Dragging moves the page instead of selecting text. */
  readonly hand: boolean;
}

export const DEFAULT_PDF_VIEW: PdfView = { page: 1, zoom: 'auto', rotation: 0, twoPages: false, sidebar: 'pages', darkPages: false, hand: false };

export interface PdfFileInfo {
  readonly fileName: string;
  readonly path: string;
  readonly sizeBytes: number;
  /** The file is on the computer VS Code's window runs on, so another program can open it. */
  readonly canOpenExternally: boolean;
}

/** What the page shows, for the extension-host tests. */
export interface PdfPageStatus {
  readonly phase: 'loading' | 'password' | 'ready' | 'failed';
  readonly page: number;
  readonly pageCount: number;
  /** Pages with a drawing in memory. */
  readonly drawnPages: number;
  readonly thumbnails: number;
  readonly message?: string;
}

export type PdfHostMessage =
  | { readonly type: 'loading'; readonly fileName: string }
  /** `view` is how to show the file when it is not open yet; a reload keeps the current view. */
  | { readonly type: 'file'; readonly file: PdfFileInfo; readonly bytes: Uint8Array; readonly view: PdfView }
  | { readonly type: 'failed'; readonly fileName: string; readonly message: string }
  | { readonly type: 'saved'; readonly fileName: string };

export type PdfWebviewMessage =
  | { readonly type: 'ready' }
  | { readonly type: 'reload' }
  | { readonly type: 'view'; readonly view: PdfView }
  | { readonly type: 'status'; readonly status: PdfPageStatus }
  | { readonly type: 'openExternally' }
  | { readonly type: 'savePageImage'; readonly page: number; readonly png: Uint8Array }
  | { readonly type: 'saveTable'; readonly page: number; readonly rows: readonly (readonly string[])[] }
  | { readonly type: 'copyToClipboard'; readonly text: string };
