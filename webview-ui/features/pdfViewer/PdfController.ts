import { pdfjs, openPdf } from './pdfjs';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { EventBus, FindState, LinkTarget, PDFFindController, PDFLinkService, PDFViewer, SpreadMode } from 'pdfjs-dist/web/pdf_viewer.mjs';
import { DEFAULT_PDF_VIEW, PDF_MAX_ZOOM, PDF_MIN_ZOOM, type PdfView } from '../../../src/shared/pdfViewerProtocol';
import { findTables, type Table, type TextPiece } from './tables';

/** Largest drawing of one page, in pixels. Zoomed in further, only the visible part is drawn sharply. */
const MAX_CANVAS_PIXELS = 16 * 1024 * 1024;
const IMAGE_SCALE = 3;

export interface FindResult {
  readonly state: 'searching' | 'found' | 'none';
  readonly current: number;
  readonly total: number;
}

export interface OutlineItem {
  readonly title: string;
  readonly dest: string | unknown[] | null;
  readonly url: string | null;
  readonly items: readonly OutlineItem[];
}

export interface PdfState {
  readonly phase: 'loading' | 'password' | 'ready' | 'failed';
  readonly message?: string;
  /** The password entered was not right. */
  readonly wrongPassword: boolean;
  readonly document: PDFDocumentProxy | null;
  readonly pageCount: number;
  readonly outline: readonly OutlineItem[] | null;
  readonly view: PdfView;
  /** The zoom in use, where 1 is 100%, also when it follows the size of the tab. */
  readonly scale: number;
  readonly find: FindResult | null;
}

const INITIAL: PdfState = { phase: 'loading', wrongPassword: false, document: null, pageCount: 0, outline: null, view: DEFAULT_PDF_VIEW, scale: 1, find: null };

export interface FindOptions {
  readonly query: string;
  readonly matchCase: boolean;
  readonly wholeWords: boolean;
}

function explain(error: unknown): string {
  const { name, message } = error instanceof Error ? error : { name: '', message: String(error) };
  if (name === 'InvalidPDFException') return "This file isn't a PDF, or it is damaged.";
  return `This PDF could not be opened: ${message}`;
}

/** Owns the PDF engine: opens files in it, draws the pages near the visible ones, and says what is shown. */
export class PdfController {
  private state = INITIAL;
  private readonly listeners = new Set<() => void>();
  private readonly events = new EventBus();
  private readonly links = new PDFLinkService({ eventBus: this.events, externalLinkTarget: LinkTarget.BLANK });
  private readonly finder = new PDFFindController({ eventBus: this.events, linkService: this.links });
  private readonly detach = new AbortController();
  private viewer: PDFViewer | undefined;
  private task: PDFDocumentLoadingTask | undefined;
  private opening: PDFDocumentLoadingTask | undefined;
  private opens = 0;
  private password: string | undefined;
  private answerPassword: ((password: string) => void) | undefined;
  /** The view is being put back, so what the engine reports meanwhile is not the user's choice. */
  private restoring = false;
  private query: FindOptions | undefined;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getState = (): PdfState => this.state;

  private set(change: Partial<PdfState>): void {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  private setView(change: Partial<PdfView>): void {
    this.set({ view: { ...this.state.view, ...change } });
  }

  /** `container` scrolls, and holds one element for the pages. */
  attach(container: HTMLDivElement): void {
    const viewer = new PDFViewer({
      container,
      eventBus: this.events,
      linkService: this.links,
      findController: this.finder,
      // Form fields and notes are shown, not edited.
      annotationMode: pdfjs.AnnotationMode.ENABLE,
      annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
      maxCanvasPixels: MAX_CANVAS_PIXELS,
    });
    this.viewer = viewer;
    this.links.setViewer(viewer);
    this.events.on('pagesinit', () => this.restore());
    this.events.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => {
      if (!this.restoring) this.setView({ page: pageNumber });
    });
    this.events.on('scalechanging', ({ scale, presetValue }: { scale: number; presetValue?: string }) => {
      this.set({ scale });
      if (!this.restoring) this.setView({ zoom: (presetValue as PdfView['zoom'] | undefined) ?? scale });
    });
    this.events.on('updatefindcontrolstate', ({ state, matchesCount }: { state: number; matchesCount: { current: number; total: number } }) => {
      const found = state === FindState.PENDING ? 'searching' : state === FindState.NOT_FOUND ? 'none' : 'found';
      this.set({ find: this.query ? { state: found, ...matchesCount } : null });
    });
    this.events.on('updatefindmatchescount', ({ matchesCount }: { matchesCount: { current: number; total: number } }) => {
      if (this.query && this.state.find) this.set({ find: { ...this.state.find, ...matchesCount } });
    });
    const { signal } = this.detach;
    container.addEventListener('wheel', (event) => this.wheel(event), { passive: false, signal });
    const resized = new ResizeObserver(() => this.refit());
    resized.observe(container);
    signal.addEventListener('abort', () => resized.disconnect());
  }

