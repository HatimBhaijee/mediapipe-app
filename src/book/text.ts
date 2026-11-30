// Loads a book's text and splits it into pages.
import type { BookInfo } from './library';

export type LineKind = 'body' | 'end' | 'verse' | 'heading' | 'space';
export type Line = { text: string; kind: LineKind; indent: boolean };
export type Page = { lines: Line[]; title: boolean; chapterStart: boolean };

// Size of one page texture, in pixels, and the space around the text.
export const PAGE = {
  width: 1024,
  height: 1454,
  top: 140,
  bottom: 150,
  inner: 116,
  outer: 100,
  lineHeight: 50,
  indent: 40,
};

export const BODY_FONT = '34px "EB Garamond", Georgia, serif';
export const HEADING_FONT = '600 44px "Cormorant Garamond", Georgia, serif';

const TEXT_WIDTH = PAGE.width - PAGE.inner - PAGE.outer;
const LINES_PER_PAGE = Math.floor((PAGE.height - PAGE.top - PAGE.bottom) / PAGE.lineHeight);

// Waits for the fonts so text is measured and drawn with the right shapes.
export function loadFonts() {
  return Promise.all([
    document.fonts.load(BODY_FONT),
    document.fonts.load(HEADING_FONT),
    document.fonts.load('600 80px "Cormorant Garamond"'),
  ]).catch(() => {});
}

// Books added from a PDF carry their own text. The others are text files in
// public/books, downloaded from Project Gutenberg once with: node scripts/getBooks.mjs
export async function loadBookText(book: BookInfo) {
  if (book.text) return book.text;
  const response = await fetch(`${import.meta.env.BASE_URL}books/pg${book.id}.txt`);
  if (!response.ok) throw new Error('Could not load the book');
  return response.text();
}

// Removes the Project Gutenberg licence text and splits the book into paragraphs.
function toParagraphs(raw: string) {
  let text = raw.replace(/\r/g, '').replace(/^﻿/, '');

  const start = text.match(/\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\n/i);
  if (start?.index !== undefined) text = text.slice(start.index + start[0].length);
  const end = text.search(/\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG EBOOK/i);
  if (end > 0) text = text.slice(0, end);

  text = text
    .replace(/\[Illustration[^\]]*\]/gi, '')
    .replace(/_/g, '')
    .replace(/^Produced by.*$/gim, '');

  return text
    .split(/\n\s*\n/)
    .map((block) => block.replace(/\s+$/, '').replace(/^\n+/, ''))
    .filter((block) => block.trim().length > 0);
}

function isHeading(block: string) {
  const text = block.trim();
  if (text.includes('\n') || text.length > 70) return false;
  if (/^(chapter|stave|book|part)\b/i.test(text)) return true;
  if (/^[IVXLC]+\.?$/.test(text)) return true;
  return text === text.toUpperCase() && /[A-Z]{3}/.test(text) && text.length < 60;
}

// A block where every line is short is poetry, a list or contents, so its line breaks are kept.
function isVerse(block: string) {
  const lines = block.split('\n');
  return lines.length > 1 && lines.every((line) => line.trim().length < 55);
}

// Splits text into lines that fit the width, using the font set on ctx.
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, firstIndent = 0) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  const space = ctx.measureText(' ').width;
  let line = '';
  let lineWidth = 0;

  for (const word of words) {
    const wordWidth = ctx.measureText(word).width;
    const available = lines.length === 0 ? width - firstIndent : width;
    if (!line) {
      line = word;
      lineWidth = wordWidth;
    } else if (lineWidth + space + wordWidth > available) {
      lines.push(line);
      line = word;
      lineWidth = wordWidth;
    } else {
      line += ` ${word}`;
      lineWidth += space + wordWidth;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function paginate(raw: string): Page[] {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const pages: Page[] = [{ lines: [], title: true, chapterStart: true }];
  let page: Page = { lines: [], title: false, chapterStart: false };

  const newPage = () => {
    if (page.lines.length > 0) pages.push(page);
    page = { lines: [], title: false, chapterStart: false };
  };
  const addLine = (line: Line) => {
    if (page.lines.length >= LINES_PER_PAGE) newPage();
    // Never start a page with an empty line.
    if (line.kind === 'space' && page.lines.length === 0) return;
    page.lines.push(line);
  };

  let afterHeading = true;

  for (const block of toParagraphs(raw)) {
    if (isHeading(block)) {
      newPage();
      page.chapterStart = true;
      page.lines.push({ text: '', kind: 'space', indent: false }, { text: '', kind: 'space', indent: false });
      ctx.font = HEADING_FONT;
      for (const text of wrap(ctx, block.trim(), TEXT_WIDTH)) page.lines.push({ text, kind: 'heading', indent: false });
      page.lines.push({ text: '', kind: 'space', indent: false });
      afterHeading = true;
      continue;
    }

    ctx.font = BODY_FONT;

    if (isVerse(block)) {
      addLine({ text: '', kind: 'space', indent: false });
      for (const row of block.split('\n')) {
        for (const text of wrap(ctx, row.trim(), TEXT_WIDTH)) addLine({ text, kind: 'verse', indent: false });
      }
      addLine({ text: '', kind: 'space', indent: false });
      afterHeading = false;
      continue;
    }

    const paragraph = block.replace(/\s*\n\s*/g, ' ').trim();
    const indent = afterHeading ? 0 : PAGE.indent;
    const lines = wrap(ctx, paragraph, TEXT_WIDTH, indent);
    lines.forEach((text, i) => {
      addLine({ text, kind: i === lines.length - 1 ? 'end' : 'body', indent: i === 0 && indent > 0 });
    });
    afterHeading = false;
  }

  newPage();
  return pages;
}
