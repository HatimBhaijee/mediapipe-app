import { useRef, useState } from 'react';
import type { RefObject } from 'react';
import TopBar from '../components/TopBar';
import { useCamera } from '../lib/camera';
import { useHands } from '../lib/hands';
import { readDrawGesture } from '../lib/gestures';
import type { DrawGesture } from '../lib/gestures';
import { fileName, saveToRecordings } from '../lib/save';

type BrushStyle = 'pen' | 'marker' | 'glow';
type Dot = { x: number; y: number };
type Stroke = {
  points: Dot[];
  color: string;
  size: number;
  opacity: number;
  style: BrushStyle;
  erase: boolean;
};

const COLORS = ['#111111', '#FFFFFF', '#C9A961', '#D64545', '#2F6FD6', '#2E9E62', '#F2A93B', '#7A4B2A'];
const STYLES: BrushStyle[] = ['pen', 'marker', 'glow'];
const MODE_LABELS: Record<DrawGesture, string> = {
  draw: 'Drawing',
  hover: 'Moving',
  erase: 'Erasing',
  idle: 'Paused',
};
const HOLD_TO_CLICK_MS = 800;

function paintStroke(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  ctx.save();
  ctx.lineWidth = stroke.size;
  ctx.lineCap = stroke.style === 'marker' ? 'square' : 'round';
  ctx.lineJoin = 'round';

  if (stroke.erase) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#000';
  } else {
    ctx.strokeStyle = stroke.color;
    ctx.globalAlpha = stroke.style === 'marker' ? stroke.opacity * 0.6 : stroke.opacity;
    if (stroke.style === 'glow') {
      ctx.shadowColor = stroke.color;
      ctx.shadowBlur = stroke.size * 1.5;
    }
  }

  ctx.beginPath();
  stroke.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  if (stroke.points.length === 1) ctx.lineTo(stroke.points[0].x, stroke.points[0].y);
  ctx.stroke();
  ctx.restore();
}

