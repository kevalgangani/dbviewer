import { Alert, Button, Group, Loader, Modal, PasswordInput, SegmentedControl, Stack, Table, Text } from '@mantine/core';
import { IconCopy, IconDeviceFloppy } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import type { PdfFileInfo } from '../../../src/shared/pdfViewerProtocol';
import { formatBytes } from '../monitor/format';
import type { PdfController, PdfState } from './PdfController';
import { pdfjs } from './pdfjs';
import type { Table as PdfTable } from './tables';

const MM_PER_POINT = 25.4 / 72;
const PREVIEW_ROWS = 200;

export function PasswordForm({ fileName, wrong, onEnter }: { readonly fileName: string; readonly wrong: boolean; readonly onEnter: (password: string) => void }) {
  const [password, setPassword] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onEnter(password);
      }}
    >
      <Stack gap="sm" w={320} maw="90vw">
        <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{fileName} needs a password.</Text>
        <PasswordInput
          autoFocus
          size="xs"
          label="Password"
          error={wrong ? 'This password is not right. Try again.' : undefined}
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
        <Group><Button size="xs" type="submit" disabled={!password}>Open</Button></Group>
      </Stack>
    </form>
  );
}

type Detail = readonly [name: string, value: string];

async function readDetails({ document, view, pageCount }: PdfState, file: PdfFileInfo): Promise<Detail[]> {
  if (!document) return [];
  const [{ info }, page] = await Promise.all([document.getMetadata(), document.getPage(view.page)]);
  const fields = info as Readonly<Record<string, unknown>>;
  const text = (key: string): string => (typeof fields[key] === 'string' ? fields[key].trim() : '');
  const date = (key: string): string => pdfjs.PDFDateString.toDateObject(text(key))?.toLocaleString() ?? '';
  const { width, height } = page.getViewport({ scale: 1 });
  const size = [width, height].map((points) => Math.round(points * MM_PER_POINT)).join(' × ');
  const details: Detail[] = [
    ['File', file.path],
    ['Size', formatBytes(file.sizeBytes)],
    ['Pages', pageCount.toLocaleString()],
    ['Size of this page', `${size} mm`],
    ['Title', text('Title')],
    ['Author', text('Author')],
    ['Subject', text('Subject')],
    ['Keywords', text('Keywords')],
    ['Created', date('CreationDate')],
    ['Changed', date('ModDate')],
    ['Made with', [text('Creator'), text('Producer')].filter(Boolean).join(', ')],
    ['PDF version', text('PDFFormatVersion')],
  ];
  return details.filter(([, value]) => value);
}

export function DetailsDialog({ state, file, onClose }: { readonly state: PdfState; readonly file: PdfFileInfo; readonly onClose: () => void }) {
  const [details, setDetails] = useState<readonly Detail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    readDetails(state, file).then(setDetails, (reason: unknown) => setError(String(reason)));
  }, []);
  return (
    <Modal opened onClose={onClose} title="Document details" size="lg">
      {error && <Alert color="red">{error}</Alert>}
      {!details && !error && <Loader size="sm" />}
      {details && (
        <dl className="pdf-details">
          {details.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
    </Modal>
  );
}

interface TablesDialogProps {
  readonly pdf: PdfController;
  readonly page: number;
  readonly onSave: (table: PdfTable) => void;
  readonly onCopy: (table: PdfTable) => void;
  readonly onClose: () => void;
}

export function TablesDialog({ pdf, page, onSave, onCopy, onClose }: TablesDialogProps) {
  const [tables, setTables] = useState<readonly PdfTable[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  useEffect(() => {
    pdf.tables(page).then(setTables, (reason: unknown) => setError(String(reason)));
  }, []);
  const table = tables?.[selected];
  return (
    <Modal opened onClose={onClose} title={`Tables on page ${page.toLocaleString()}`} size="xl">
      <Stack gap="sm">
        {error && <Alert color="red">{error}</Alert>}
        {!tables && !error && <Loader size="sm" />}
        {tables?.length === 0 && <Text size="sm">No table was found on this page. Scanned pages are pictures, so they have no text to read a table from.</Text>}
        {tables && tables.length > 1 && (
          <SegmentedControl size="xs" value={String(selected)} onChange={(value) => setSelected(Number(value))} data={tables.map((_, i) => ({ value: String(i), label: `Table ${i + 1}` }))} />
        )}
        {table && (
          <>
            <Text size="sm" c="dimmed">Rows and columns are worked out from where the text is, so check them before you use the data.</Text>
            <div className="pdf-table-preview">
              <Table withColumnBorders withTableBorder>
                <Table.Tbody>
                  {table.slice(0, PREVIEW_ROWS).map((row, i) => (
                    <Table.Tr key={i}>{row.map((cell, j) => <Table.Td key={j}>{cell}</Table.Td>)}</Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </div>
            <Group gap="xs">
              <Button size="xs" leftSection={<IconDeviceFloppy size={14} />} onClick={() => onSave(table)}>Save as CSV…</Button>
              <Button size="xs" variant="default" leftSection={<IconCopy size={14} />} onClick={() => onCopy(table)}>Copy</Button>
            </Group>
          </>
        )}
      </Stack>
    </Modal>
  );
}
