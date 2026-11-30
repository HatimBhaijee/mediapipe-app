import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import TopBar from '../components/TopBar';
import { ChevronIcon, MinusIcon, PlusIcon } from '../components/Icons';
import BookScene from '../book/BookScene';
import { BOOKS, SHELF_SIZE } from '../book/library';
import type { BookInfo } from '../book/library';
import { loadBookText, loadFonts, paginate } from '../book/text';
import type { Page } from '../book/text';
import { bookFromPdf, deleteMyBook, loadMyBooks, saveMyBook } from '../book/myBooks';
import { HoldDetector, SwipeDetector, readBookGesture } from '../book/bookGestures';
import type { BookGesture } from '../book/bookGestures';
import { useCamera } from '../lib/camera';
import { useHands } from '../lib/hands';
import type { Point } from '../lib/hands';
import { drawHand } from '../lib/drawHand';

type Mode = 'shelf' | 'busy' | 'reading';
type TurnMode = 'flick' | 'pinch';
type Pinch = { startX: number; direction: 1 | -1; amount: number; missed: number };

const GESTURE_LABELS: Record<BookGesture, string> = {
  palm: 'Open palm',
  fist: 'Fist',
  pinch: 'Pinch',
  twoFingers: 'Two fingers',
  other: 'Hand',
  none: 'No hand',
};

// Books already split into pages, kept while the app is open.
const pageCache = new Map<number, Page[]>();

