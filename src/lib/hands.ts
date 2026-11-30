import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

export type Point = { x: number; y: number; z: number };
type HandListener = (hand: Point[] | null) => void;

// Pairs of points that make up the lines of a hand, used to draw it.
export const HAND_LINES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

// Hands is loaded by the <script> tag in index.html.
const mp = window as any;

// One model is shared by every screen, so it only downloads once.
let model: any = null;
let listener: HandListener = () => {};
let busy = false;

function getModel() {
  if (!model) {
    model = new mp.Hands({
      locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
    });
    model.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.5,
    });
    model.onResults((results: any) => listener(results.multiHandLandmarks?.[0] ?? null));
  }
  return model;
}

// Sends every frame of the video to the model and calls onHand with the
// 21 points of the hand it finds, or null when no hand is visible.
export function useHands(videoRef: RefObject<HTMLVideoElement | null>, onHand: HandListener) {
  const callback = useRef(onHand);

  useEffect(() => {
    callback.current = onHand;
  });

  useEffect(() => {
    const hands = getModel();
    listener = (hand) => callback.current(hand);
    let stopped = false;

    async function loop() {
      if (stopped) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && !busy) {
        busy = true;
        try {
          await hands.send({ image: video });
        } catch (error) {
          console.error(error);
        } finally {
          busy = false;
        }
      }
      requestAnimationFrame(loop);
    }

    loop();
    return () => {
      stopped = true;
      listener = () => {};
    };
  }, [videoRef]);
}