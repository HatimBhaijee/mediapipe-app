// Draws covers, spines and pages onto canvases and turns them into textures.
import * as THREE from 'three';
import type { BookInfo } from './library';
import { BODY_FONT, HEADING_FONT, PAGE } from './text';
import type { Page } from './text';

const PAPER = '#FBF8F1';
const TEXT = '#1F1C19';
const MUTED = '#8F877A';
const SERIF = '"Cormorant Garamond", Georgia, serif';

let anisotropy = 1;
export function setAnisotropy(value: number) {
  anisotropy = value;
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return { element, ctx: element.getContext('2d')! };
}

function toTexture(element: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

// Fine random specks that make a flat colour look like cloth or paper.
function grain(ctx: CanvasRenderingContext2D, width: number, height: number, alpha: number) {
  for (let i = 0; i < width * height * 0.004; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(Math.random() * width, Math.random() * height, 1 + Math.random() * 3, 1);
  }
}

// True for pale colours, where a pattern in the same colour would not show.
function isLight(hex: string) {
  const value = parseInt(hex.slice(1), 16);
  const r = value >> 16, g = (value >> 8) & 255, b = value & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.lineTo(x + size, y);
  ctx.lineTo(x, y + size);
  ctx.lineTo(x - size, y);
  ctx.closePath();
  ctx.fill();
}

// Breaks text into lines no wider than width, using the font set on ctx.
function wrapText(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const test = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(test).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function coverTexture(book: BookInfo) {
  const { element, ctx } = canvas(640, 920);
  ctx.fillStyle = book.cover;
  ctx.fillRect(0, 0, 640, 920);
  grain(ctx, 640, 920, 0.035);

  // Double frame
  ctx.strokeStyle = book.ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(40, 40, 560, 840);
  ctx.lineWidth = 1;
  ctx.strokeRect(52, 52, 536, 816);

  // Title, made smaller until it fits on at most four lines
  ctx.fillStyle = book.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 76;
  let lines: string[] = [];
  do {
    ctx.font = `600 ${size}px ${SERIF}`;
    lines = wrapText(ctx, book.title, 440);
    size -= 4;
  } while (lines.length > 4 && size > 40);

  const lineHeight = size * 1.12;
  const top = 330 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, i) => ctx.fillText(line, 320, top + i * lineHeight));

  diamond(ctx, 320, top + lines.length * lineHeight + 30, 7);

  ctx.font = `600 22px ${SERIF}`;
  ctx.letterSpacing = '5px';
  ctx.fillText(book.author.toUpperCase(), 320, 720);
  ctx.font = `500 20px ${SERIF}`;
  if (book.year) ctx.fillText(String(book.year), 320, 790);
  return toTexture(element);
}

export function backTexture(book: BookInfo) {
  const { element, ctx } = canvas(320, 460);
  ctx.fillStyle = book.cover;
  ctx.fillRect(0, 0, 320, 460);
  grain(ctx, 320, 460, 0.035);
  ctx.fillStyle = book.ink;
  diamond(ctx, 160, 230, 5);
  return toTexture(element);
}