export default function BookReader({ onBack }: { onBack: () => void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const handVideoRef = useRef<HTMLVideoElement>(null);
  const handCanvasRef = useRef<HTMLCanvasElement>(null);
  const scene = useRef<BookScene | null>(null);

  const [myBooks, setMyBooks] = useState<BookInfo[] | null>(null);
  const [selected, setSelected] = useState(0);
  const [mode, setMode] = useState<Mode>('shelf');
  const [turnMode, setTurnMode] = useState<TurnMode>('flick');
  const [spread, setSpread] = useState({ spread: 0, last: 0, pages: 0 });
  const [gesture, setGesture] = useState<BookGesture>('none');
  const [message, setMessage] = useState('Setting up the library...');

  // The built-in books first, then the ones added from a PDF.
  const library = useMemo(() => [...BOOKS, ...(myBooks ?? [])], [myBooks]);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const bookmarks = useRef(new Map<number, number>());
  const swipe = useRef(new SwipeDetector());
  const hold = useRef(new HoldDetector());
  const pinch = useRef<Pinch | null>(null);
  const pinchHold = useRef<{ x: number; since: number } | null>(null);

  // The scene and the keyboard call these, so they always see the latest state.
  const handlers = useRef({
    pick: (_index: number) => {},
    turn: (_direction: 1 | -1) => {},
    key: (_event: KeyboardEvent) => {},
  });

  useCamera(handVideoRef, '');

  useEffect(() => {
    loadMyBooks().then(setMyBooks);
  }, []);

  // Builds the 3D library. It is built again when a book is added or removed.
  useEffect(() => {
    if (!myBooks) return;
    let created: BookScene | null = null;
    let cancelled = false;

    loadFonts().then(() => {
      if (cancelled || !stageRef.current) return;
      created = new BookScene(stageRef.current, {
        onPick: (index) => handlers.current.pick(index),
        onTurn: (direction) => handlers.current.turn(direction),
      }, library);
      created.select(selectedRef.current, true);
      scene.current = created;
      setMessage('');
    });

    const onKey = (event: KeyboardEvent) => handlers.current.key(event);
    window.addEventListener('keydown', onKey);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKey);
      created?.dispose();
      scene.current = null;
    };
  }, [library]);

  function select(index: number) {
    const next = Math.min(library.length - 1, Math.max(0, index));
    setSelected(next);
    setMessage('');
    scene.current?.select(next);
  }

  async function openSelected() {
    const s = scene.current;
    if (!s || mode !== 'shelf') return;
    const book = library[selected];
    setMode('busy');
    setMessage('Preparing the book...');

    try {
      let pages = pageCache.get(book.id);
      if (!pages) {
        const text = await loadBookText(book);
        // Give the message a moment to show before the page layout work starts.
        await new Promise((resolve) => setTimeout(resolve, 30));
        pages = paginate(text);
        pageCache.set(book.id, pages);
      }
      setMessage('');
      await s.openBook(selected, pages, bookmarks.current.get(book.id) ?? 0);
      setSpread(s.spreadInfo()!);
      setMode('reading');
    } catch {
      setMessage('Could not load this book. Check your internet connection and try again.');
      setMode('shelf');
    }
  }

  async function closeBook() {
    const s = scene.current;
    if (!s || mode !== 'reading') return;
    bookmarks.current.set(library[selected].id, s.spreadInfo()!.spread);
    setMode('busy');
    await s.closeBook();
    setMode('shelf');
  }

  async function turn(direction: 1 | -1) {
    const s = scene.current;
    if (!s || mode !== 'reading') return;
    if (await s.turnPage(direction)) setSpread(s.spreadInfo()!);
  }

  function step(direction: 1 | -1) {
    if (mode === 'reading') turn(direction);
    else if (mode === 'shelf') select(selected + direction);
  }

  // Chooses how pages turn by hand. A page held mid-pinch is let go first.
  function chooseTurnMode(next: TurnMode) {
    const s = scene.current;
    if (pinch.current && s) {
      pinch.current = null;
      s.endTurn(false).then(() => setSpread(s.spreadInfo()!));
    }
    pinchHold.current = null;
    setTurnMode(next);
  }

  // ---------- Books from a PDF ----------

  async function addBook(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same file can be picked again
    if (!file || !myBooks) return;
    setMessage('Reading your PDF...');

    try {
      const book = await bookFromPdf(file);
      // If saving fails, the book still works until the page is closed.
      await saveMyBook(book).catch(() => {});
      setSelected(library.length);
      setMyBooks([...myBooks, book]);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not read this PDF.');
    }
  }

  async function removeBook() {
    const book = library[selected];
    if (!book.text || !myBooks) return;
    await deleteMyBook(book.id).catch(() => {});
    pageCache.delete(book.id);
    setSelected(selected - 1);
    setMyBooks(myBooks.filter((b) => b.id !== book.id));
  }

  useEffect(() => {
    handlers.current = {
      pick: (index) => {
        if (index === selected) openSelected();
        else if (mode === 'shelf') select(index);
      },
      turn: (direction) => turn(direction),
      key: (event) => {
        if (event.key === 'ArrowRight') step(1);
        if (event.key === 'ArrowLeft') step(-1);
        if (event.key === 'Enter') openSelected();
        if (event.key === 'Escape') closeBook();
      },
    };
  });

  // Pinch on the right page and drag left to turn forward, or on the left page and drag right to go back.
  function handlePinch(s: BookScene, current: BookGesture, hand: Point[] | null, now: number) {
    const active = pinch.current;

    if (current === 'pinch' && hand) {
      const x = 1 - (hand[4].x + hand[8].x) / 2;
      if (!active) {
        // The pinch must be held still for a moment before it grabs the page,
        // so passing through a pinch shape while moving the hand does nothing.
        const start = pinchHold.current;
        if (!start || Math.abs(x - start.x) > 0.04) {
          pinchHold.current = { x, since: now };
          return true;
        }
        if (now - start.since < 400) return true;
        pinchHold.current = null;

        const direction = x > 0.5 ? 1 : -1;
        if (!s.beginTurn(direction)) return false;
        pinch.current = { startX: x, direction, amount: 0, missed: 0 };
      } else {
        active.missed = 0;
        active.amount = (active.direction === 1 ? active.startX - x : x - active.startX) / 0.45;
        s.dragTurn(active.amount);
      }
      return true;
    }

    pinchHold.current = null;
    if (active) {
      // Wait a few frames before letting go, so a flicker does not drop the page.
      if (++active.missed < 4) return true;
      pinch.current = null;
      s.endTurn(active.amount > 0.4).then(() => setSpread(s.spreadInfo()!));
      return true;
    }
    return false;
  }

  useHands(handVideoRef, (hand) => {
    drawHand(handCanvasRef.current, handVideoRef.current, hand);
    const current = readBookGesture(hand);
    if (current !== gesture) setGesture(current);

    const s = scene.current;
    if (!s || mode === 'busy') return;
    const now = performance.now();
    const palm = hand ? { x: 1 - hand[9].x, y: hand[9].y } : null;

    // Pinch mode: only pinching turns pages. Flicking does nothing anywhere.
    if (turnMode === 'pinch' && mode === 'reading' && handlePinch(s, current, hand, now)) return;

    // Flick mode: flicking turns pages and browses books. Pinching does nothing.
    if (turnMode === 'flick') {
      const swiped = swipe.current.update(current !== 'fist' && current !== 'pinch' ? hand : null, now);
      if (swiped) {
        step(swiped);
        return;
      }
    }

    const held = hold.current.update(current, palm, now);
    if (held === 'palm' && mode === 'shelf') openSelected();
    if (held === 'fist' && mode === 'reading') closeBook();
  });

  const book = library[selected];
  const shelf = Math.floor(selected / SHELF_SIZE);
  const shelfCount = Math.ceil(library.length / SHELF_SIZE);
  const shelfBooks = library.slice(shelf * SHELF_SIZE, shelf * SHELF_SIZE + SHELF_SIZE);
  const reading = mode === 'reading';
  const label = pinch.current ? 'Turning page' : GESTURE_LABELS[gesture];
  const pageLabel = spread.spread === 0 ? 'Title page' : `Page ${spread.spread * 2 - 1} of ${spread.pages - 1}`;

  const hints = {
    flick: reading
      ? 'Flick your fingers to turn the page. Hold a fist for 2 seconds to close.'
      : 'Flick your fingers to browse. Hold an open palm still for 2 seconds to open the book.',
    pinch: reading
      ? 'Hold a pinch on a page and drag it, or click a page. Hold a fist for 2 seconds to close.'
      : 'Use the arrows to browse. Hold an open palm still for 2 seconds to open the book.',
  };

  return (
    <div className="screen">
      <TopBar title="Library" onBack={onBack}>
        <span className="mode">{label}</span>
      </TopBar>

      <main className="library">
        <div ref={stageRef} className="library-stage" />

        <div className="library-info">
          <p className="eyebrow">{reading ? 'Now reading' : `Shelf ${shelf + 1} of ${shelfCount}`}</p>
          <h1 className="library-title">{book.title}</h1>
          <p className="library-author">{book.author}{book.year ? `, ${book.year}` : ''}</p>
          {!reading && (
            <>
              <div className="shelf-marks">
                {shelfBooks.map((b, i) => (
                  <span key={b.id} className={shelf * SHELF_SIZE + i === selected ? 'active' : ''} />
                ))}
              </div>
              <div className="library-actions">
                <label className="text-button">
                  Add a PDF book
                  <input type="file" accept="application/pdf" hidden onChange={addBook} disabled={mode !== 'shelf'} />
                </label>
                {book.text && <button className="text-button" onClick={removeBook}>Remove this book</button>}
              </div>
            </>
          )}
        </div>

        <div className="pip library-pip">
          <video ref={handVideoRef} className="mirrored" autoPlay playsInline muted />
          <canvas ref={handCanvasRef} />
        </div>

        <div className="turn-mode">
          <span>Turn pages by</span>
          <div className="segmented">
            <button className={turnMode === 'flick' ? 'active' : ''} onClick={() => chooseTurnMode('flick')}>Flick</button>
            <button className={turnMode === 'pinch' ? 'active' : ''} onClick={() => chooseTurnMode('pinch')}>Pinch</button>
          </div>
        </div>

        {message && <p className="library-message">{message}</p>}

        <div className="library-bar">
          <p className="library-hint">{hints[turnMode]}</p>
          <div className="library-controls">
            <button className="control" onClick={() => step(-1)} aria-label="Previous"><ChevronIcon rotate={-90} /></button>
            <button className="control control-main" onClick={reading ? closeBook : openSelected} disabled={mode === 'busy'}>
              {reading ? 'Close book' : 'Open book'}
            </button>
            <button className="control" onClick={() => step(1)} aria-label="Next"><ChevronIcon rotate={90} /></button>
            {reading && (
              <>
                <button className="control control-gap" onClick={() => scene.current?.zoomBy(-0.2)} aria-label="Zoom out"><MinusIcon /></button>
                <button className="control" onClick={() => scene.current?.zoomBy(0.2)} aria-label="Zoom in"><PlusIcon /></button>
              </>
            )}
          </div>
          <p className="library-page">{reading ? pageLabel : `${(selected % SHELF_SIZE) + 1} of ${shelfBooks.length}`}</p>
        </div>

        {reading && (
          <div className="library-progress">
            <span style={{ width: `${spread.last ? (spread.spread / spread.last) * 100 : 0}%` }} />
          </div>
        )}
      </main>
    </div>
  );
}
