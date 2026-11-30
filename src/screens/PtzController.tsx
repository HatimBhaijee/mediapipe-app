import { useEffect, useRef, useState } from 'react';
import TopBar from '../components/TopBar';
import { CenterIcon, ChevronIcon, MinusIcon, PlusIcon } from '../components/Icons';
import { centerCamera, findHandCamera, moveCamera, useCamera } from '../lib/camera';
import type { Axis } from '../lib/camera';
import { useHands } from '../lib/hands';
import { drawHand } from '../lib/drawHand';
import { readPtzGesture } from '../lib/gestures';
import type { PtzGesture } from '../lib/gestures';
import { findRaisedHands, loadRoomHands } from '../lib/roomHands';
import { detectFaces, loadFaceModels, loadMembers, recogniseAll, registerFace, saveMembers } from '../lib/faces';
import type { Face, Member } from '../lib/faces';
import { fileName, saveToRecordings } from '../lib/save';

type Move = { axis: Axis; direction: number; search?: boolean };
type Named = { face: Face; member: Member | null };

const GESTURE_LABELS: Record<PtzGesture, string> = {
  palm: 'Open palm',
  zoom: 'Pinch',
  fist: 'Fist',
  thumbsUp: 'Thumbs up',
  thumbsDown: 'Thumbs down',
  peace: 'Two fingers',
  three: 'Three fingers',
  none: 'No gesture',
};

const GUIDE = [
  ['Raise a hand high', 'Take over tracking'],
  ['Fist', 'Pause or resume tracking'],
  ['Thumbs up', 'Record'],
  ['Thumbs down', 'Stop and save'],
  ['Two fingers', 'Snapshot'],
  ['Three fingers', 'Stop tracking and centre'],
];

// How many frames in a row a gesture must be held before it triggers an action.
const HOLD_FRAMES = 12;
// How long the person can be out of sight before the camera starts searching.
const LOST_AFTER_MS = 1500;
// How long the camera keeps following a face it cannot recognise (someone turned away).
const KEEP_UNRECOGNISED_MS = 3000;
// While searching, the camera stops this long after each step so it can look for faces.
const SEARCH_PAUSE_MS = 700;
// How long a member holds a hand up to take over the camera.
const TAKEOVER_MS = 2000;
// How long the raised hand can be missed before the takeover starts again.
const RAISE_GAP_MS = 1000;

