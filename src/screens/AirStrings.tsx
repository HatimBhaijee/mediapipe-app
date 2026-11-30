import { useEffect, useRef, useState } from 'react';
import TopBar from '../components/TopBar';
import { useCamera } from '../lib/camera';
import { findTwoHands, loadTwoHands } from '../lib/twoHands';
import { fileName, saveToRecordings } from '../lib/save';
import { StringBoard } from '../strings/board';
import { HandSmoother } from '../strings/smooth';
import { StringSound } from '../strings/sound';
import { NOTES } from '../strings/music';
import type { Note } from '../strings/music';
import '../strings/strings.css';

const GUIDE = [
  ['Draw a string', 'Pinch with both hands, pull them apart, then let go.'],
  ['Pitch', 'Longer strings play lower.'],
  ['Pluck', 'Flick a fingertip across a string.'],
  ['Strum', 'Brush an open hand across the strings.'],
  ['Cut a string', 'Swipe a closed fist through it.'],
  ['Clear all', 'Hold two fists still for a moment.'],
];

// Left hand fingers pick the row, right hand fingers pick the note in it.
const NOTE_ROWS = [
  ['C', 'C#', 'D'],
  ['D#', 'E', 'F'],
  ['F#', 'G', 'G#'],
  ['A', 'A#', 'B'],
];

function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

// Whether the instructions are shown is remembered in this browser.
function guideWasHidden() {
  try {
    return localStorage.getItem('stringsGuide') === 'hidden';
  } catch {
    return false;
  }
}

