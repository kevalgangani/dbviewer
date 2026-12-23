import * as vscode from 'vscode';
import type { FeatureContext } from '../context';
import { PdfViewerPage, type PdfViewerStatus } from './page';
import { PdfViewStore } from './viewStore';

/** The custom editor contributed in package.json. */
export const PDF_VIEW_TYPE = 'dataStudio.pdfViewer';

const pages = new Set<PdfViewerPage>();

/** The viewers open right now, for the extension-host tests. */
export function pdfViewers(): readonly PdfViewerStatus[] {
  return [...pages].map((page) => page.status());
}

/** Opens PDF files. They need no connection, and are never written. */
export function register(ctx: FeatureContext): vscode.Disposable[] {
  const views = new PdfViewStore(ctx.context.globalState);
  const provider: vscode.CustomReadonlyEditorProvider = {
    openCustomDocument: (uri) => ({ uri, dispose: () => undefined }),
    resolveCustomEditor: ({ uri }, panel) => {
      const page = new PdfViewerPage(ctx, panel, uri, views);
      pages.add(page);
      panel.onDidDispose(() => pages.delete(page));
    },
  };
  return [
    vscode.window.registerCustomEditorProvider(PDF_VIEW_TYPE, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    }),
  ];
}
