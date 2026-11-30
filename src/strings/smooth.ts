// Takes the small shakes out of hand points, using a "One Euro" filter: strong smoothing
// while a point is nearly still, very little while it moves fast, so quick moves do not lag.
import type { Point } from '../lib/hands';
import type { Hand } from './board';

const MIN_CUTOFF = 1.2; // lower is smoother when still
const BETA = 0.02;      // higher follows fast moves more closely
const SPEED_CUTOFF = 1;
const JUMP = 150;       // pixels: a hand that jumps further than this between frames starts fresh

function weight(cutoff: number, seconds: number) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / seconds);
}

// Smooths one number over time.
class OneEuro {
  private value = 0;
  private speed = 0;
  private time = -1;

  next(raw: number, time: number) {
    const seconds = (time - this.time) / 1000;
    // Start fresh when the point is new or was gone for a moment.
    if (this.time < 0 || seconds > 0.2) {
      this.value = raw;
      this.speed = 0;
      this.time = time;
      return raw;
    }
    if (seconds <= 0) return this.value;
    this.time = time;
    this.speed += weight(SPEED_CUTOFF, seconds) * ((raw - this.value) / seconds - this.speed);
    this.value += weight(MIN_CUTOFF + BETA * Math.abs(this.speed), seconds) * (raw - this.value);
    return this.value;
  }
}

export class HandSmoother {
  // An x and a y filter for each of the 21 points, for the left and the right hand.
  private filters = {
    left: Array.from({ length: 42 }, () => new OneEuro()),
    right: Array.from({ length: 42 }, () => new OneEuro()),
  };

  private wrists = { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } };

  smooth(hands: Hand[], time: number): Hand[] {
    return hands.map(({ points, side }) => {
      // A jump is the tracker losing and finding the hand, not a real move, so do not glide across.
      const wrist = this.wrists[side];
      if (Math.hypot(points[0].x - wrist.x, points[0].y - wrist.y) > JUMP) {
        this.filters[side] = Array.from({ length: 42 }, () => new OneEuro());
      }
      this.wrists[side] = { x: points[0].x, y: points[0].y };
      return this.smoothHand(points, side, time);
    });
  }

  private smoothHand(points: Point[], side: Hand['side'], time: number): Hand {
    return {
      side,
      points: points.map(
        (p, i): Point => ({
          x: this.filters[side][i * 2].next(p.x, time),
          y: this.filters[side][i * 2 + 1].next(p.y, time),
          z: p.z,
        }),
      ),
    };
  }
}
