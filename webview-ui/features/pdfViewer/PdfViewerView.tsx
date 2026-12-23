import { Alert, Button, Group, Loader, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertCircle, IconRefresh } from '@tabler/icons-react';
import { type PointerEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PdfFileInfo, PdfHostMessage, PdfWebviewMessage } from '../../../src/shared/pdfViewerProtocol';
import { postMessage, useMessages } from '../../vscode';
import { DetailsDialog, PasswordForm, TablesDialog } from './Dialogs';
import { FindBar } from './FindBar';
import { PdfController } from './PdfController';
import { PdfToolbar } from './PdfToolbar';
import { Sidebar } from './Sidebar';

const send = (message: PdfWebviewMessage): void => postMessage(message);
const STATUS_DELAY_MS = 200;

/** Dragging moves the page. */
function useHand(on: boolean) {
  const start = useRef<{ readonly x: number; readonly y: number; readonly left: number; readonly top: number } | null>(null);
  const stop = () => (start.current = null);
  if (!on) return {};
  return {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || (event.target as Element).closest('a')) return;
      const { scrollLeft: left, scrollTop: top } = event.currentTarget;
      start.current = { x: event.clientX, y: event.clientY, left, top };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (!start.current) return;
      event.currentTarget.scrollLeft = start.current.left + start.current.x - event.clientX;
      event.currentTarget.scrollTop = start.current.top + start.current.y - event.clientY;
    },
    onPointerUp: stop,
    onPointerCancel: stop,
  };
}

/** Custom editor for PDF files. */
export function PdfViewerView() {
  const [pdf] = useState(() => new PdfController());
  const state = useSyncExternalStore(pdf.subscribe, pdf.getState);
  const [file, setFile] = useState<PdfFileInfo | null>(null);
  const [fileName, setFileName] = useState('');
  const [finding, setFinding] = useState(false);
  const [dialog, setDialog] = useState<'details' | 'tables' | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const { view, phase, document } = state;
  const hand = useHand(view.hand);

  // Before the page says it is ready: the file can arrive right after.
  useEffect(() => {
    pdf.attach(container.current!);
    return () => pdf.destroy();
  }, [pdf]);

  useMessages<PdfHostMessage>((message) => {
    switch (message.type) {
      case 'loading':
        setFileName(message.fileName);
        pdf.loading();
        return;
      case 'file':
        setFile(message.file);
        void pdf.open(new Uint8Array(message.bytes), message.view);
        return;
      case 'failed':
        pdf.fail(message.message);
        return;
      case 'saved':
        notifications.show({ message: `Saved ${message.fileName}` });
        return;
    }
  });

  useEffect(() => {
    if (document) send({ type: 'view', view });
  }, [document, view]);

  useEffect(() => {
    const report = () =>
      send({
        type: 'status',
        status: {
          phase, page: view.page, pageCount: state.pageCount, message: state.message, drawnPages: pdf.drawnPages,
          thumbnails: window.document.querySelectorAll('.pdf-thumbnail canvas').length,
        },
      });
    report();
    // Again once the pages around it are drawn.
    const timers = [1, 5, 15].map((times) => setTimeout(report, times * STATUS_DELAY_MS));
    return () => timers.forEach(clearTimeout);
  }, [phase, view.page, view.sidebar, state.pageCount, state.message]);

  const openFind = () => {
    setFinding(true);
    findInput.current?.select();
  };
  const closeFind = () => {
    setFinding(false);
    pdf.closeFind();
    container.current?.focus();
  };

  useEffect(() => {
    if (phase !== 'ready') return;
    const keys: Readonly<Record<string, () => void>> = {
      f: openFind,
      '=': () => pdf.zoomBy(1),
      '+': () => pdf.zoomBy(1),
      '-': () => pdf.zoomBy(-1),
      '0': () => pdf.setZoom('auto'),
    };
    const press = (event: KeyboardEvent) => {
      const action = (event.metaKey || event.ctrlKey) && !event.altKey ? keys[event.key.toLowerCase()] : undefined;
      if (!action) return;
      // VS Code would zoom its whole window, or search with its own box.
      event.preventDefault();
      event.stopPropagation();
      action();
    };
    window.addEventListener('keydown', press, true);
    return () => window.removeEventListener('keydown', press, true);
  }, [pdf, phase]);

  const saveImage = async () => {
    const { page } = pdf.getState().view;
    try {
      send({ type: 'savePageImage', page, png: await pdf.pageImage(page) });
    } catch (error) {
      notifications.show({ color: 'red', message: error instanceof Error ? error.message : String(error) });
    }
  };

  let cover: ReactNode = null;
  if (phase === 'password') {
    cover = <PasswordForm key={String(state.wrongPassword)} fileName={file?.fileName ?? fileName} wrong={state.wrongPassword} onEnter={(password) => pdf.enterPassword(password)} />;
  } else if (phase === 'loading') {
    cover = (
      <Stack align="center" gap="xs">
        <Loader size="sm" />
        {fileName && <Text size="sm" c="dimmed">Opening {fileName}…</Text>}
      </Stack>
    );
  } else if (phase === 'failed' && !document) {
    cover = (
      <Stack gap="md" maw={560} p="lg">
        <Text fw={600} style={{ overflowWrap: 'anywhere' }}>{fileName}</Text>
        <Alert color="yellow" icon={<IconAlertCircle size={16} />}><Text size="sm">{state.message}</Text></Alert>
        <Group><Button size="xs" variant="default" leftSection={<IconRefresh size={14} />} onClick={() => send({ type: 'reload' })}>Try again</Button></Group>
      </Stack>
    );
  }

  return (
    <Stack gap={0} h="100%">
      {document && file && (
        <PdfToolbar
          pdf={pdf}
          state={state}
          finding={finding}
          canOpenExternally={file.canOpenExternally}
          onFind={finding ? closeFind : openFind}
          onSaveImage={() => void saveImage()}
          onTables={() => setDialog('tables')}
          onDetails={() => setDialog('details')}
          onOpenExternally={() => send({ type: 'openExternally' })}
        />
      )}
      {document && finding && <FindBar pdf={pdf} result={state.find} input={findInput} onClose={closeFind} />}
      {document && phase === 'failed' && (
        <Alert color="yellow" variant="light" radius={0} py={6} icon={<IconAlertCircle size={16} />}>
          <Text size="sm">The file changed, but the new version can't be shown. {state.message}</Text>
        </Alert>
      )}
      <div className="pdf-body">
        {document && view.sidebar !== 'closed' && <Sidebar pdf={pdf} state={state} />}
        <div className={`pdf-pages${view.darkPages ? ' dark' : ''}${view.hand ? ' hand' : ''}`}>
          <div ref={container} className="pdf-scroll" tabIndex={0} aria-label="Pages" {...hand}>
            <div className="pdfViewer" />
          </div>
        </div>
        {cover && <div className="pdf-cover">{cover}</div>}
      </div>
      {dialog === 'details' && file && <DetailsDialog state={state} file={file} onClose={() => setDialog(null)} />}
      {dialog === 'tables' && (
        <TablesDialog
          pdf={pdf}
          page={view.page}
          onSave={(rows) => send({ type: 'saveTable', page: view.page, rows })}
          onCopy={(rows) => {
            // Tabs and line breaks separate cells when pasted into a spreadsheet.
            send({ type: 'copyToClipboard', text: rows.map((row) => row.map((cell) => cell.replace(/\s+/g, ' ')).join('\t')).join('\n') });
            notifications.show({ message: 'Copied the table' });
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </Stack>
  );
}
