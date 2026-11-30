import { useState } from 'react';
import { BookIcon, BrushIcon, PtzIcon, StringsIcon } from '../components/Icons';
import { findMovingCamera } from '../lib/camera';

type Props = {
  onOpenDrawing: () => void;
  onOpenBooks: () => void;
  onOpenStrings: () => void;
  onOpenPtz: (cameraId: string) => void;
};

export default function Home({ onOpenDrawing, onOpenBooks, onOpenStrings, onOpenPtz }: Props) {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');

  async function openPtz() {
    setChecking(true);
    setMessage('');
    try {
      const cameraId = await findMovingCamera();
      if (cameraId) onOpenPtz(cameraId);
      else setMessage('No moving camera is connected');
    } catch {
      setMessage('Camera access is blocked. Allow it in the browser and try again.');
    }
    setChecking(false);
  }

  return (
    <main className="home">
      <header className="home-header">
        <p className="eyebrow">Hand tracking</p>
        <h1>Gesture Studio</h1>
        <p className="lead">Draw in the air, read a book, play strings, or move a PTZ camera, all with your hands.</p>
      </header>

      <div className="home-options">
        <div>
          <button className="option" onClick={onOpenDrawing}>
            <BrushIcon />
            <span className="option-title">Air Drawing</span>
            <span className="option-text">Paint with your index finger. Raise your pinky to erase.</span>
          </button>
        </div>

        <div>
          <button className="option" onClick={onOpenBooks}>
            <BookIcon />
            <span className="option-title">Book Reader</span>
            <span className="option-text">Pick a classic from the shelf and turn its pages with a swipe.</span>
          </button>
        </div>

        <div>
          <button className="option" onClick={onOpenStrings}>
            <StringsIcon />
            <span className="option-title">Air Strings</span>
            <span className="option-text">Draw strings between your hands and pluck them to play notes.</span>
          </button>
        </div>

        <div>
          <button className="option" onClick={openPtz} disabled={checking}>
            <PtzIcon />
            <span className="option-title">PTZ Controller</span>
            <span className="option-text">
              {checking ? 'Looking for a moving camera...' : 'Pan, tilt, zoom and record with hand gestures.'}
            </span>
          </button>
          {message && <p className="option-message">{message}</p>}
        </div>
      </div>
    </main>
  );
}
