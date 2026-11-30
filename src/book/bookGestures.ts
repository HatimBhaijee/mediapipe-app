import type { Point } from '../lib/hands';
import { distance, fingersUp, handSize } from '../lib/gestures';

export type BookGesture = 'palm' | 'fist' | 'pinch' | 'twoFingers' | 'other' | 'none';

export function readBookGesture(hand: Point[] | null): BookGesture {
  if (!hand) return 'none';
  const size = handSize(hand);

  // Thumb and index tips touching, with the index finger reaching out (not curled into a fist).
  const touching = distance(hand[4], hand[8]) < size * 0.3;
  const reaching = distance(hand[8], hand[0]) > distance(hand[5], hand[0]) * 1.25;
  if (touching && reaching) return 'pinch';

  const f = fingersUp(hand);
  const up = [f.index, f.middle, f.ring, f.pinky].filter(Boolean).length;
  if (up === 4) return 'palm';
  if (f.index && f.middle && !f.ring && !f.pinky) return 'twoFingers';
  if (up === 0 && !f.thumb) return 'fist';
  return 'other';
}

// Notices a lazy flick of the fingers to one side, like brushing a page away.
// It watches how far the fingers lean left or right of the wrist. A flick counts when the
// fingers lean out past a line. Bringing the hand back upright never counts.
// Returns 1 for a flick to the left (next), -1 for a flick to the right (previous), 0 for none.
export class SwipeDetector {
  private armed = true;          // the hand has come back upright since the last flick
  private lastDirection = 0;
  private uprightSince = 0;      // when the hand last came back upright
  private frames = 0;            // frames in a row the fingers have leaned past the line

  update(hand: Point[] | null, now: number): 1 | -1 | 0 {
    if (!hand) {
      this.frames = 0;
      return 0;
    }

    // How far the middle fingertip leans from the wrist, in hand sizes. The view is mirrored.
    const lean = (hand[0].x - hand[12].x) / handSize(hand);

    if (Math.abs(lean) < 0.45) {
      if (!this.armed) {
        this.armed = true;
        this.uprightSince = now;
      }
      this.frames = 0;
      return 0;
    }
    if (!this.armed || Math.abs(lean) < 0.9) {
      this.frames = 0;
      return 0;
    }
    // Two frames in a row, so a single shaky frame does not count.
    if (++this.frames < 2) return 0;

    const direction = lean < 0 ? 1 : -1;
    this.armed = false;
    this.frames = 0;

    // Going the other way needs a short pause upright first, so a wave that swings past upright does not go back.
    if (this.lastDirection !== 0 && direction !== this.lastDirection && now - this.uprightSince < 500) return 0;

    this.lastDirection = direction;
    return direction;
  }
}

// Notices a gesture held still for a moment. Fires once per hold.
export class HoldDetector {
  private gesture: BookGesture = 'none';
  private since = 0;
  private anchor = { x: 0, y: 0 };
  private fired = false;

  update(gesture: BookGesture, point: { x: number; y: number } | null, now: number) {
    const moved = point ? Math.hypot(point.x - this.anchor.x, point.y - this.anchor.y) : 0;
    if (gesture !== this.gesture || moved > 0.06) {
      this.gesture = gesture;
      this.since = now;
      this.anchor = point ?? { x: 0, y: 0 };
      this.fired = false;
      return null;
    }
    if (this.fired || now - this.since < 2000) return null;
    this.fired = true;
    return gesture;
  }
}