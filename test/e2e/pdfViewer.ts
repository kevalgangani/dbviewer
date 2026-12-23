/** PDF files opened from the Explorer. What the page reports proves that its workers and files load under VS Code's rules. */
import * as assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { DataStudioApi } from '../../src/extension';
import type { PdfViewerStatus } from '../../src/features/pdfViewer/page';
import { DEFAULT_PDF_VIEW } from '../../src/shared/pdfViewerProtocol';
import { makePdf, numberedPages } from '../helpers/pdf';

export function definePdfViewerTests(api: () => Promise<DataStudioApi>): void {
  suite('PDF files from the Explorer', function () {
    this.timeout(60_000);
    const dir = mkdtempSync(join(tmpdir(), 'ds-e2e-pdf-'));
    const file = join(dir, 'report [2026].pdf');
    writeFileSync(file, makePdf(numberedPages(300)));
    const open = (path: string): Thenable<unknown> => vscode.commands.executeCommand('vscode.open', vscode.Uri.file(path));
    const closeAll = (): Thenable<unknown> => vscode.commands.executeCommand('workbench.action.closeAllEditors');

    async function viewer(what: string, path: string, ready: (status: PdfViewerStatus) => boolean): Promise<PdfViewerStatus> {
      const { pdfFiles } = await api();
      const until = Date.now() + 30_000;
      for (;;) {
        const found = pdfFiles.viewers().find((status) => status.uri.fsPath === vscode.Uri.file(path).fsPath && ready(status));
        if (found) return found;
        if (Date.now() > until) throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(pdfFiles.viewers())}`);
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    suiteTeardown(closeAll);

    test('opens without a connection, and draws only the pages and previews near the first page', async () => {
      const { store } = await api();
      const before = store.list().length;
      await open(file);
      const { shown } = await viewer('the drawn pages', file, (s) => s.shown?.phase === 'ready' && s.shown.drawnPages > 0 && s.shown.thumbnails > 0);
      assert.equal(shown?.pageCount, 300);
      assert.ok(shown.drawnPages <= 20, `${shown.drawnPages} pages drawn`);
      assert.ok(shown.thumbnails <= 30, `${shown.thumbnails} previews drawn`);
      assert.equal(store.list().length, before, 'no connection was created');
    });

    test('opens at the page shown last', async () => {
      const page = await viewer('the file', file, (s) => s.shown?.phase === 'ready');
      await page.send({ type: 'view', view: { ...DEFAULT_PDF_VIEW, page: 250, zoom: 'page-fit' } });
      await closeAll();
      await open(file);
      const again = await viewer('page 250', file, (s) => s.shown?.phase === 'ready' && s.shown.page === 250 && s.shown.drawnPages > 0);
      assert.equal(again.view.zoom, 'page-fit');
    });

    test('shows changes to the file, staying on the page', async () => {
      writeFileSync(file, makePdf(numberedPages(260)));
      const changed = await viewer('the new version', file, (s) => s.shown?.pageCount === 260 && s.shown.phase === 'ready');
      assert.equal(changed.shown?.page, 250);
    });

    test('asks for the password of a protected file', async () => {
      const path = join(dir, 'locked.pdf');
      writeFileSync(path, makePdf(numberedPages(1), { password: 'open sesame' }));
      await open(path);
      await viewer('the question', path, (s) => s.shown?.phase === 'password');
    });

    test('explains damaged files, and opens them once they are repaired', async () => {
      const path = join(dir, 'broken.pdf');
      writeFileSync(path, 'not a PDF');
      await open(path);
      const page = await viewer('the explanation', path, (s) => s.shown?.phase === 'failed');
      assert.match(page.shown?.message ?? '', /isn't a PDF, or it is damaged/);
      writeFileSync(path, makePdf(numberedPages(2)));
      await viewer('the repaired file', path, (s) => s.shown?.phase === 'ready' && s.shown.pageCount === 2);
    });
  });
}
