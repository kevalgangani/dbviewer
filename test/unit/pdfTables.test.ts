import { describe, expect, it } from 'vitest';
import { findTables, type TextPiece } from '../../webview-ui/features/pdfViewer/tables';

const piece = (text: string, x: number, y: number, width = text.length * 5): TextPiece => ({ text, x, y, width, height: 10 });

describe('findTables', () => {
  it('reads rows and columns, and leaves missing cells empty', () => {
    const tables = findTables([
      piece('A title above', 50, 20),
      piece('Region', 50, 60), piece('Units', 150, 60), piece('Total', 250, 60),
      piece('North', 50, 75), piece('12', 165, 75), piece('300', 260, 75),
      piece('South', 50, 90), piece('41', 260, 90),
    ]);
    expect(tables).toEqual([[['Region', 'Units', 'Total'], ['North', '12', '300'], ['South', '', '41']]]);
  });

  it('joins the pieces of one cell, with a space only where there is a gap', () => {
    const [table] = findTables([
      piece('Sou', 50, 60, 15), piece('th', 65, 60, 10), piece('East', 79, 60), piece('1', 200, 60),
      piece('North', 50, 75), piece('2', 200, 75),
    ]);
    expect(table).toEqual([['South East', '1'], ['North', '2']]);
  });

  it('adds a line of continued text to the row above', () => {
    const [table] = findTables([
      piece('1', 50, 60), piece('A long', 150, 60),
      piece('description', 150, 72),
      piece('2', 50, 90), piece('Short', 150, 90),
    ]);
    expect(table).toEqual([['1', 'A long description'], ['2', 'Short']]);
  });

  it('keeps tables that are far apart separate', () => {
    const rows = (y: number): TextPiece[] => [piece('a', 50, y), piece('b', 150, y), piece('c', 50, y + 15), piece('d', 150, y + 15)];
    expect(findTables([...rows(50), ...rows(300)])).toHaveLength(2);
  });

  it('puts text a little above or below the line in the same row', () => {
    expect(findTables([piece('a', 50, 60), piece('b', 150, 62), piece('c', 50, 80), piece('d', 150, 79)])).toEqual([[['a', 'b'], ['c', 'd']]]);
  });

  it('finds nothing in plain text or on an empty page', () => {
    expect(findTables([piece('One line of text', 50, 50), piece('and another line', 50, 65)])).toEqual([]);
    expect(findTables([])).toEqual([]);
  });
});
