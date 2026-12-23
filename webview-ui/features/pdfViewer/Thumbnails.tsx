import { useEffect, useMemo, useRef, useState } from 'react';
import type { PdfController, PdfState } from './PdfController';

/** Every row has the same height, so the rows in view follow from the scroll position alone. */
const ROW_HEIGHT = 188;
const BOX_WIDTH = 124;
const BOX_HEIGHT = 152;
const EXTRA_ROWS = 2;
/** Small drawings kept after they scroll out of view: a few MB. */
const MAX_KEPT = 100;

/** Draws the previews one at a time, the ones in view only, and keeps the last ones. */
class ThumbnailCache {
  private readonly drawings = new Map<number, HTMLCanvasElement>();
  private readonly waiting = new Map<number, (canvas: HTMLCanvasElement) => void>();
  private readonly stopped = new AbortController();
  private busy = false;

  constructor(
    private readonly pdf: PdfController,
    private readonly document: NonNullable<PdfState['document']>,
  ) {}

  /** Calls `show` now or when the preview is drawn. Returns a function that withdraws the request. */
  request(page: number, show: (canvas: HTMLCanvasElement) => void): () => void {
    const kept = this.drawings.get(page);
    if (kept) {
      this.drawings.delete(page);
      this.drawings.set(page, kept);
      show(kept);
      return () => undefined;
    }
    this.waiting.set(page, show);
    void this.work();
    return () => {
      if (this.waiting.get(page) === show) this.waiting.delete(page);
    };
  }

  stop(): void {
    this.stopped.abort();
    this.waiting.clear();
    this.drawings.clear();
  }

  private async work(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    while (this.waiting.size > 0 && !this.stopped.signal.aborted) {
      const [number, show] = this.waiting.entries().next().value!;
      this.waiting.delete(number);
      try {
        const page = await this.document.getPage(number);
        const { width, height } = page.getViewport({ scale: 1, rotation: (page.rotate + this.pdf.getState().view.rotation) % 360 });
        const canvas = await this.pdf.draw(page, Math.min(BOX_WIDTH / width, BOX_HEIGHT / height) * Math.min(window.devicePixelRatio, 2), this.stopped.signal);
        this.drawings.set(number, canvas);
        if (this.drawings.size > MAX_KEPT) this.drawings.delete(this.drawings.keys().next().value!);
        show(canvas);
      } catch {
        // A page that can't be drawn keeps its empty box; the page itself says more.
      }
    }
    this.busy = false;
  }
}

function Thumbnail({ cache, page }: { readonly cache: ThumbnailCache; readonly page: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      cache.request(page, (canvas) => {
        const ratio = Math.min(window.devicePixelRatio, 2);
        canvas.style.width = `${canvas.width / ratio}px`;
        canvas.style.height = `${canvas.height / ratio}px`;
        box.current?.replaceChildren(canvas);
      }),
    [cache, page],
  );
  return <div ref={box} className="pdf-thumbnail-box" />;
}

export function Thumbnails({ pdf, state }: { readonly pdf: PdfController; readonly state: PdfState }) {
  const { document, pageCount } = state;
  const { page: current, rotation } = state.view;
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0 });
  const cache = useMemo(() => (document ? new ThumbnailCache(pdf, document) : null), [pdf, document, rotation]);
  useEffect(() => () => cache?.stop(), [cache]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => setView({ top: element.scrollTop, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  // The current page stays in view, without moving when it already is.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const top = (current - 1) * ROW_HEIGHT;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + ROW_HEIGHT > element.scrollTop + element.clientHeight) element.scrollTop = top + ROW_HEIGHT - element.clientHeight;
  }, [current, view.height]);

  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - EXTRA_ROWS);
  const last = Math.min(pageCount, Math.ceil((view.top + view.height) / ROW_HEIGHT) + EXTRA_ROWS);
  return (
    <div
      ref={scroller}
      className="pdf-thumbnails"
      onScroll={(event) => setView({ top: event.currentTarget.scrollTop, height: event.currentTarget.clientHeight })}
    >
      <div style={{ height: pageCount * ROW_HEIGHT, position: 'relative' }}>
        {cache &&
          Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i + 1).map((page) => (
            <button
              key={page}
              type="button"
              className="pdf-thumbnail"
              aria-label={`Page ${page}`}
              aria-current={page === current ? 'page' : undefined}
              style={{ top: (page - 1) * ROW_HEIGHT, height: ROW_HEIGHT }}
              onClick={() => pdf.goToPage(page)}
            >
              <Thumbnail cache={cache} page={page} />
              <span>{page.toLocaleString()}</span>
            </button>
          ))}
      </div>
    </div>
  );
}