  destroy(): void {
    this.opens += 1;
    this.detach.abort();
    this.viewer?.setDocument(null as never);
    this.links.setDocument(null);
    void this.task?.destroy();
    void this.opening?.destroy();
  }

  /** Opens a file. When one is open already it stays until the new one is ready, and so does the view. */
  async open(bytes: Uint8Array, view: PdfView): Promise<void> {
    const open = ++this.opens;
    const current = (): boolean => open === this.opens;
    void this.opening?.destroy();
    this.opening = undefined;
    const isReload = this.state.document !== null;
    if (!isReload) this.set({ phase: 'loading', message: undefined, view });
    let task: PDFDocumentLoadingTask | undefined;
    try {
      task = await openPdf(bytes);
      if (!current()) return void task.destroy();
      this.opening = task;
      let tried = false;
      task.onPassword = (answer: (password: string) => void, reason: number) => {
        // After a reload the same password usually still works.
        if (this.password !== undefined && !tried) {
          tried = true;
          answer(this.password);
          return;
        }
        this.answerPassword = answer;
        this.set({ phase: 'password', wrongPassword: reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD && !(isReload && tried) });
      };
      const document = await task.promise;
      if (!current()) return void task.destroy();
      const previous = this.task;
      this.task = task;
      this.opening = undefined;
      this.answerPassword = undefined;
      this.restoring = true;
      this.set({ phase: 'ready', message: undefined, wrongPassword: false, document, pageCount: document.numPages, outline: null, find: null });
      this.viewer?.setDocument(document);
      this.links.setDocument(document);
      void previous?.destroy();
      const outline = ((await document.getOutline().catch(() => null)) ?? []) as readonly OutlineItem[];
      if (current()) this.set({ outline });
    } catch (error) {
      if (!current()) return;
      this.opening = undefined;
      this.fail(explain(error));
      void task?.destroy();
    }
  }

  fail(message: string): void {
    this.set({ phase: 'failed', message });
  }

  /** The host is reading the file. Pages shown already stay. */
  loading(): void {
    if (this.state.phase === 'failed' && !this.state.document) this.set({ phase: 'loading', message: undefined });
  }

  enterPassword(password: string): void {
    const answer = this.answerPassword;
    if (!answer) return;
    this.password = password;
    this.answerPassword = undefined;
    this.set({ phase: 'loading', wrongPassword: false });
    answer(password);
  }

  private restore(): void {
    const { viewer } = this;
    if (!viewer) return;
    const { view, pageCount } = this.state;
    viewer.spreadMode = view.twoPages ? SpreadMode.ODD : SpreadMode.NONE;
    viewer.pagesRotation = view.rotation;
    viewer.currentScaleValue = String(view.zoom);
    viewer.currentPageNumber = Math.min(view.page, pageCount);
    this.restoring = false;
    this.setView({ page: viewer.currentPageNumber });
    if (this.query) this.find(this.query);
  }

  /** Zoom that follows the size of the tab. */
  private refit(): void {
    const { viewer } = this;
    if (!viewer?.pdfDocument || this.restoring || typeof this.state.view.zoom === 'number') return;
    viewer.currentScaleValue = this.state.view.zoom;
  }

  goToPage(page: number): void {
    if (this.viewer?.pdfDocument) this.viewer.currentPageNumber = Math.min(Math.max(1, Math.round(page)), this.state.pageCount);
  }

  nextPage(): void {
    this.viewer?.nextPage();
  }

  previousPage(): void {
    this.viewer?.previousPage();
  }

  setZoom(zoom: PdfView['zoom']): void {
    if (!this.viewer?.pdfDocument) return;
    this.viewer.currentScaleValue = String(typeof zoom === 'number' ? Math.min(Math.max(zoom, PDF_MIN_ZOOM), PDF_MAX_ZOOM) : zoom);
  }

