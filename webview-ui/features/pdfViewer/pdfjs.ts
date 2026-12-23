/** The PDF engine. Its viewer parts read the engine from a global when they load, so it is set before them. */
import * as pdfjs from 'pdfjs-dist';

(globalThis as { pdfjsLib?: typeof pdfjs }).pdfjsLib = pdfjs;

export { pdfjs };

const assets = (): string => document.body.dataset.assets ?? '';

let workers: Promise<void> | undefined;

/** VS Code only starts workers from blob: URLs, so the scripts are fetched first. */
function startWorkers(): Promise<void> {
  const blobUrl = async (name: string): Promise<string> => {
    const response = await fetch(`${assets()}/${name}`);
    if (!response.ok) throw new Error(`${name} could not be loaded.`);
    return URL.createObjectURL(new Blob([await response.text()], { type: 'text/javascript' }));
  };
  workers ??= Promise.all([blobUrl('pdf.worker.min.mjs'), blobUrl('pdf.renderer.min.mjs')]).then(([parser, renderer]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = parser;
    pdfjs.GlobalWorkerOptions.rendererSrc = renderer;
  });
  return workers;
}

/** Starts reading a PDF. The bytes move to the worker: they can't be used afterwards. */
export async function openPdf(bytes: Uint8Array): Promise<pdfjs.PDFDocumentLoadingTask> {
  await startWorkers();
  return pdfjs.getDocument({
    data: bytes,
    cMapUrl: `${assets()}/cmaps/`,
    standardFontDataUrl: `${assets()}/standard_fonts/`,
    wasmUrl: `${assets()}/wasm/`,
    iccUrl: `${assets()}/iccs/`,
    // Workers can't load the extension's files themselves; the page does it for them.
    useWorkerFetch: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
}
