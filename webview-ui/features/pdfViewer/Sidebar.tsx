import { ActionIcon, Loader, SegmentedControl, Text } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useState } from 'react';
import type { OutlineItem, PdfController, PdfState } from './PdfController';
import { Thumbnails } from './Thumbnails';

function OutlineRow({ pdf, item, depth }: { readonly pdf: PdfController; readonly item: OutlineItem; readonly depth: number }) {
  // Closed parts are not rendered, so tables of contents with thousands of entries stay quick.
  const [open, setOpen] = useState(false);
  const title = item.title.trim() || 'Untitled';
  const Chevron = open ? IconChevronDown : IconChevronRight;
  return (
    <li>
      <div className="pdf-outline-row" style={{ paddingLeft: depth * 14 }}>
        {item.items.length > 0 ? (
          <ActionIcon size="xs" variant="subtle" color="gray" aria-label={open ? `Close ${title}` : `Open ${title}`} aria-expanded={open} onClick={() => setOpen(!open)}>
            <Chevron size={14} />
          </ActionIcon>
        ) : (
          <span className="pdf-outline-gap" />
        )}
        {item.url ? (
          <a href={item.url} title={item.url}>{title}</a>
        ) : (
          <button type="button" title={title} onClick={() => pdf.follow(item)}>{title}</button>
        )}
      </div>
      {open && <Outline pdf={pdf} items={item.items} depth={depth + 1} />}
    </li>
  );
}

function Outline({ pdf, items, depth }: { readonly pdf: PdfController; readonly items: readonly OutlineItem[]; readonly depth: number }) {
  return (
    <ul className="pdf-outline">
      {items.map((item, i) => <OutlineRow key={i} pdf={pdf} item={item} depth={depth} />)}
    </ul>
  );
}

function Contents({ pdf, outline }: { readonly pdf: PdfController; readonly outline: PdfState['outline'] }) {
  if (!outline) return <Loader size="xs" m="md" />;
  if (outline.length === 0) return <Text size="sm" c="dimmed" p="md">This PDF has no table of contents.</Text>;
  return <div className="pdf-contents"><Outline pdf={pdf} items={outline} depth={0} /></div>;
}

export function Sidebar({ pdf, state }: { readonly pdf: PdfController; readonly state: PdfState }) {
  const { sidebar } = state.view;
  return (
    <aside className="pdf-sidebar" aria-label="Sidebar">
      <SegmentedControl
        size="xs"
        m={8}
        value={sidebar}
        onChange={(value) => pdf.setLook({ sidebar: value as 'pages' | 'contents' })}
        data={[{ value: 'pages', label: 'Pages' }, { value: 'contents', label: 'Contents' }]}
      />
      {sidebar === 'pages' ? <Thumbnails pdf={pdf} state={state} /> : <Contents key={state.document?.fingerprints[0]} pdf={pdf} outline={state.outline} />}
    </aside>
  );
}
