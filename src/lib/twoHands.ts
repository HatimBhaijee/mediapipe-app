// Finds up to two hands in a video, using MediaPipe's Hand Landmarker.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { Point } from './hands';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export type FoundHand = { points: Point[]; side: 'left' | 'right' };

let landmarker: HandLandmarker | null = null;
let loading: Promise<void> | null = null;
let lastTime = 0;

export function loadTwoHands() {
  loading ??= FilesetResolver.forVisionTasks(WASM)
    .then(async (vision) => {
      const options = (delegate: 'GPU' | 'CPU') => ({
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: 'VIDEO' as const,
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.5,
      });
      // The graphics card is fastest. Some computers cannot use it, so fall back to the processor.
      try {
        return await HandLandmarker.createFromOptions(vision, options('GPU'));
      } catch {
        return HandLandmarker.createFromOptions(vision, options('CPU'));
      }
    })
    .then((created) => {
      landmarker = created;
    });
  return loading;
}

// Returns each hand in the video: its 21 points (0 to 1 of the video size) and which hand it is.
export function findTwoHands(video: HTMLVideoElement): FoundHand[] {
  if (!landmarker) return [];
  // Each frame must have a later time than the one before.
  lastTime = Math.max(performance.now(), lastTime + 1);
  try {
    const result = landmarker.detectForVideo(video, lastTime);
    return result.landmarks.map((points, i) => ({
      points,
      // MediaPipe names hands as if the picture were mirrored. This video is not, so the names swap.
      side: result.handedness[i]?.[0]?.categoryName === 'Left' ? 'right' : 'left',
    }));
  } catch {
    return [];
  }
}
