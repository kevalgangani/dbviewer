import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import { writeAtomically } from '../../export/atomicFile';
import { delimitedLine } from '../../export/format';
import type { PdfHostMessage, PdfPageStatus, PdfView, PdfWebviewMessage } from '../../shared/pdfViewerProtocol';
import { errorMessage } from '../../util/errors';
import { log } from '../../util/log';
import { bindFeaturePanel, copyToClipboard, renderPdfHtml, webviewOptions } from '../../webview/html';
import type { FeatureContext } from '../context';
import { fileSystemMessage } from '../openedFiles/errors';
import { fileFacts, watchFile } from '../openedFiles/watchFile';
import { isPageNumber, readPng, readTable, readView } from './messages';
import type { PdfViewStore } from './viewStore';

/** The page holds the whole file in memory. */
export const MAX_FILE_BYTES = 500 * 1024 * 1024;
/** Scrolling changes the view all the time. */
const SAVE_VIEW_DELAY_MS = 500;

/** What the e2e tests can see of an open viewer. */
export interface PdfViewerStatus {
  readonly uri: vscode.Uri;
  readonly view: PdfView;
  readonly shown: PdfPageStatus | undefined;
  /** How often the file was read. */
  readonly loads: number;
  /** Handles a message as if the page had sent it. */
  readonly send: (message: PdfWebviewMessage) => Promise<void>;
}

/** One tab showing a PDF file. The host reads it and hands it to the page, which parses it in a background worker. */
export class PdfViewerPage {
  private readonly post: (message: PdfHostMessage) => void;
  private readonly disposables: vscode.Disposable[] = [];
  private view: PdfView;
  private viewTimer: NodeJS.Timeout | undefined;
  private shown: PdfPageStatus | undefined;
  /** A newer load or the close of the tab ends a load. */
  private loads = 0;
  private loading = false;
  /** The file's time and size when it was last read; undefined when there was no file. */
  private loadedVersion: string | undefined;

  constructor(
    ctx: FeatureContext,
    panel: vscode.WebviewPanel,
    private readonly uri: vscode.Uri,
    private readonly views: PdfViewStore,
  ) {
    this.view = views.get(uri.toString());
    const { enableScripts, localResourceRoots } = webviewOptions(ctx.extensionUri);
    panel.webview.options = { enableScripts, localResourceRoots };
    const binding = bindFeaturePanel<PdfWebviewMessage, PdfHostMessage>(panel, (message) => this.handle(message));
    this.post = binding.post;
    this.disposables.push(binding.disposable, watchFile(panel, uri, () => void this.loadIfChanged()));
    panel.onDidDispose(() => this.dispose());
    // The page asks for the file when it is ready.
    panel.webview.html = renderPdfHtml(panel.webview, ctx.extensionUri);
  }

  status(): PdfViewerStatus {
    return { uri: this.uri, view: this.view, shown: this.shown, loads: this.loads, send: (message) => this.handle(message) };
  }

  private dispose(): void {
    this.loads += 1;
    if (this.viewTimer) this.saveView();
    this.disposables.forEach((d) => d.dispose());
  }

  private get fileName(): string {
    return basename(this.uri.path);
  }

  private get canOpenExternally(): boolean {
    return this.uri.scheme === 'file' && vscode.env.remoteName === undefined && vscode.env.uiKind === vscode.UIKind.Desktop;
  }

  private async loadIfChanged(): Promise<void> {
    // Before the page asked for the file there is nothing to compare.
    if (this.loading || this.loads === 0) return;
    const { loads } = this;
    const now = await fileFacts(this.uri).catch(() => undefined);
    // Without a file, the pages read before stay.
    if (now && now.version !== this.loadedVersion && loads === this.loads) await this.load();
  }

  private async load(): Promise<void> {
    const load = ++this.loads;
    this.loading = true;
    this.post({ type: 'loading', fileName: this.fileName });
    try {
      const bytes = await this.readBytes();
      if (load !== this.loads) return;
      const file = {
        fileName: this.fileName,
        path: this.uri.scheme === 'file' ? this.uri.fsPath : this.uri.toString(true),
        sizeBytes: bytes.length,
        canOpenExternally: this.canOpenExternally,
      };
      this.post({ type: 'file', file, bytes, view: this.view });
    } catch (error) {
      if (load !== this.loads) return;
      log.warn(`Opening ${this.uri.fsPath} failed: ${errorMessage(error)}`);
      this.post({ type: 'failed', fileName: this.fileName, message: fileSystemMessage(error) ?? errorMessage(error) });
    } finally {
      if (load === this.loads) this.loading = false;
    }
  }

  private async readBytes(): Promise<Uint8Array> {
    this.loadedVersion = undefined;
    // From before reading: a change during it must count as a later one.
    const { size, version } = await fileFacts(this.uri);
    this.loadedVersion = version;
    if (size > MAX_FILE_BYTES) {
      const megabytes = (n: number): string => `${Math.round(n / (1024 * 1024)).toLocaleString('en-US')} MB`;
      throw new Error(`This file is ${megabytes(size)}. The PDF viewer opens files of up to ${megabytes(MAX_FILE_BYTES)}.`);
    }
    const bytes = this.uri.scheme === 'file' ? await readFile(this.uri.fsPath) : await vscode.workspace.fs.readFile(this.uri);
    // A plain array with memory of its own: a Buffer can be a small part of a shared one, which would be sent whole.
    return bytes.byteLength === bytes.buffer.byteLength ? new Uint8Array(bytes.buffer) : new Uint8Array(bytes);
  }

  private saveView(): void {
    clearTimeout(this.viewTimer);
    this.viewTimer = undefined;
    void this.views.save(this.uri.toString(), this.view);
  }

  private async handle(message: PdfWebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
      case 'reload':
        return this.load();
      case 'view':
        this.view = readView(message.view);
        this.viewTimer ??= setTimeout(() => this.saveView(), SAVE_VIEW_DELAY_MS);
        return;
      case 'status':
        this.shown = message.status;
        return;
      case 'openExternally':
        if (this.canOpenExternally && !(await vscode.env.openExternal(this.uri))) throw new Error('No program on this computer opened the file.');
        return;
      case 'savePageImage': {
        const png = readPng(message.png);
        if (png && isPageNumber(message.page)) await this.saveAs(`page ${message.page}.png`, { 'PNG image': ['png'] }, png);
        return;
      }
      case 'saveTable': {
        const rows = readTable(message.rows);
        if (!rows || !isPageNumber(message.page)) return;
        const text = rows.map((row) => delimitedLine(row, ',')).join('');
        const saved = await this.saveAs(`page ${message.page}.csv`, { CSV: ['csv'] }, Buffer.from(text));
        if (saved) await vscode.commands.executeCommand('vscode.open', saved, vscode.ViewColumn.Beside);
        return;
      }
      case 'copyToClipboard':
        return copyToClipboard(message.text);
    }
  }

  /** Asks where to save, suggesting a name beside the PDF. */
  private async saveAs(suffix: string, filters: Record<string, string[]>, bytes: Uint8Array): Promise<vscode.Uri | undefined> {
    const name = `${this.fileName.replace(/\.pdf$/i, '')} - ${suffix}`;
    const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.joinPath(this.uri, '..', name), filters });
    if (!target) return undefined;
    if (target.scheme === 'file') await writeAtomically(target.fsPath, (temporary) => writeFile(temporary, bytes));
    else await vscode.workspace.fs.writeFile(target, bytes);
    this.post({ type: 'saved', fileName: basename(target.path) });
    return target;
  }
}
