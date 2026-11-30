// Finds people on the PTZ camera who are holding a hand up above their head, so a
// member can raise a hand to take over tracking. It looks at the whole body (arms and
// head), which works from much further away than looking at the fingers.
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

// Body points used here: 0 is the nose, 15 and 16 are the wrists.
const NOSE = 0;
const WRISTS = [15, 16];

let landmarker: PoseLandmarker | null = null;
let loading: Promise<void> | null = null;
let lastTime = 0;

export function loadRoomHands() {
  loading ??= FilesetResolver.forVisionTasks(WASM)
    .then((vision) => PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL },
      runningMode: 'VIDEO',
      numPoses: 4,
    }))
    .then((created) => {
      landmarker = created;
    });
  return loading;
}

// Returns where the head is (0 to 1 of the video size) of everyone holding a wrist above their nose.
export function findRaisedHands(video: HTMLVideoElement): { x: number; y: number }[] {
  if (!landmarker) return [];
  // Each frame must have a later time than the one before.
  lastTime = Math.max(performance.now(), lastTime + 1);
  try {
    return landmarker
      .detectForVideo(video, lastTime)
      .landmarks.filter((body) => WRISTS.some((w) => (body[w].visibility ?? 1) > 0.5 && body[w].y < body[NOSE].y))
      .map((body) => ({ x: body[NOSE].x, y: body[NOSE].y }));
  } catch {
    return [];
  }
}
