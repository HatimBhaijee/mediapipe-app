import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { BookIcon, BrushIcon, PtzIcon, StringsIcon } from '../components/Icons';
import { findMovingCamera } from '../lib/camera';
import ContourBackground from '../home/ContourBackground';
import ThemeToggle from '../home/ThemeToggle';
import '../home/home.css';

type Props = {
  onOpenDrawing: () => void;
  onOpenBooks: () => void;
  onOpenStrings: () => void;
  onOpenPtz: (cameraId: string) => void;
};

// Card colours from hatimbhaijee.co.tz: main in light mode, lite in dark mode.
const COLORS = [
  { main: '#2F4A3A', lite: '#8FB59C' }, // moss
  { main: '#23414F', lite: '#86A9BA' }, // petrol
  { main: '#5A2A2E', lite: '#C98F94' }, // oxblood
  { main: '#5E4A2C', lite: '#C7AE84' }, // bronze
];

function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {back ? <path d="m12 19-7-7 7-7M19 12H5" /> : <path d="M5 12h14M12 5l7 7-7 7" />}
    </svg>
  );
}

type CardProps = {
  index: number;
  icon: ReactNode;
  name: string;
  text: string;
  onClick: () => void;
  disabled?: boolean;
};

function Card({ index, icon, name, text, onClick, disabled }: CardProps) {
  const color = COLORS[index];
  const style = { '--c': color.main, '--cl': color.lite, '--i': index } as CSSProperties;
  return (
    <button className="gs-card" style={style} onClick={onClick} disabled={disabled}>
      <span className="gs-card-icon">{icon}</span>
      <span className="gs-card-name">{name}</span>
      <span className="gs-card-text">{text}</span>
      <span className="gs-card-open">
        Open
        <Arrow />
      </span>
    </button>
  );
}

export default function Home({ onOpenDrawing, onOpenBooks, onOpenStrings, onOpenPtz }: Props) {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const belowRef = useRef<HTMLDivElement>(null);

  // The soft light that follows the cursor: inside each button and card, and across the page below the title.
  useEffect(() => {
    const below = belowRef.current!;
    function onMove(e: PointerEvent) {
      const target = e.target as Element;
      const lit = target.closest?.('.gs-btn, .gs-card') as HTMLElement | null;
      if (lit) {
        const box = lit.getBoundingClientRect();
        lit.style.setProperty('--mx', `${e.clientX - box.left}px`);
        lit.style.setProperty('--my', `${e.clientY - box.top}px`);
      }
      const area = below.getBoundingClientRect();
      below.style.setProperty('--lx', `${e.clientX - area.left}px`);
      below.style.setProperty('--ly', `${e.clientY - area.top}px`);
    }
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => document.removeEventListener('pointermove', onMove);
  }, []);

  async function openPtz() {
    setChecking(true);
    setMessage('');
    try {
      const cameraId = await findMovingCamera();
      if (cameraId) onOpenPtz(cameraId);
      else setMessage('No moving camera is connected.');
    } catch {
      setMessage('Camera access is blocked. Allow it in the browser and try again.');
    }
    setChecking(false);
  }

  return (
    <div className="gs">
      {/* Top bar */}
      <header className="gs-nav">
        <div className="gs-wrap gs-nav-inner">
          <a href="/" className="gs-logo">
            <span className="gs-logo-mark">HB</span>
            <span className="gs-logo-name">Hatim Bhaijee</span>
          </a>
          <ThemeToggle />
          <a href="/" className="gs-btn gs-btn--ghost">
            <Arrow back />
            All projects
          </a>
        </div>
      </header>

      {/* Dark band with the title and the moving contour lines */}
      <section className="gs-hero">
        <ContourBackground />
        <div className="gs-wrap gs-hero-inner">
          <div>
            <span className="gs-label">Hand tracking</span>
            <h1 className="gs-title">
              <span className="gs-line"><span>Gesture</span></span>
              <span className="gs-line"><span>Studio</span></span>
            </h1>
            <p className="gs-lead gs-in" style={{ '--d': 3 } as CSSProperties}>
              Draw in the air, read a book, play strings, or move a PTZ camera, all with your hands.
            </p>
            <div className="gs-actions gs-in" style={{ '--d': 4 } as CSSProperties}>
              <a href="#tools" className="gs-btn gs-btn--light">
                Choose a tool
                <Arrow />
              </a>
            </div>
          </div>

          <div className="gs-info gs-in" style={{ '--d': 3 } as CSSProperties}>
            <ul>
              <li><span>Runs in</span>Your browser</li>
              <li><span>Camera</span>Never uploaded</li>
              <li><span>Tracking</span>MediaPipe</li>
              <li><span>Hands</span>One or two</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Everything below the title sits on the grain and cursor light */}
      <div className="gs-below" ref={belowRef}>
        <div className="gs-below-fx" aria-hidden="true" />

        <section className="gs-wrap gs-section" id="tools">
          <div className="gs-head">
            <h2>Tools</h2>
            <p>Allow your camera when asked. Nothing leaves your device.</p>
          </div>

          <div className="gs-grid">
            <Card index={0} icon={<BrushIcon />} name="Air Drawing" onClick={onOpenDrawing}
              text="Paint with your index finger. Raise your pinky to erase." />
            <Card index={1} icon={<BookIcon />} name="Book Reader" onClick={onOpenBooks}
              text="Pick a classic from the shelf and turn its pages with a flick." />
            <Card index={2} icon={<StringsIcon />} name="Air Strings" onClick={onOpenStrings}
              text="Draw strings between your hands and pluck them to play notes." />
            <Card index={3} icon={<PtzIcon />} name="PTZ Controller" onClick={openPtz} disabled={checking}
              text={checking ? 'Looking for a moving camera...' : 'Track people and record with a moving camera.'} />
          </div>
          {message && <p className="gs-message">{message}</p>}
        </section>

        <footer className="gs-wrap gs-footer">
          <span>© {new Date().getFullYear()} Hatim Bhaijee</span>
          <span>Built with React and MediaPipe</span>
        </footer>
      </div>
    </div>
  );
}
