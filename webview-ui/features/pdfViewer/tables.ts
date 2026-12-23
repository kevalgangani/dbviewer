/** Finds tables in the text of a PDF page. PDFs only say where each piece of text is, so rows and columns are worked out from that. */

export interface TextPiece {
  readonly text: string;
  readonly x: number;
  /** Baseline, growing downwards. */
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Table = readonly (readonly string[])[];

interface Cell {
  text: string;
  readonly left: number;
  right: number;
}

interface Line {
  readonly y: number;
  readonly height: number;
  readonly cells: readonly Cell[];
}

/** Gaps, in text heights: up to a word space the text goes on; beyond a column gap a new cell starts. */
const WORD_GAP = 0.15;
const COLUMN_GAP = 0.9;
/** Lines further apart than this belong to different tables. */
const MAX_LINE_GAP = 3;
const MIN_ROWS = 2;

function toLines(pieces: readonly TextPiece[]): Line[] {
  const sorted = pieces.filter((piece) => piece.text.trim() && piece.height > 0).sort((a, b) => a.y - b.y || a.x - b.x);
  const groups: TextPiece[][] = [];
  for (const piece of sorted) {
    const group = groups.at(-1);
    if (group && piece.y - group[0].y <= Math.min(piece.height, group[0].height) * 0.5) group.push(piece);
    else groups.push([piece]);
  }
  return groups.map((group) => {
    const height = Math.max(...group.map((piece) => piece.height));
    const cells: Cell[] = [];
    for (const piece of [...group].sort((a, b) => a.x - b.x)) {
      const cell = cells.at(-1);
      const gap = cell ? piece.x - cell.right : Infinity;
      if (cell && gap <= height * COLUMN_GAP) {
        cell.text += (gap > height * WORD_GAP ? ' ' : '') + piece.text;
        cell.right = Math.max(cell.right, piece.x + piece.width);
      } else {
        cells.push({ text: piece.text, left: piece.x, right: piece.x + piece.width });
      }
    }
    return { y: group[0].y, height, cells };
  });
}

/** Lines that follow each other and have several cells. One line of continued text inside a table stays in it. */
function toBlocks(lines: readonly Line[]): Line[][] {
  const blocks: Line[][] = [];
  let block: Line[] = [];
  const close = (): void => {
    while (block.length > 0 && block[block.length - 1].cells.length < 2) block.pop();
    if (block.length >= MIN_ROWS) blocks.push(block);
    block = [];
  };
  for (const line of lines) {
    const previous = block.at(-1);
    if (previous && line.y - previous.y > MAX_LINE_GAP * Math.max(line.height, previous.height)) close();
    const continues = block.length > 0 && line.cells.length === 1 && line.cells[0].left > block[0].cells[0].right;
    if (line.cells.length >= 2 || continues) block.push(line);
    else close();
  }
  close();
  return blocks;
}

interface Column {
  left: number;
  right: number;
}

/** The parts of the page width that cells cover. Rows with few cells, such as titles across columns, don't count. */
function toColumns(block: readonly Line[]): Column[] {
  const widest = Math.max(...block.map((line) => line.cells.length));
  const spans = block
    .filter((line) => line.cells.length > widest / 2)
    .flatMap((line) => line.cells.map(({ left, right }) => ({ left, right })))
    .sort((a, b) => a.left - b.left);
  const columns: Column[] = [];
  for (const span of spans) {
    const column = columns.at(-1);
    if (column && span.left < column.right) column.right = Math.max(column.right, span.right);
    else columns.push(span);
  }
  return columns;
}

function columnOf(cell: Cell, columns: readonly Column[]): number {
  const distance = ({ left, right }: Column): number => Math.max(left - cell.right, cell.left - right);
  // The column it covers most, or else the nearest.
  return columns.reduce((best, column, i) => (distance(column) < distance(columns[best]) ? i : best), 0);
}

function toTable(block: readonly Line[]): string[][] {
  const columns = toColumns(block);
  const rows: string[][] = [];
  for (const line of block) {
    const previous = rows.at(-1);
    const row = line.cells.length === 1 && previous ? previous : columns.map(() => '');
    if (row !== previous) rows.push(row);
    for (const cell of line.cells) {
      const column = columnOf(cell, columns);
      row[column] = [row[column], cell.text.trim()].filter(Boolean).join(' ');
    }
  }
  return rows;
}

export function findTables(pieces: readonly TextPiece[]): Table[] {
  return toBlocks(toLines(pieces))
    .map(toTable)
    .filter((table) => table.length >= MIN_ROWS && table[0].length >= 2);
}
