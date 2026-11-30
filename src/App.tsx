import { useState } from 'react';
import Home from './screens/Home';
import AirDrawing from './screens/AirDrawing';
import PtzController from './screens/PtzController';
import BookReader from './screens/BookReader';
import AirStrings from './screens/AirStrings';
import './App.css';

type Screen =
  | { name: 'home' }
  | { name: 'drawing' }
  | { name: 'books' }
  | { name: 'strings' }
  | { name: 'ptz'; cameraId: string };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const goHome = () => setScreen({ name: 'home' });

  if (screen.name === 'drawing') {
    return <AirDrawing onBack={goHome} />;
  }

  if (screen.name === 'books') {
    return <BookReader onBack={goHome} />;
  }

  if (screen.name === 'strings') {
    return <AirStrings onBack={goHome} />;
  }

  if (screen.name === 'ptz') {
    return <PtzController cameraId={screen.cameraId} onBack={goHome} />;
  }

  return (
    <Home
      onOpenDrawing={() => setScreen({ name: 'drawing' })}
      onOpenBooks={() => setScreen({ name: 'books' })}
      onOpenStrings={() => setScreen({ name: 'strings' })}
      onOpenPtz={(cameraId) => setScreen({ name: 'ptz', cameraId })}
    />
  );
}
