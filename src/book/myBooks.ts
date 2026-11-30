// Books added from a PDF. Their text is read out of the PDF and saved in this browser.
import type { BookInfo } from './library';

// PDF.js reads the PDF. It is loaded from the internet the first time a PDF is added.
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build';
let pdfjs: any = null;

async function loadPdfJs() {
  if (!pdfjs) {
    pdfjs = await import(/* @vite-ignore */ `${PDFJS}/pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
  }
  return pdfjs;
}

// A cover colour and lettering colour is picked at random for each new book.
const COVERS = [
  ['#2B3A55', '#D9BF7A'],
  ['#5B2333', '#E9E2D0'],
  ['#1E3A33', '#D9BF7A'],
  ['#3D3A36', '#E9E2D0'],
  ['#6B4E31', '#F3EEDF'],
  ['#22303C', '#C9A961'],
  ['#4A2C40', '#D9BF7A'],
  ['#E9E2D0', '#1C1A17'],
];

type Line = { text: string; x: number; y: number; right: number; size: number; besideCap?: boolean };

export async function bookFromPdf(file: File): Promise<BookInfo> {
  let pdf: any;
  try {
    const lib = await loadPdfJs();
    pdf = await lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  } catch {
    throw new Error('Could not read this PDF. Check your internet connection and that the file is a PDF.');
  }

  const paragraphs: string[] = [];
  let paragraph = '';
  let lastLineShort = true;

  const endParagraph = () => {
    if (paragraph.trim()) paragraphs.push(paragraph.trim());
    paragraph = '';
  };

  // Read every page first, so lines that repeat on many pages can be found.
  const pages: Line[][] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    pages.push(toLines((await (await pdf.getPage(n)).getTextContent()).items));
  }

  for (const page of withoutHeaders(pages)) {
    const lines = joinDropCaps(page);
    if (lines.length === 0) continue;

    // The page's left and right edges, and the usual space between lines.
    const left = Math.min(...lines.map((l) => l.x));
    const right = Math.max(...lines.map((l) => l.right));
    const gaps = lines.slice(1).map((l, i) => lines[i].y - l.y).filter((g) => g > 0).sort((a, b) => a - b);
    const gap = gaps[Math.floor(gaps.length / 2)] ?? 0;

    lines.forEach((line, i) => {
      const text = line.text.trim();
      const previous = lines[i - 1];
      // A line that ends in a hyphen always carries on, so it never ends a paragraph
      // (PDFs use a few kinds of hyphen).
      const hyphenated = /[a-z][-\u00AD\u2010]$/.test(paragraph);

      // A new paragraph starts after a short line, after extra space, or on an indented line.
      // Lines beside a drop cap are pushed in too, but that is not a new paragraph.
      const bigGap = previous && gap > 0 && previous.y - line.y > gap * 1.5;
      const indented = line.x - left > 8 && !line.besideCap;
      if (!hyphenated && (lastLineShort || bigGap || indented)) endParagraph();

      // Join the line on: a split word loses its hyphen, and a long dash needs no space around it.
      if (hyphenated) paragraph = paragraph.slice(0, -1) + text;
      else if (paragraph.endsWith('\u2014') || text.startsWith('\u2014')) paragraph += text;
      else paragraph += (paragraph ? ' ' : '') + text;

      // On a page with only one or two lines (like a title page), each line stands alone.
      lastLineShort = lines.length < 3 || line.right < left + (right - left) * 0.8;
    });
  }
  endParagraph();

  const text = paragraphs.join('\n\n');
  if (text.length < 200) throw new Error('No text found in this PDF. It may be scanned pages, which cannot be read.');

  const info = ((await pdf.getMetadata().catch(() => null))?.info ?? {}) as { Title?: string; Author?: string };
  const fileTitle = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
  const [cover, ink] = COVERS[Math.floor(Math.random() * COVERS.length)];
  pdf.destroy();

  return {
    id: Date.now(),
    title: (info.Title?.trim() || fileTitle || 'Untitled').slice(0, 80),
    author: (info.Author?.trim() || 'Unknown author').slice(0, 60),
    cover,
    ink,
    thickness: Math.min(0.26, Math.max(0.1, text.length / 2_000_000)),
    text,
  };
}

// Running headers and footers (the book title, a website, the page number) are
// the top or bottom lines that repeat on several pages. They are left out.
function withoutHeaders(pages: Line[][]) {
  const key = (line: Line) => line.text.replace(/[\d\s]+/g, '').toLowerCase();
  const edges = (lines: Line[]) => [...lines.slice(0, 2), ...lines.slice(-2)];
  const pagesWith = new Map<string, number>();
  for (const lines of pages) {
    for (const k of new Set(edges(lines).map(key))) pagesWith.set(k, (pagesWith.get(k) ?? 0) + 1);
  }
  return pages.map((lines) => {
    const edge = edges(lines);
    return lines.filter((line) => !edge.includes(line) || (pagesWith.get(key(line)) ?? 0) < 3);
  });
}

// A big first letter at the start of a chapter (a drop cap) is read as a line of its own.
// It is put back in front of the line beside it.
function joinDropCaps(lines: Line[]) {
  for (const cap of lines) {
    if (!/^[A-Z]$/.test(cap.text.trim())) continue;
    const beside = lines.filter((l) => l !== cap && l.y > cap.y - 2 && l.y < cap.y + cap.size);
    const first = [...beside].sort((a, b) => b.y - a.y)[0];
    if (!first || !/^[a-z]/.test(first.text.trim())) continue;
    first.text = cap.text.trim() + first.text.trim();
    cap.text = '';
    beside.forEach((l) => (l.besideCap = true));
  }
  return lines.filter((l) => l.text);
}

// Puts the pieces of text on a page back together into lines, top to bottom.
function toLines(items: unknown[]): Line[] {
  const lines: Line[] = [];
  let line: Line | null = null;

  for (const item of items as { str?: string; hasEOL?: boolean; transform: number[]; width: number; height: number }[]) {
    if (item.str === undefined) continue;
    const x = item.transform[4];
    const y = item.transform[5];

    if (line && Math.abs(y - line.y) > 2) {
      lines.push(line);
      line = null;
    }
    if (!line && item.str.trim()) line = { text: '', x, y, right: x, size: item.height };
    if (line) {
      line.text += item.str;
      if (item.str.trim()) line.right = x + item.width;
    }
    if (line && item.hasEOL) {
      lines.push(line);
      line = null;
    }
  }
  if (line) lines.push(line);

  // Leave out page numbers.
  return lines.filter((l) => l.text.trim() && !/^\d+$/.test(l.text.trim()));
}

// ---------- Saving in this browser ----------

function request<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('library', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('books', { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = action(open.result.transaction('books', mode).objectStore('books'));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });
}

export function loadMyBooks() {
  return request<BookInfo[]>('readonly', (store) => store.getAll()).catch(() => [] as BookInfo[]);
}

export function saveMyBook(book: BookInfo) {
  return request('readwrite', (store) => store.put(book));
}

export function deleteMyBook(id: number) {
  return request('readwrite', (store) => store.delete(id));
}
