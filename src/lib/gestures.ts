import type { Point } from './hands';

// Hand point numbers used below:
// 0 wrist, 2 thumb base, 4 thumb tip, 5 index base, 8 index tip,
// 9 middle base, 12 middle tip, 16 ring tip, 20 pinky tip.

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Distance from wrist to middle finger base, used as the size of the hand.
export function handSize(hand: Point[]) {
  return distance(hand[0], hand[9]);
}

// A finger is up when its tip is further from the wrist than its middle joint.
function isUp(hand: Point[], tip: number, joint: number) {
  return distance(hand[tip], hand[0]) > distance(hand[joint], hand[0]) * 1.1;
}

export function fingersUp(hand: Point[]) {
  return {
    thumb: distance(hand[4], hand[5]) > handSize(hand) * 0.5,
    index: isUp(hand, 8, 6),
    middle: isUp(hand, 12, 10),
    ring: isUp(hand, 16, 14),
    pinky: isUp(hand, 20, 18),
  };
}

export type DrawGesture = 'draw' | 'hover' | 'erase' | 'idle';

export function readDrawGesture(hand: Point[] | null): DrawGesture {
  if (!hand) return 'idle';
  const f = fingersUp(hand);
  if (f.pinky && !f.index) return 'erase';
  if (f.index && f.middle && !f.pinky) return 'hover';
  if (f.index && !f.middle && !f.pinky) return 'draw';
  return 'idle';
}

export type PtzGesture = 'palm' | 'zoom' | 'fist' | 'thumbsUp' | 'thumbsDown' | 'peace' | 'three' | 'none';

export function readPtzGesture(hand: Point[] | null): PtzGesture {
  if (!hand) return 'none';
  const f = fingersUp(hand);

  if (f.index && f.middle && f.ring && f.pinky) return 'palm';
  if (f.index && f.middle && f.ring) return 'three';
  if (f.index && f.middle) return 'peace';
  if (f.index && !f.middle && !f.ring && !f.pinky) return 'zoom';

  if (!f.index && !f.middle && !f.ring && !f.pinky) {
    if (!f.thumb) return 'fist';
    // How far the thumb tip sits above its base. Negative means below.
    const lift = (hand[2].y - hand[4].y) / handSize(hand);
    if (lift > 0.4) return 'thumbsUp';
    if (lift < -0.4) return 'thumbsDown';
    return 'fist';
  }

  return 'none';
}