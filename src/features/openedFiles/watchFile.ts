import { stat } from 'node:fs/promises';
import * as vscode from 'vscode';

/** Programs often write a file in several steps. */
const CHANGE_DELAY_MS = 300;
/** How often a visible tab compares the file with what it read. */
const CHECK_INTERVAL_MS = 2000;

/** The file's size, and a text that changes whenever the file does. */
export async function fileFacts(uri: vscode.Uri): Promise<{ readonly size: number; readonly version: string }> {
  const { size, time } =
    uri.scheme === 'file'
      ? await stat(uri.fsPath).then((facts) => ({ size: facts.size, time: facts.mtimeMs }))
      : await vscode.workspace.fs.stat(uri).then((facts) => ({ size: facts.size, time: facts.mtime }));
  return { size, version: `${time}:${size}` };
}

/**
 * Calls `check` when the file may have changed, in an editor or by another program. VS Code reports changes
 * quickly, but not those from before its watcher has started, nor on some network drives. So a visible tab
 * is also checked regularly: `check` must compare the file's version itself.
 */
export function watchFile(panel: vscode.WebviewPanel, uri: vscode.Uri, check: () => void): vscode.Disposable {
  // Every file of the folder, because the name can contain characters with a meaning in patterns.
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), '*'), false, false, true);
  let changeTimer: NodeJS.Timeout | undefined;
  const changed = (other: vscode.Uri): void => {
    if (other.toString() !== uri.toString()) return;
    clearTimeout(changeTimer);
    changeTimer = setTimeout(check, CHANGE_DELAY_MS);
  };
  watcher.onDidChange(changed);
  watcher.onDidCreate(changed);
  const timer = setInterval(() => {
    if (panel.visible) check();
  }, CHECK_INTERVAL_MS);
  return vscode.Disposable.from(watcher, {
    dispose: () => {
      clearInterval(timer);
      clearTimeout(changeTimer);
    },
  });
}
