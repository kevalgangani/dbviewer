import { ActionIcon, Checkbox, Group, Loader, Text, TextInput, Tooltip } from '@mantine/core';
import { IconChevronDown, IconChevronUp, IconSearch, IconX } from '@tabler/icons-react';
import { type Ref, useState } from 'react';
import type { FindOptions, FindResult, PdfController } from './PdfController';

function describe(result: FindResult): string {
  if (result.total === 0) return result.state === 'none' ? 'Not found' : '';
  return `${result.current.toLocaleString()} of ${result.total.toLocaleString()}`;
}

interface FindBarProps {
  readonly pdf: PdfController;
  readonly result: FindResult | null;
  readonly input: Ref<HTMLInputElement>;
  readonly onClose: () => void;
}

export function FindBar({ pdf, result, input, onClose }: FindBarProps) {
  const [options, setOptions] = useState<FindOptions>({ query: '', matchCase: false, wholeWords: false });
  const change = (part: Partial<FindOptions>) => {
    const next = { ...options, ...part };
    setOptions(next);
    pdf.find(next);
  };
  const nothing = !result || result.total === 0;
  return (
    <Group gap="xs" px="sm" py={6} className="toolbar" role="search">
      <TextInput
        ref={input}
        autoFocus
        size="xs"
        w={260}
        placeholder="Find in this PDF"
        aria-label="Find in this PDF"
        maxLength={500}
        leftSection={<IconSearch size={14} />}
        rightSection={result?.state === 'searching' ? <Loader size={12} /> : null}
        value={options.query}
        onChange={(event) => change({ query: event.currentTarget.value })}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          else if (event.key === 'Enter' && options.query) pdf.find(options, event.shiftKey ? 'previous' : 'next');
        }}
      />
      <Text size="sm" c={result?.state === 'none' ? 'var(--vscode-errorForeground)' : 'dimmed'} miw={70} role="status">
        {result ? describe(result) : ''}
      </Text>
      <Tooltip label="Previous match (Shift+Enter)">
        <ActionIcon variant="subtle" aria-label="Previous match" disabled={nothing} onClick={() => pdf.find(options, 'previous')}><IconChevronUp size={16} /></ActionIcon>
      </Tooltip>
      <Tooltip label="Next match (Enter)">
        <ActionIcon variant="subtle" aria-label="Next match" disabled={nothing} onClick={() => pdf.find(options, 'next')}><IconChevronDown size={16} /></ActionIcon>
      </Tooltip>
      <Checkbox size="xs" label="Match case" checked={options.matchCase} onChange={(event) => change({ matchCase: event.currentTarget.checked })} />
      <Checkbox size="xs" label="Whole words" checked={options.wholeWords} onChange={(event) => change({ wholeWords: event.currentTarget.checked })} />
      <Tooltip label="Close (Escape)">
        <ActionIcon variant="subtle" aria-label="Close search" onClick={onClose} ml="auto"><IconX size={16} /></ActionIcon>
      </Tooltip>
    </Group>
  );
}