export default function AirStrings({ onBack }: { onBack: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sound = useRef<StringSound | null>(null);
  const board = useRef<StringBoard | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);

  const [started, setStarted] = useState(false);
  const [cameraId, setCameraId] = useState('');
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [note, setNote] = useState<Note>('C');
  const [picking, setPicking] = useState(false);
  const [handsState, setHandsState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [showGuide, setShowGuide] = useState(() => !guideWasHidden());
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [status, setStatus] = useState('');

  // An empty id means any camera. Nothing opens until Start is clicked.
  const camera = useCamera(videoRef, started ? cameraId : null, false, true);

  // Sound can only start after a click, so the camera, sound and hand tracking all start here.
  function start() {
    const created = new StringSound();
    created.context.resume().catch(() => {});
    sound.current = created;
    board.current = new StringBoard(created);
    board.current.note = note;
    board.current.onNoteChange = setNote;
    setStarted(true);
    loadTwoHands()
      .then(() => setHandsState('ready'))
      .catch(() => setHandsState('failed'));
  }

  // Stop recording and the sound when leaving the screen.
  useEffect(
    () => () => {
      recorder.current?.stop();
      sound.current?.close();
    },
    [],
  );

  // List the cameras once one is open (names only show after permission), and again when one is plugged in or out.
  useEffect(() => {
    if (!camera.track) return;
    const list = () =>
      navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => setCameras(devices.filter((d) => d.kind === 'videoinput')))
        .catch(() => {});
    list();
    navigator.mediaDevices.addEventListener('devicechange', list);
    return () => navigator.mediaDevices.removeEventListener('devicechange', list);
  }, [camera.track]);

  // Every screen refresh: draw the camera, find the hands on each new video frame, then draw the strings.
  useEffect(() => {
    if (!started) return;
    let frame = 0;
    let lastVideoTime = -1;
    const smoother = new HandSmoother();

    const loop = () => {
      frame = requestAnimationFrame(loop);
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!video || !canvas || !ctx || !board.current) return;

      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.fillStyle = '#0e0e0e';
      ctx.fillRect(0, 0, width, height);
      const time = performance.now();

      if (video.readyState >= 2 && video.videoWidth) {
        // The video fills the screen, cut at the edges if needed, and is mirrored like a mirror.
        const fit = Math.max(width / video.videoWidth, height / video.videoHeight);
        const w = video.videoWidth * fit;
        const h = video.videoHeight * fit;
        const x = (width - w) / 2;
        const y = (height - h) / 2;
        ctx.save();
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, x, y, w, h);
        ctx.restore();
        // A light dark layer so the thin strings stand out.
        ctx.fillStyle = 'rgba(14, 14, 14, 0.3)';
        ctx.fillRect(0, 0, width, height);

        if (video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;
          const hands = findTwoHands(video).map(({ points, side }) => ({
            side,
            points: points.map((p) => ({ x: width - (x + p.x * w), y: y + p.y * h, z: p.z })),
          }));
          board.current.update(smoother.smooth(hands, time), time, width);
        }
      }
      board.current.draw(ctx, time);
    };

    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [started]);

  function pickNote(next: Note) {
    setNote(next);
    if (board.current) board.current.note = next;
    setPicking(false);
  }

  function toggleGuide() {
    const next = !showGuide;
    setShowGuide(next);
    try {
      localStorage.setItem('stringsGuide', next ? 'shown' : 'hidden');
    } catch {
      // Not saved. The choice still works until the page is closed.
    }
  }

  // ---------- Recording ----------

  // Tick the recording timer once a second.
  useEffect(() => {
    if (recordingSince === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [recordingSince]);

  // Records what is on screen (camera, hands and strings) together with the sound.
  function startRecording() {
    const canvas = canvasRef.current;
    if (!canvas || !sound.current || recorder.current) return;

    const stream = new MediaStream([
      ...canvas.captureStream(30).getVideoTracks(),
      ...sound.current.forRecording.stream.getAudioTracks(),
    ]);
    const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    rec.onstop = () => save(new Blob(chunks, { type: 'video/webm' }));
    rec.start(1000);

    recorder.current = rec;
    setRecordingSince(Date.now());
    setNow(Date.now());
  }

  function stopRecording() {
    recorder.current?.stop();
    recorder.current = null;
    setRecordingSince(null);
  }

  async function save(file: Blob) {
    const name = fileName('strings', 'webm');
    try {
      await saveToRecordings(name, file);
      showStatus(`Saved ${name}`);
    } catch {
      showStatus('Could not save the recording');
    }
  }

  function showStatus(text: string) {
    setStatus(text);
    setTimeout(() => setStatus(''), 3000);
  }

  const recording = recordingSince !== null;
  const selectedCamera = camera.track?.getSettings().deviceId ?? '';
  const message = camera.error
    ? camera.error
    : handsState === 'failed'
      ? 'Could not load hand tracking. Check your internet connection and reload.'
      : handsState === 'loading'
        ? 'Loading hand tracking...'
        : '';

  return (
    <div className="screen">
      <TopBar title="Air Strings" onBack={onBack}>
        {started && (
          <div className="strings-tools">
            {cameras.length > 0 && (
              <select
                className="strings-select"
                value={selectedCamera}
                onChange={(e) => setCameraId(e.target.value)}
                aria-label="Camera"
              >
                {cameras.map((c, i) => (
                  <option key={c.deviceId} value={c.deviceId}>
                    {c.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
            )}
            <button className={`strings-button ${recording ? 'recording' : ''}`} onClick={recording ? stopRecording : startRecording}>
              <span className="rec-dot" />
              {recording ? `Stop ${formatTime(now - recordingSince)}` : 'Record'}
            </button>
            <button className="strings-button" onClick={() => board.current?.clear()}>Clear</button>
            <button className="strings-button" onClick={toggleGuide}>{showGuide ? 'Hide help' : 'Help'}</button>
          </div>
        )}
      </TopBar>

      <main className="strings-stage">
        <video ref={videoRef} className="strings-source" autoPlay playsInline muted />
        <canvas ref={canvasRef} className="strings-canvas" />

        {!started && (
          <div className="strings-start">
            <div className="strings-start-box">
              <h3>Air Strings</h3>
              <p>Draw strings between your hands and pluck them to play. This uses your camera to see your hands, and plays sound.</p>
              <button className="strings-start-button" onClick={start}>Start</button>
            </div>
          </div>
        )}

        {started && (
          <>
            <div className="strings-note">
              <button className="strings-note-button" onClick={() => setPicking(!picking)}>
                <span className="strings-label">Note</span>
                <span className="strings-note-name">{note}</span>
              </button>
              {picking && (
                <div className="strings-notes">
                  {NOTES.map((n) => (
                    <button key={n} className={n === note ? 'active' : ''} onClick={() => pickNote(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {showGuide && (
              <aside className="strings-guide">
                <h3>How to play</h3>
                <dl>
                  <div>
                    <dt>Pick a note</dt>
                    <dd>Show fingers on both hands and hold still. Left hand picks the row, right hand the note.</dd>
                  </div>
                </dl>
                <table className="strings-table">
                  <thead>
                    <tr>
                      <th />
                      <th>Right 1</th>
                      <th>Right 2</th>
                      <th>Right 3</th>
                    </tr>
                  </thead>
                  <tbody>
                    {NOTE_ROWS.map((row, i) => (
                      <tr key={i}>
                        <th>Left {i + 1}</th>
                        {row.map((n) => (
                          <td key={n} className={n === note ? 'active' : ''}>{n}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <dl>
                  {GUIDE.map(([action, how]) => (
                    <div key={action}>
                      <dt>{action}</dt>
                      <dd>{how}</dd>
                    </div>
                  ))}
                </dl>
              </aside>
            )}

            {message && <p className="stage-message">{message}</p>}
            {status && <p className="stage-status">{status}</p>}
          </>
        )}
      </main>
    </div>
  );
}