// The spine. depth and height are the real size of the spine, so the text keeps its shape.
export function spineTexture(book: BookInfo, depth: number, height: number) {
  const h = 920;
  const w = Math.max(64, Math.round((h * depth) / height));
  const { element, ctx } = canvas(w, h);
  ctx.fillStyle = book.cover;
  ctx.fillRect(0, 0, w, h);
  grain(ctx, w, h, 0.035);

  ctx.fillStyle = book.ink;
  ctx.fillRect(0, 60, w, 3);
  ctx.fillRect(0, 70, w, 1);
  ctx.fillRect(0, h - 63, w, 3);
  ctx.fillRect(0, h - 71, w, 1);

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.min(34, w * 0.42)}px ${SERIF}`;
  ctx.fillText(book.title, 0, 0, h - 200);
  ctx.restore();
  return toTexture(element);
}

// The cut edges of the pages: thin lines, one for each sheet.
export function edgeTexture(across: boolean) {
  const { element, ctx } = canvas(256, 256);
  ctx.fillStyle = '#EFE8D8';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 2) {
    ctx.fillStyle = `rgba(120, 105, 80, ${0.08 + Math.random() * 0.12})`;
    if (across) ctx.fillRect(0, i, 256, 1);
    else ctx.fillRect(i, 0, 1, 256);
  }
  return toTexture(element);
}

// The paper glued inside the covers, with a faint pattern.
export function endpaperTexture(book: BookInfo) {
  const { element, ctx } = canvas(640, 920);
  ctx.fillStyle = '#EFE7D6';
  ctx.fillRect(0, 0, 640, 920);
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = isLight(book.cover) ? MUTED : book.cover;
  for (let row = 0; row < 23; row++) {
    // Every other row is shifted half a step, so the diamonds sit in a lattice.
    for (let x = row % 2 === 0 ? 20 : 40; x < 640; x += 40) diamond(ctx, x, 20 + row * 40, 5);
  }
  ctx.globalAlpha = 1;
  grain(ctx, 640, 920, 0.02);
  return toTexture(element);
}

export function blankPageTexture() {
  const { element, ctx } = canvas(256, 364);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, 256, 364);
  return toTexture(element);
}

// Draws one page. Even numbers are right-hand pages, odd numbers are left-hand pages.
export function pageTexture(book: BookInfo, pages: Page[], index: number) {
  const { element, ctx } = canvas(PAGE.width, PAGE.height);
  const page = pages[index];
  const right = index % 2 === 0;
  const left = right ? PAGE.inner : PAGE.outer;
  const width = PAGE.width - PAGE.inner - PAGE.outer;

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, PAGE.width, PAGE.height);
  grain(ctx, PAGE.width, PAGE.height, 0.012);

  // Soft shadow near the spine
  const gutter = right ? ctx.createLinearGradient(0, 0, 110, 0) : ctx.createLinearGradient(PAGE.width, 0, PAGE.width - 110, 0);
  gutter.addColorStop(0, 'rgba(60, 45, 25, 0.16)');
  gutter.addColorStop(1, 'rgba(60, 45, 25, 0)');
  ctx.fillStyle = gutter;
  ctx.fillRect(0, 0, PAGE.width, PAGE.height);

  ctx.textBaseline = 'alphabetic';

  if (page.title) {
    drawTitlePage(ctx, book);
    return toTexture(element);
  }

  // Running header and page number
  ctx.fillStyle = MUTED;
  ctx.textAlign = 'center';
  ctx.letterSpacing = '4px';
  if (!page.chapterStart) {
    ctx.font = `600 20px ${SERIF}`;
    const header = right ? book.title : book.author;
    ctx.fillText(header.toUpperCase(), left + width / 2, 84, width);
  }
  ctx.letterSpacing = '0px';
  ctx.font = '24px "EB Garamond", Georgia, serif';
  ctx.fillText(String(index), left + width / 2, PAGE.height - 70);

  // Text
  ctx.fillStyle = TEXT;
  page.lines.forEach((line, i) => {
    const y = PAGE.top + PAGE.lineHeight * (i + 1) - 14;

    if (line.kind === 'heading') {
      ctx.font = HEADING_FONT;
      ctx.textAlign = 'center';
      ctx.fillText(line.text, left + width / 2, y);
      return;
    }

    ctx.font = BODY_FONT;
    ctx.textAlign = 'left';
    const x = left + (line.indent ? PAGE.indent : 0);

    if (line.kind === 'body') {
      // Justify: spread the words so the line fills the full width.
      const words = line.text.split(' ');
      const used = words.reduce((sum, word) => sum + ctx.measureText(word).width, 0);
      const gap = words.length > 1 ? (left + width - x - used) / (words.length - 1) : 0;
      let cursor = x;
      for (const word of words) {
        ctx.fillText(word, cursor, y);
        cursor += ctx.measureText(word).width + gap;
      }
    } else if (line.kind === 'verse') {
      ctx.fillText(line.text, x + PAGE.indent, y);
    } else {
      ctx.fillText(line.text, x, y);
    }
  });

  return toTexture(element);
}

function drawTitlePage(ctx: CanvasRenderingContext2D, book: BookInfo) {
  const center = PAGE.width / 2 + 8;
  ctx.textAlign = 'center';
  ctx.fillStyle = TEXT;

  let size = 84;
  let lines: string[] = [];
  do {
    ctx.font = `600 ${size}px ${SERIF}`;
    lines = wrapText(ctx, book.title, 700);
    size -= 4;
  } while (lines.length > 3 && size > 48);

  const lineHeight = size * 1.15;
  const top = 560 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, i) => ctx.fillText(line, center, top + i * lineHeight));

  ctx.fillStyle = '#C9A961';
  ctx.fillRect(center - 60, top + lines.length * lineHeight - 10, 120, 2);

  ctx.fillStyle = TEXT;
  ctx.font = `600 26px ${SERIF}`;
  ctx.letterSpacing = '6px';
  ctx.fillText(book.author.toUpperCase(), center, top + lines.length * lineHeight + 70);

  ctx.fillStyle = MUTED;
  ctx.font = `500 22px ${SERIF}`;
  ctx.letterSpacing = '3px';
  if (book.year) ctx.fillText(String(book.year), center, PAGE.height - 260);
  ctx.fillText(book.text ? 'FROM YOUR PDF' : 'PROJECT GUTENBERG TEXT', center, PAGE.height - 220);
  ctx.letterSpacing = '0px';
}
