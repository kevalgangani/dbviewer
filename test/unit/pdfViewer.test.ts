import { describe, expect, it } from 'vitest';
import { readPng, readTable, readView } from '../../src/features/pdfViewer/messages';
import { PdfViewStore } from '../../src/features/pdfViewer/viewStore';
import { DEFAULT_PDF_VIEW, type PdfView } from '../../src/shared/pdfViewerProtocol';

describe('readView', () => {
  it('keeps a valid view', () => {
    const view: PdfView = { page: 12, zoom: 1.5, rotation: 90, twoPages: true, sidebar: 'contents', darkPages: true, hand: true };
    expect(readView(view)).toEqual(view);
    expect(readView({ ...view, zoom: 'page-width' }).zoom).toBe('page-width');
  });

  it('replaces anything wrong or missing by its default', () => {
    for (const raw of [undefined, null, 'x', {}, { page: 0, zoom: 'huge', rotation: 45, twoPages: 1, sidebar: 'x' }, { page: 1.5, zoom: Number.NaN }, { zoom: 1000 }]) {
      expect(readView(raw)).toEqual(DEFAULT_PDF_VIEW);
    }
  });
});

describe('readPng', () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
  it('accepts PNG bytes only', () => {
    expect(readPng(png)).toEqual(png);
    expect(readPng(png.buffer)).toEqual(png);
    for (const raw of [undefined, 'png', [0x89], new Uint8Array(), Uint8Array.from([0x4d, 0x5a, 0, 0, 0, 0, 0, 0])]) expect(readPng(raw)).toBeUndefined();
  });
});

describe('readTable', () => {
  it('accepts rows of text only', () => {
    expect(readTable([['a', 'b'], ['c']])).toEqual([['a', 'b'], ['c']]);
    for (const raw of [undefined, [], [[]], ['a'], [['a', 1]], [['a'], null]]) expect(readTable(raw)).toBeUndefined();
  });
});

describe('PdfViewStore', () => {
  function store() {
    const values = new Map<string, unknown>();
    const memento = { get: (key: string) => values.get(key), update: async (key: string, value: unknown) => void values.set(key, value), keys: () => [...values.keys()] };
    return { values, views: new PdfViewStore(memento as never) };
  }

  it('remembers each file, and starts others with the defaults', async () => {
    const { views } = store();
    await views.save('file:///a.pdf', { ...DEFAULT_PDF_VIEW, page: 7 });
    await views.save('file:///b.pdf', { ...DEFAULT_PDF_VIEW, page: 9 });
    await views.save('file:///a.pdf', { ...DEFAULT_PDF_VIEW, page: 8 });
    expect(views.get('file:///a.pdf').page).toBe(8);
    expect(views.get('file:///b.pdf').page).toBe(9);
    expect(views.get('file:///c.pdf')).toEqual(DEFAULT_PDF_VIEW);
  });

  it('forgets the files used longest ago', async () => {
    const { views } = store();
    for (let i = 0; i <= 200; i++) await views.save(`file:///${i}.pdf`, { ...DEFAULT_PDF_VIEW, page: 5 });
    expect(views.get('file:///0.pdf').page).toBe(1);
    expect(views.get('file:///1.pdf').page).toBe(5);
  });

  it('survives damaged saved data', async () => {
    const { values, views } = store();
    values.set('dataStudio.pdfViewer.views', [null, 'x', ['file:///a.pdf', { page: 'x' }]]);
    expect(views.get('file:///a.pdf')).toEqual(DEFAULT_PDF_VIEW);
    await views.save('file:///a.pdf', { ...DEFAULT_PDF_VIEW, page: 3 });
    expect(views.get('file:///a.pdf').page).toBe(3);
  });
});