export default function AirDrawing({ onBack }: { onBack: () => void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const paperRef = useRef<HTMLCanvasElement>(null);   // finished strokes
  const liveRef = useRef<HTMLCanvasElement>(null);    // the stroke being drawn right now
  const cursorRef = useRef<HTMLCanvasElement>(null);  // the dot that follows your finger

  const [size, setSize] = useState({ width: 1280, height: 720 });
  const [color, setColor] = useState(COLORS[0]);
  const [style, setStyle] = useState<BrushStyle>('pen');
  const [brushSize, setBrushSize] = useState(8);
  const [eraserSize, setEraserSize] = useState(48);
  const [opacity, setOpacity] = useState(1);
  const [showCamera, setShowCamera] = useState(true);
  const [mode, setMode] = useState<DrawGesture>('idle');
  const [status, setStatus] = useState('');

  const strokes = useRef<Stroke[]>([]);
  const undone = useRef<Stroke[]>([]);
  const current = useRef<Stroke | null>(null);
  const lastDot = useRef<Dot | null>(null);
  const missedFrames = useRef(0);
  const hold = useRef<{ target: Element | null; since: number }>({ target: null, since: 0 });

  const { error } = useCamera(videoRef, '');

  const context = (ref: RefObject<HTMLCanvasElement | null>) => ref.current?.getContext('2d') ?? null;

  function redrawPaper() {
    const ctx = context(paperRef);
    if (!ctx) return;
    ctx.clearRect(0, 0, size.width, size.height);
    strokes.current.forEach((stroke) => paintStroke(ctx, stroke));
  }

  function addPoint(dot: Dot, erase: boolean) {
    let stroke = current.current;
    if (!stroke || stroke.erase !== erase) {
      finishStroke();
      stroke = { points: [], color, size: erase ? eraserSize : brushSize, opacity, style, erase };
      current.current = stroke;
    }
    stroke.points.push(dot);

    if (erase) {
      // Erasing has to happen on the paper itself so you see it straight away.
      const paper = context(paperRef);
      if (paper) paintStroke(paper, stroke);
    } else {
      const live = context(liveRef);
      if (!live) return;
      live.clearRect(0, 0, size.width, size.height);
      paintStroke(live, stroke);
    }
  }

  function finishStroke() {
    const stroke = current.current;
    if (!stroke) return;
    const paper = context(paperRef);
    if (paper && !stroke.erase) paintStroke(paper, stroke);
    context(liveRef)?.clearRect(0, 0, size.width, size.height);
    strokes.current.push(stroke);
    undone.current = [];
    current.current = null;
  }

  // Hovering over a toolbar button for a moment clicks it.
  function updateHold(dot: Dot | null) {
    const stage = stageRef.current;
    if (!dot || !stage) {
      hold.current = { target: null, since: 0 };
      return 0;
    }
    const rect = stage.getBoundingClientRect();
    const screenX = rect.left + (dot.x / size.width) * rect.width;
    const screenY = rect.top + (dot.y / size.height) * rect.height;
    const target = document.elementFromPoint(screenX, screenY)?.closest('[data-air]') ?? null;
    const now = performance.now();

    if (target !== hold.current.target) {
      hold.current = { target, since: now };
      return 0;
    }
    if (!target) return 0;

    const progress = (now - hold.current.since) / HOLD_TO_CLICK_MS;
    if (progress >= 1) {
      (target as HTMLElement).click();
      hold.current = { target, since: Infinity };
      return 0;
    }
    return Math.max(0, progress);
  }

  function drawCursor(dot: Dot | null, gesture: DrawGesture, progress: number) {
    const ctx = context(cursorRef);
    if (!ctx) return;
    ctx.clearRect(0, 0, size.width, size.height);
    if (!dot || gesture === 'idle') return;

    ctx.lineWidth = 2;
    ctx.beginPath();
    if (gesture === 'erase') {
      ctx.arc(dot.x, dot.y, eraserSize / 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#FFFFFF';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
      ctx.shadowBlur = 4;
      ctx.stroke();
      return;
    }

    const radius = Math.max(brushSize / 2, 6);
    ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFFFFF';
    if (gesture === 'draw') {
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.stroke();

    if (progress > 0) {
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, radius + 8, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.strokeStyle = '#D9BF7A';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  useHands(videoRef, (hand) => {
    const gesture = readDrawGesture(hand);
    if (gesture !== mode) setMode(gesture);

    // Eraser follows the pinky tip (20), everything else follows the index tip (8).
    const tip = hand ? hand[gesture === 'erase' ? 20 : 8] : null;
    let dot: Dot | null = null;
    if (tip) {
      // The video is mirrored, so x is flipped to match what you see.
      const raw = { x: (1 - tip.x) * size.width, y: tip.y * size.height };
      const last = lastDot.current;
      // Move only part of the way each frame to smooth out shaking.
      dot = last ? { x: last.x + (raw.x - last.x) * 0.5, y: last.y + (raw.y - last.y) * 0.5 } : raw;
    }
    lastDot.current = dot;

    if (dot && (gesture === 'draw' || gesture === 'erase')) {
      missedFrames.current = 0;
      addPoint(dot, gesture === 'erase');
    } else if (++missedFrames.current > 3) {
      // Wait a few frames before ending the line so a quick flicker does not break it.
      finishStroke();
    }

    const progress = updateHold(gesture === 'hover' ? dot : null);
    drawCursor(dot, gesture, progress);
  });

  function undo() {
    finishStroke();
    const stroke = strokes.current.pop();
    if (stroke) undone.current.push(stroke);
    redrawPaper();
  }

  function redo() {
    const stroke = undone.current.pop();
    if (stroke) strokes.current.push(stroke);
    redrawPaper();
  }

  function clear() {
    current.current = null;
    strokes.current = [];
    undone.current = [];
    redrawPaper();
    context(liveRef)?.clearRect(0, 0, size.width, size.height);
  }

  function save() {
    finishStroke();
    const name = fileName('drawing', 'png');
    paperRef.current?.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await saveToRecordings(name, blob);
        showStatus(`Saved ${name}`);
      } catch {
        showStatus('Could not save the drawing');
      }
    }, 'image/png');
  }

  function showStatus(text: string) {
    setStatus(text);
    setTimeout(() => setStatus(''), 3000);
  }

  function onVideoReady() {
    const video = videoRef.current;
    if (video) setSize({ width: video.videoWidth, height: video.videoHeight });
  }

  const ratio = size.width / size.height;

  return (
    <div className="screen">
      <TopBar title="Air Drawing" onBack={onBack}>
        <span className={`mode mode-${mode}`}>{MODE_LABELS[mode]}</span>
      </TopBar>

      <main className="drawing-body">
        <div
          ref={stageRef}
          className={`stage ${showCamera ? '' : 'stage-plain'}`}
          style={{ aspectRatio: `${size.width} / ${size.height}`, width: `min(100%, calc((100vh - 230px) * ${ratio}))` }}
        >
          <video ref={videoRef} className="mirrored" autoPlay playsInline muted onLoadedMetadata={onVideoReady} />
          <canvas ref={paperRef} width={size.width} height={size.height} />
          <canvas ref={liveRef} width={size.width} height={size.height} />
          <canvas ref={cursorRef} width={size.width} height={size.height} />

          <div className="air-toolbar">
            <div className="tool-group">
              {COLORS.map((c) => (
                <button
                  key={c}
                  data-air
                  className={`swatch ${c === color ? 'active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                  aria-label={`Colour ${c}`}
                />
              ))}
              <label className="swatch swatch-custom" title="Custom colour">
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
              </label>
            </div>

            <div className="tool-group">
              {STYLES.map((s) => (
                <button key={s} data-air className={`tool ${s === style ? 'active' : ''}`} onClick={() => setStyle(s)}>
                  {s}
                </button>
              ))}
            </div>

            <div className="tool-group">
              <button data-air className="tool" onClick={undo}>Undo</button>
              <button data-air className="tool" onClick={redo}>Redo</button>
              <button data-air className="tool" onClick={clear}>Clear</button>
              <button data-air className="tool" onClick={save}>Save</button>
            </div>
          </div>

          {error && <p className="stage-message">{error}</p>}
        </div>

        <div className="drawing-controls">
          <label className="slider">
            <span>Brush <b>{brushSize}px</b></span>
            <input type="range" min={2} max={40} value={brushSize} onChange={(e) => setBrushSize(+e.target.value)} />
          </label>
          <label className="slider">
            <span>Eraser <b>{eraserSize}px</b></span>
            <input type="range" min={10} max={120} value={eraserSize} onChange={(e) => setEraserSize(+e.target.value)} />
          </label>
          <label className="slider">
            <span>Opacity <b>{Math.round(opacity * 100)}%</b></span>
            <input type="range" min={10} max={100} value={opacity * 100} onChange={(e) => setOpacity(+e.target.value / 100)} />
          </label>
          <button className="text-button" onClick={() => setShowCamera(!showCamera)}>
            {showCamera ? 'Hide camera' : 'Show camera'}
          </button>
          <p className="hint">
            {status || 'Index finger draws. Two fingers move without drawing and hold on a button to press it. Pinky erases.'}
          </p>
        </div>
      </main>
    </div>
  );
}
