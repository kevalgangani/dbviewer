import type * as vscode from 'vscode';
import type { PdfView } from '../../shared/pdfViewerProtocol';
import { readView } from './messages';

const KEY = 'dataStudio.pdfViewer.views';
const MAX_FILES = 200;

/** Remembers how the user was looking at each PDF, for the files used last. */
export class PdfViewStore {
  constructor(private readonly memento: vscode.Memento) {}

  private entries(): readonly (readonly [string, unknown])[] {
    const saved = this.memento.get<unknown>(KEY);
    return Array.isArray(saved) ? saved.filter((entry): entry is [string, unknown] => Array.isArray(entry) && typeof entry[0] === 'string') : [];
  }

  get(uri: string): PdfView {
    return readView(this.entries().find(([key]) => key === uri)?.[1]);
  }

  async save(uri: string, view: PdfView): Promise<void> {
    await this.memento.update(KEY, [[uri, view], ...this.entries().filter(([key]) => key !== uri)].slice(0, MAX_FILES));
  }
}