function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function PtzController({ cameraId, onBack }: { cameraId: string; onBack: () => void }) {
  const mainVideoRef = useRef<HTMLVideoElement>(null);
  const facesCanvasRef = useRef<HTMLCanvasElement>(null);
  const handVideoRef = useRef<HTMLVideoElement>(null);
  const handCanvasRef = useRef<HTMLCanvasElement>(null);

  const [handCameraId, setHandCameraId] = useState<string | null>(null);
  const [gesturesOn, setGesturesOn] = useState(true);
  const [gesture, setGesture] = useState<PtzGesture>('none');
  const [recordingSince, setRecordingSince] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [status, setStatus] = useState('');

  const [members, setMembers] = useState<Member[]>(loadMembers);
  const [target, setTarget] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [locked, setLocked] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [newName, setNewName] = useState('');
  const [registering, setRegistering] = useState(false);
  const [registerMessage, setRegisterMessage] = useState('');
  const [raising, setRaising] = useState<string | null>(null);

  const buttonMove = useRef<Move | null>(null);
  const trackMove = useRef<Move | null>(null);
  const moving = useRef(false);
  const movedAt = useRef(0);
  const sweep = useRef(1);
  // Where the tracked member was last seen, and when they were last recognised.
  const lastSeen = useRef<{ x: number; y: number; time: number; recognisedAt: number } | null>(null);
  // Looks in a row the member was recognised, before the camera locks on to them.
  const confirmed = useRef(0);
  const held = useRef({ gesture: 'none' as PtzGesture, frames: 0, done: false });
  const recorder = useRef<MediaRecorder | null>(null);
  const raise = useRef<{ name: string; since: number; seen: number } | null>(null);

  // The face loop runs on its own, so it reads the latest choices from here.
  const live = useRef({ target, paused, members, gesturesOn });
  live.current = { target, paused, members, gesturesOn };

  const ptz = useCamera(mainVideoRef, cameraId, true);
  useCamera(handVideoRef, handCameraId);

  useEffect(() => {
    findHandCamera(cameraId).then(setHandCameraId);
  }, [cameraId]);

  // Every 150ms, move the camera. Tracking comes first, the on-screen buttons second.
  useEffect(() => {
    const timer = setInterval(() => {
      const move = trackMove.current ?? buttonMove.current;
      if (!move || !ptz.track || moving.current) return;
      if (move.search && performance.now() - movedAt.current < SEARCH_PAUSE_MS) return;
      // Following a face moves one step for each look, so the camera never overshoots.
      if (move === trackMove.current && !move.search) trackMove.current = null;
      moving.current = true;
      moveCamera(ptz.track, move.axis, move.direction)
        .then((moved) => {
          // A search turns around when it reaches the end of the camera's range.
          if (!moved && move.search) sweep.current *= -1;
          movedAt.current = performance.now();
        })
        .catch(() => {})
        .finally(() => (moving.current = false));
    }, 150);
    return () => clearInterval(timer);
  }, [ptz.track]);

  // Looks for faces on the PTZ camera, over and over.
  useEffect(() => {
    let stopped = false;

    async function loop() {
      loadRoomHands().catch(() => setStatus('Could not load raise-hand takeover. Check your internet connection.'));
      await loadFaceModels();
      setModelsReady(true);
      while (!stopped) {
        const video = mainVideoRef.current;
        if (video && video.readyState >= 2) {
          const startedAt = performance.now();
          const faces = await detectFaces(video);
          const raised = findRaisedHands(video);
          if (stopped) break;
          follow(faces, raised, startedAt);
        }
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    }

    loop().catch(() => setStatus('Could not load face recognition. Check your internet connection.'));
    return () => {
      stopped = true;
    };
  }, []);

  // Decides where the camera should move to keep the chosen member in the middle.
  function follow(faces: Face[], raised: { x: number; y: number }[], startedAt: number) {
    const { target, paused, members } = live.current;
    const who = recogniseAll(faces, members);
    const named = faces.map((face, i) => ({ face, member: who[i] }));
    checkTakeover(named, raised, startedAt);

    const found = target ? findTarget(named, target, startedAt) : null;
    drawFaces(named, found, target);

    if (!target || paused) {
      trackMove.current = null;
      return;
    }

    if (found) {
      setLocked(true);
      // Ignore looks taken while the camera was still moving, so it does not overshoot.
      if (startedAt < movedAt.current + 300) {
        trackMove.current = null;
        return;
      }
      const x = centerX(found);
      const y = centerY(found);
      if (x < 0.35) trackMove.current = { axis: 'pan', direction: -1 };
      else if (x > 0.65) trackMove.current = { axis: 'pan', direction: 1 };
      else if (y < 0.3) trackMove.current = { axis: 'tilt', direction: 1 };
      else if (y > 0.7) trackMove.current = { axis: 'tilt', direction: -1 };
      else trackMove.current = null;
      return;
    }

    setLocked(false);
    // Hold still when they were only just lost (they may come straight back) or when they
    // have just been spotted and are being checked. Otherwise sweep left and right to search.
    const last = lastSeen.current;
    const waiting = (last && startedAt - last.time < LOST_AFTER_MS) || confirmed.current > 0;
    trackMove.current = waiting ? null : { axis: 'pan', direction: sweep.current, search: true };
  }

  // Picks the face of the member being tracked, or null when they are not in view.
  // It only ever picks their face, or a face it cannot recognise right where they just were.
  // It never picks a face recognised as one of the other members.
  function findTarget(named: Named[], target: string, time: number) {
    const last = lastSeen.current;

    // Locked on: stay with the face closest to where they just were. A face that cannot be
    // recognised (they turned away) is followed for a few seconds at most.
    if (last && time - last.time < LOST_AFTER_MS && time - last.recognisedAt < KEEP_UNRECOGNISED_MS) {
      const away = (face: Face) => Math.hypot(centerX(face) - last.x, centerY(face) - last.y);
      const near = named
        .filter((n) => (!n.member || n.member.name === target) && away(n.face) < 0.25)
        .sort((a, b) => away(a.face) - away(b.face))[0];
      if (near) {
        const isThem = near.member?.name === target;
        lastSeen.current = { x: centerX(near.face), y: centerY(near.face), time, recognisedAt: isThem ? time : last.recognisedAt };
        confirmed.current = 0;
        return near.face;
      }
    }

    // Not locked on: lock only after they are recognised in two looks in a row,
    // so one wrong match never sends the camera to someone else.
    const recognised = named.find((n) => n.member?.name === target)?.face;
    if (!recognised) {
      confirmed.current = 0;
      return null;
    }
    confirmed.current++;
    if (confirmed.current < 2) return null;
    lastSeen.current = { x: centerX(recognised), y: centerY(recognised), time, recognisedAt: time };
    confirmed.current = 0;
    return recognised;
  }

  function drawFaces(named: Named[], found: Face | null, target: string | null) {
    const canvas = facesCanvasRef.current;
    const video = mainVideoRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !video || !ctx) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.font = '600 22px Manrope, sans-serif';

    for (const { face, member } of named) {
      const isTarget = face === found;
      const name = isTarget ? target : member?.name;
      const x = face.x * canvas.width;
      const y = face.y * canvas.height;
      ctx.strokeStyle = isTarget ? '#D9BF7A' : 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = isTarget ? 4 : 2;
      ctx.strokeRect(x, y, face.width * canvas.width, face.height * canvas.height);
      if (name) {
        // Dark strip behind the name so it can be read on any background.
        ctx.fillStyle = 'rgba(14, 14, 14, 0.75)';
        ctx.fillRect(x, y - 34, ctx.measureText(name).width + 16, 30);
        ctx.fillStyle = isTarget ? '#D9BF7A' : '#FFFFFF';
        ctx.fillText(name, x + 8, y - 12);
      }
    }
  }

  // A member who holds a hand up above their head for 2 seconds takes over the camera.
  function checkTakeover(named: Named[], raised: { x: number; y: number }[], time: number) {
    if (!live.current.gesturesOn) return;

    let raiser: string | null = null;
    for (const head of raised) {
      // The raised hand belongs to the face around that person's nose.
      const owner = named.find(
        (n) => Math.abs(head.x - centerX(n.face)) < n.face.width * 0.75 && Math.abs(head.y - centerY(n.face)) < n.face.height * 0.75,
      );
      if (owner?.member && owner.member.name !== live.current.target) raiser = owner.member.name;
    }

    const current = raise.current;
    if (!raiser) {
      // Allow a short gap, in case the hand or the face is missed for a moment.
      if (current && time - current.seen > RAISE_GAP_MS) {
        raise.current = null;
        setRaising(null);
      }
      return;
    }
    if (!current || current.name !== raiser) {
      raise.current = { name: raiser, since: time, seen: time };
      setRaising(raiser);
      return;
    }
    current.seen = time;
    if (time - current.since >= TAKEOVER_MS) {
      raise.current = null;
      setRaising(null);
      track(raiser);
    }
  }

  const centerX = (face: Face) => face.x + face.width / 2;
  const centerY = (face: Face) => face.y + face.height / 2;

  // ---------- Members ----------

  // Starts tracking a member, or stops tracking when name is null.
  function track(name: string | null) {
    lastSeen.current = null;
    confirmed.current = 0;
    trackMove.current = null;
    setPaused(false);
    setLocked(false);
    setTarget(name);
  }

  // Clicking the selected member again stops tracking.
  function select(name: string) {
    track(name === target ? null : name);
  }

  function stopTracking() {
    track(null);
    center();
  }

  async function register() {
    const name = newName.trim();
    if (!name) return setRegisterMessage('Enter a name first.');
    if (members.some((m) => m.name.toLowerCase() === name.toLowerCase())) return setRegisterMessage('That name is already registered.');
    if (!handVideoRef.current) return;

    setRegistering(true);
    setRegisterMessage('Look at the webcam and slowly turn your head a little...');
    try {
      const member = await registerFace(handVideoRef.current, name);
      const next = [...members, member];
      setMembers(next);
      saveMembers(next);
      setNewName('');
      setRegisterMessage(`${name} is registered.`);
    } catch (error) {
      setRegisterMessage(error instanceof Error ? error.message : 'Could not register. Try again.');
    }
    setRegistering(false);
  }

  function remove(name: string) {
    const next = members.filter((m) => m.name !== name);
    setMembers(next);
    saveMembers(next);
    if (target === name) track(null);
  }

  // ---------- Gestures ----------

  // Tick the recording timer once a second.
  useEffect(() => {
    if (recordingSince === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [recordingSince]);

  // Stop recording if you leave the screen.
  useEffect(() => () => recorder.current?.stop(), []);

  useHands(handVideoRef, (hand) => {
    drawHand(handCanvasRef.current, handVideoRef.current, hand);

    const next = gesturesOn ? readPtzGesture(hand) : 'none';
    if (next !== gesture) setGesture(next);

    // Actions fire once, after the gesture has been held for a moment.
    if (next !== held.current.gesture) {
      held.current = { gesture: next, frames: 0, done: false };
      return;
    }
    held.current.frames++;
    if (held.current.done || held.current.frames < HOLD_FRAMES) return;
    held.current.done = true;

    if (next === 'fist' && target) setPaused(!paused);
    if (next === 'thumbsUp') startRecording();
    if (next === 'thumbsDown') stopRecording();
    if (next === 'peace') takeSnapshot();
    if (next === 'three') stopTracking();
  });

  // ---------- Recording ----------

  function startRecording() {
    const stream = mainVideoRef.current?.srcObject as MediaStream | null;
    if (!stream || recorder.current) return;

    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => save(fileName('recording', 'webm'), new Blob(chunks, { type: 'video/webm' }));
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

  function takeSnapshot() {
    const video = mainVideoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => blob && save(fileName('snapshot', 'png'), blob), 'image/png');
  }

  function center() {
    if (ptz.track) centerCamera(ptz.track).catch(() => {});
  }

  async function save(name: string, file: Blob) {
    try {
      await saveToRecordings(name, file);
      showStatus(`Saved ${name}`);
    } catch {
      showStatus('Could not save the file');
    }
  }

  function showStatus(text: string) {
    setStatus(text);
    setTimeout(() => setStatus(''), 3000);
  }

  // Props for a button that keeps moving the camera while it is pressed.
  function holdToMove(axis: Axis, direction: number) {
    const stop = () => (buttonMove.current = null);
    return {
      onPointerDown: () => (buttonMove.current = { axis, direction }),
      onPointerUp: stop,
      onPointerLeave: stop,
    };
  }

  const recording = recordingSince !== null;
  const trackLabel = (() => {
    if (!modelsReady) return 'Loading face recognition...';
    if (raising) return `${raising} is taking over...`;
    if (!target) return '';
    if (paused) return `Paused on ${target}`;
    return locked ? `Tracking ${target}` : `Searching for ${target}`;
  })();

  return (
    <div className="screen">
      <TopBar title="PTZ Controller" onBack={onBack}>
        <span className="mode">{gesturesOn ? GESTURE_LABELS[gesture] : 'Gestures off'}</span>
      </TopBar>

      <main className="ptz-body">
        <div className="ptz-stage">
          <video ref={mainVideoRef} autoPlay playsInline muted />
          <canvas ref={facesCanvasRef} className="faces-layer" />

          <div className="pip">
            <video ref={handVideoRef} className="mirrored" autoPlay playsInline muted />
            <canvas ref={handCanvasRef} />
          </div>

          {recording && (
            <div className="rec-badge">
              <span className="rec-dot" />
              REC {formatTime(now - recordingSince)}
            </div>
          )}
          {trackLabel && <div className={`track-badge ${locked && !paused ? 'locked' : ''}`}>{trackLabel}</div>}
          {ptz.error && <p className="stage-message">{ptz.error}</p>}
          {status && <p className="stage-status">{status}</p>}
        </div>

        <aside className="ptz-panel">
          <section>
            <h3>Members</h3>
            {members.length === 0 && <p className="panel-note">No members yet. Register someone below.</p>}
            <ul className="members">
              {members.map((m) => (
                <li key={m.name} className={m.name === target ? 'active' : ''}>
                  <button className="member" onClick={() => select(m.name)}>
                    <img src={m.photo} alt="" />
                    <span>{m.name}</span>
                  </button>
                  <button className="member-remove" onClick={() => remove(m.name)}>Remove</button>
                </li>
              ))}
            </ul>
            <div className="register">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && register()}
                placeholder="Name"
                maxLength={30}
              />
              <button className="panel-button" onClick={register} disabled={registering || !modelsReady}>
                {registering ? 'Looking...' : 'Register'}
              </button>
            </div>
            <p className="panel-note">{registerMessage || 'Look at the webcam while registering.'}</p>
          </section>

          <section>
            <h3>Move</h3>
            <div className="dpad">
              <button className="pad-button pad-up" {...holdToMove('tilt', 1)} aria-label="Tilt up"><ChevronIcon /></button>
              <button className="pad-button pad-left" {...holdToMove('pan', -1)} aria-label="Pan left"><ChevronIcon rotate={-90} /></button>
              <button className="pad-button pad-center" onClick={center} aria-label="Centre"><CenterIcon /></button>
              <button className="pad-button pad-right" {...holdToMove('pan', 1)} aria-label="Pan right"><ChevronIcon rotate={90} /></button>
              <button className="pad-button pad-down" {...holdToMove('tilt', -1)} aria-label="Tilt down"><ChevronIcon rotate={180} /></button>
            </div>
          </section>

          <section>
            <h3>Zoom</h3>
            <div className="zoom-row">
              <button className="pad-button" {...holdToMove('zoom', -1)} aria-label="Zoom out"><MinusIcon /></button>
              <button className="pad-button" {...holdToMove('zoom', 1)} aria-label="Zoom in"><PlusIcon /></button>
            </div>
          </section>

          <section>
            <h3>Capture</h3>
            <div className="capture-row">
              <button className={`panel-button ${recording ? 'recording' : ''}`} onClick={recording ? stopRecording : startRecording}>
                <span className="rec-dot" />
                {recording ? 'Stop' : 'Record'}
              </button>
              <button className="panel-button" onClick={takeSnapshot}>Snapshot</button>
            </div>
          </section>

          <section>
            <div className="section-head">
              <h3>Gestures</h3>
              <button className={`switch ${gesturesOn ? 'on' : ''}`} onClick={() => setGesturesOn(!gesturesOn)}>
                {gesturesOn ? 'On' : 'Off'}
              </button>
            </div>
            <ul className="guide">
              {GUIDE.map(([sign, action]) => (
                <li key={sign}><span>{sign}</span><span>{action}</span></li>
              ))}
            </ul>
          </section>
        </aside>
      </main>
    </div>
  );
}
