import { ActionIcon, Box, Divider, Group, Menu, NativeSelect, Text, TextInput, Tooltip } from '@mantine/core';
import {
  IconBook2, IconChevronDown, IconChevronUp, IconDots, IconExternalLink, IconHandStop, IconInfoCircle, IconLayoutSidebar, IconMinus, IconMoon,
  IconPhotoDown, IconPlus, IconRotate, IconRotateClockwise, IconSearch, IconTable,
} from '@tabler/icons-react';
import { type ReactNode, useEffect, useState } from 'react';
import type { PdfView } from '../../../src/shared/pdfViewerProtocol';
import type { PdfController, PdfState } from './PdfController';

interface ToolProps {
  readonly label: string;
  readonly children: ReactNode;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  /** For tools that are on or off. */
  readonly pressed?: boolean;
}

function Tool({ label, children, onClick, disabled, pressed }: ToolProps) {
  return (
    <Tooltip label={label}>
      <ActionIcon variant={pressed ? 'light' : 'subtle'} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>{children}</ActionIcon>
    </Tooltip>
  );
}

function PageBox({ pdf, page, pageCount }: { readonly pdf: PdfController; readonly page: number; readonly pageCount: number }) {
  const [text, setText] = useState(String(page));
  useEffect(() => setText(String(page)), [page]);
  const go = () => {
    const wanted = Number(text);
    if (text.trim() && Number.isFinite(wanted)) pdf.goToPage(wanted);
    // A page that doesn't exist gives way to the one shown.
    setText(String(pdf.getState().view.page));
  };
  return (
    <Group gap={6} wrap="nowrap">
      <TextInput
        size="xs"
        w={52}
        aria-label="Page number"
        inputMode="numeric"
        styles={{ input: { textAlign: 'center' } }}
        value={text}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setText(event.currentTarget.value)}
        onBlur={go}
        onKeyDown={(event) => event.key === 'Enter' && go()}
      />
      <Text size="sm" c="dimmed" style={{ whiteSpace: 'nowrap' }}>of {pageCount.toLocaleString()}</Text>
    </Group>
  );
}

const PERCENTAGES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const FIT_NAMES = [{ value: 'auto', label: 'Automatic' }, { value: 'page-width', label: 'Fit width' }, { value: 'page-fit', label: 'Fit page' }];

function ZoomBox({ pdf, zoom, scale }: { readonly pdf: PdfController; readonly zoom: PdfView['zoom']; readonly scale: number }) {
  const percent = (value: number): string => `${Math.round(value * 100)}%`;
  const isFit = typeof zoom === 'string';
  const isOther = !isFit && !PERCENTAGES.includes(zoom);
  return (
    <NativeSelect
      size="xs"
      w={150}
      aria-label="Zoom"
      value={String(zoom)}
      onChange={(event) => {
        const { value } = event.currentTarget;
        pdf.setZoom(FIT_NAMES.some((fit) => fit.value === value) ? (value as PdfView['zoom']) : Number(value));
      }}
      data={[
        ...FIT_NAMES.map((fit) => (fit.value === zoom ? { ...fit, label: `${fit.label} (${percent(scale)})` } : fit)),
        ...(isOther ? [{ value: String(zoom), label: percent(zoom) }] : []),
        ...PERCENTAGES.map((value) => ({ value: String(value), label: percent(value) })),
      ]}
    />
  );
}

export interface PdfToolbarProps {
  readonly pdf: PdfController;
  readonly state: PdfState;
  readonly finding: boolean;
  readonly canOpenExternally: boolean;
  readonly onFind: () => void;
  readonly onSaveImage: () => void;
  readonly onTables: () => void;
  readonly onDetails: () => void;
  readonly onOpenExternally: () => void;
}

export function PdfToolbar({ pdf, state, finding, canOpenExternally, onFind, onSaveImage, onTables, onDetails, onOpenExternally }: PdfToolbarProps) {
  const { view, pageCount, scale } = state;
  const sidebarOpen = view.sidebar !== 'closed';
  return (
    <Group gap="xs" px="sm" py={6} className="toolbar" role="toolbar" aria-label="PDF tools">
      <Tool label={sidebarOpen ? 'Hide the sidebar' : 'Show the sidebar'} pressed={sidebarOpen} onClick={() => pdf.setLook({ sidebar: sidebarOpen ? 'closed' : 'pages' })}>
        <IconLayoutSidebar size={16} />
      </Tool>
      <Divider orientation="vertical" />
      <Group gap={4} wrap="nowrap">
        <Tool label="Previous page" disabled={view.page <= 1} onClick={() => pdf.previousPage()}><IconChevronUp size={16} /></Tool>
        <Tool label="Next page" disabled={view.page >= pageCount} onClick={() => pdf.nextPage()}><IconChevronDown size={16} /></Tool>
        <PageBox pdf={pdf} page={view.page} pageCount={pageCount} />
      </Group>
      <Divider orientation="vertical" />
      <Group gap={4} wrap="nowrap">
        <Tool label="Zoom out" onClick={() => pdf.zoomBy(-1)}><IconMinus size={16} /></Tool>
        <ZoomBox pdf={pdf} zoom={view.zoom} scale={scale} />
        <Tool label="Zoom in" onClick={() => pdf.zoomBy(1)}><IconPlus size={16} /></Tool>
      </Group>
      <Divider orientation="vertical" />
      <Group gap={4} wrap="nowrap">
        <Tool label="Rotate clockwise" onClick={() => pdf.rotate(90)}><IconRotateClockwise size={16} /></Tool>
        <Tool label="Two pages side by side" pressed={view.twoPages} onClick={() => pdf.setTwoPages(!view.twoPages)}><IconBook2 size={16} /></Tool>
        <Tool label="Dark pages" pressed={view.darkPages} onClick={() => pdf.setLook({ darkPages: !view.darkPages })}><IconMoon size={16} /></Tool>
        <Tool label="Drag to move the page" pressed={view.hand} onClick={() => pdf.setLook({ hand: !view.hand })}><IconHandStop size={16} /></Tool>
      </Group>
      <Box style={{ flex: 1 }} />
      <Tool label="Find" pressed={finding} onClick={onFind}><IconSearch size={16} /></Tool>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon variant="subtle" aria-label="More"><IconDots size={16} /></ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconRotate size={14} />} onClick={() => pdf.rotate(-90)}>Rotate counterclockwise</Menu.Item>
          <Menu.Divider />
          <Menu.Item leftSection={<IconTable size={14} />} onClick={onTables}>Tables on this page…</Menu.Item>
          <Menu.Item leftSection={<IconPhotoDown size={14} />} onClick={onSaveImage}>Save this page as an image…</Menu.Item>
          {canOpenExternally && (
            <Menu.Item leftSection={<IconExternalLink size={14} />} onClick={onOpenExternally}>Print in your PDF app</Menu.Item>
          )}
          <Menu.Divider />
          <Menu.Item leftSection={<IconInfoCircle size={14} />} onClick={onDetails}>Document details</Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
}