  zoomBy(steps: 1 | -1): void {
    this.setZoom(steps > 0 ? Math.ceil(this.state.scale * 11 - 0.001) / 10 : Math.floor((this.state.scale / 1.1) * 10 + 0.001) / 10);
  }

  /** Ctrl or Cmd with the wheel, and pinching on a trackpad, zoom at the pointer. */
  private wheel(event: WheelEvent): void {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * 30;
    const wanted = this.state.scale * Math.exp(-Math.max(-50, Math.min(50, pixels)) / 100);
    const scaleFactor = Math.min(Math.max(wanted, PDF_MIN_ZOOM), PDF_MAX_ZOOM) / this.state.scale;
    this.viewer?.updateScale({ scaleFactor, drawingDelay: 300, origin: [event.clientX, event.clientY] });
  }

  rotate(degrees: 90 | -90): void {
    const rotation = ((this.state.view.rotation + degrees + 360) % 360) as PdfView['rotation'];
    if (!this.viewer?.pdfDocument) return;
    this.viewer.pagesRotation = rotation;
    this.setView({ rotation });
  }

  setTwoPages(twoPages: boolean): void {
    if (!this.viewer?.pdfDocument) return;
    this.viewer.spreadMode = twoPages ? SpreadMode.ODD : SpreadMode.NONE;
    this.setView({ twoPages });
  }

  setLook(change: Partial<Pick<PdfView, 'sidebar' | 'darkPages' | 'hand'>>): void {
    this.setView(change);
  }

  follow(item: OutlineItem): void {
    if (item.dest) void this.links.goToDestination(item.dest as never);
  }

  find(options: FindOptions, direction?: 'next' | 'previous'): void {
    const { query, matchCase, wholeWords } = options;
    this.query = query ? options : undefined;
    if (!query) return this.closeFind();
    this.events.dispatch('find', {
      source: this,
      type: direction ? 'again' : '',
      query,
      caseSensitive: matchCase,
      entireWord: wholeWords,
      highlightAll: true,
      findPrevious: direction === 'previous',
      matchDiacritics: false,
    });
  }

  closeFind(): void {
    this.query = undefined;
    this.events.dispatch('findbarclose', { source: this });
    this.set({ find: null });
  }

  /** Pages with a drawing in memory. */
  get drawnPages(): number {
    return this.viewer?.getCachedPageViews().size ?? 0;
  }

  /** Draws a page at `scale` on a canvas of its own. */
  async draw(page: PDFPageProxy, scale: number, signal?: AbortSignal): Promise<HTMLCanvasElement> {
    const viewport = page.getViewport({ scale, rotation: (page.rotate + this.state.view.rotation) % 360 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const task = page.render({ canvas, viewport });
    const cancel = (): void => task.cancel();
    signal?.addEventListener('abort', cancel);
    try {
      await task.promise;
      return canvas;
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }

  /** A page as a PNG image, about 216 dots per inch. */
  async pageImage(pageNumber: number): Promise<Uint8Array> {
    const page = await this.requirePage(pageNumber);
    const { width, height } = page.getViewport({ scale: 1 });
    const drawn = await this.draw(page, Math.min(IMAGE_SCALE, Math.sqrt(MAX_CANVAS_PIXELS / (width * height))));
    // Drawn in a worker, so the picture is copied to a canvas that can be saved.
    const canvas = document.createElement('canvas');
    canvas.width = drawn.width;
    canvas.height = drawn.height;
    canvas.getContext('2d')?.drawImage(drawn, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The page could not be turned into an image.');
    return new Uint8Array(await blob.arrayBuffer());
  }

  async tables(pageNumber: number): Promise<Table[]> {
    const page = await this.requirePage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    const pieces = items.flatMap((item): TextPiece[] => {
      if (!('str' in item)) return [];
      const [a, b, c, d, x, y] = pdfjs.Util.transform(viewport.transform, item.transform);
      // Only text that reads from left to right on the page as it is meant to be seen.
      if (a <= 0 || Math.abs(b) > Math.abs(a) * 0.1) return [];
      return [{ text: item.str, x, y, width: item.width, height: Math.hypot(c, d) }];
    });
    return findTables(pieces);
  }

  private requirePage(pageNumber: number): Promise<PDFPageProxy> {
    const { document } = this.state;
    if (!document) throw new Error('No file is open.');
    return document.getPage(pageNumber);
  }
}
