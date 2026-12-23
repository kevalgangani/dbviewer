import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { HostMessage, WebviewKind, WebviewMessage } from '../shared/protocol';
import { showError } from '../util/log';

export function webviewOptions(extensionUri: vscode.Uri): vscode.WebviewPanelOptions & vscode.WebviewOptions {
  return {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist')],
  };
}

const DEFAULT_NULL_TEXT = 'NULL';
const MAX_NULL_TEXT = 20;

function escapeAttribute(text: string): string {
  return text.replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c] ?? c);
}

/** The `dataStudio.grid.nullText` setting, trimmed to a short label. */
function nullText(): string {
  const value = vscode.workspace.getConfiguration('dataStudio').get<unknown>('grid.nullText', DEFAULT_NULL_TEXT);
  const text = typeof value === 'string' ? value.trim().slice(0, MAX_NULL_TEXT) : '';
  return text || DEFAULT_NULL_TEXT;
}

/** Page shell for the shared React bundle, locked down with a nonce-based CSP. */
export function renderHtml(webview: vscode.Webview, extensionUri: vscode.Uri, kind: WebviewKind): string {
  const nonce = randomBytes(16).toString('base64');
  return pageShell(webview, extensionUri, 'webview', nonce, kind, [
    `script-src 'nonce-${nonce}'`,
    `font-src ${webview.cspSource}`,
    // The ER diagram draws its SVG export onto a canvas through a data: image to save it as PNG.
    'img-src data:',
  ]);
}

/**
 * Page shell for the PDF viewer, which has its own bundle so that other pages don't load the PDF engine.
 * The engine needs more than the other pages: background workers (VS Code only allows them from blob: URLs),
 * WebAssembly for some image formats, and its fonts and character maps from dist/pdfjs.
 */
export function renderPdfHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const nonce = randomBytes(16).toString('base64');
  return pageShell(webview, extensionUri, 'pdf', nonce, 'pdfViewer', [
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval' blob:`,
    'worker-src blob:',
    `connect-src ${webview.cspSource}`,
    `font-src ${webview.cspSource} data: blob:`,
    `img-src ${webview.cspSource} data: blob:`,
  ]);
}

function pageShell(webview: vscode.Webview, extensionUri: vscode.Uri, bundle: 'webview' | 'pdf', nonce: string, kind: WebviewKind | 'pdfViewer', policy: readonly string[]): string {
  const inDist = (name: string): vscode.Uri => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', name));
  const script = inDist(`${bundle}.js`);
  const style = inDist(`${bundle}.css`);
  const csp = ["default-src 'none'", `style-src ${webview.cspSource} 'nonce-${nonce}'`, ...policy].join('; ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style}">
</head>
<body data-kind="${kind}" data-nonce="${nonce}" data-null-text="${escapeAttribute(nullText())}"${bundle === 'pdf' ? ` data-assets="${inDist('pdfjs')}"` : ''}>
<div id="root"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}

/** Typed wrapper so panels only send and receive core protocol messages. */
export function bindPanel(
  panel: vscode.WebviewPanel,
  onMessage: (message: WebviewMessage) => void | Promise<void>,
): { post: (message: HostMessage) => void; disposable: vscode.Disposable } {
  return bindFeaturePanel<WebviewMessage, HostMessage>(panel, (message) =>
    message.type === 'copyToClipboard' ? copyToClipboard(message.text) : onMessage(message),
  );
}

/** Largest text the grid may ask the host to put on the clipboard. */
const MAX_CLIPBOARD_CHARS = 64 * 1024 * 1024;

/** Clipboard fallback for webviews, shared by every panel with a grid. */
export async function copyToClipboard(text: unknown): Promise<void> {
  if (typeof text !== 'string' || text.length > MAX_CLIPBOARD_CHARS) {
    return;
  }
  await vscode.env.clipboard.writeText(text);
}

/**
 * Like bindPanel, for feature panels with their own message types (`In` from the webview, `Out` to it).
 * Incoming messages are untrusted: handlers must validate every field they use.
 */
export function bindFeaturePanel<In extends { readonly type: string }, Out>(
  panel: vscode.WebviewPanel,
  onMessage: (message: In) => void | Promise<void>,
): { post: (message: Out) => void; disposable: vscode.Disposable } {
  const disposable = panel.webview.onDidReceiveMessage((raw: unknown) => {
    if (typeof raw !== 'object' || raw === null || typeof (raw as { type?: unknown }).type !== 'string') {
      return;
    }
    void Promise.resolve(onMessage(raw as In)).catch((error: unknown) => {
      showError('Request failed', error);
    });
  });
  return {
    post: (message) => {
      void panel.webview.postMessage(message);
    },
    disposable,
  };
}
