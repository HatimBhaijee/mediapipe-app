// The strings on screen: drawing them with two hands, plucking them, cutting them,
// picking a note with finger counts, and drawing all of it on the canvas.
// Hand points here are in screen pixels.
import type { Point } from '../lib/hands';
import { HAND_LINES } from '../lib/hands';
import { fingersUp, handSize } from '../lib/gestures';
import { NOTES, frequency, noteColour, octaveFor } from './music';
import type { Note } from './music';

type Spot = { x: number; y: number };

export type Hand = { points: Point[]; side: 'left' | 'right' };

export type StringLine = {
  a: Spot;
  b: Spot;
  note: Note;
  octave: number;
  frequency: number;
  colour: string;
  pluckedAt: number;
  strength: number;
  cutAt: number;
};

type Sound = { pluck: (frequency: number, strength: number) => void };

const PICK_HOLD_MS = 600;   // hold the finger counts still this long to pick the note
const CLEAR_HOLD_MS = 1500; // hold both fists this long to clear every string
const RELEASE_MS = 120;     // a pinch must stay let go this long, so a missed frame does not place a string early
const FADE_MS = 300;        // how long a cut string takes to fade away
const GOLD = '#d9bf7a';

export class StringBoard {
  strings: StringLine[] = [];
  note: Note = 'C';
  onNoteChange: (note: Note) => void = () => {};

  // Slot 0 is always the left hand and slot 1 the right, so a hand keeps its own state.
  private slots: (Point[] | null)[] = [null, null];
  private pinching = [false, false];
  private tips = new Map<number, { spot: Spot; time: number }>();
  private fists: ({ spot: Spot; time: number } | null)[] = [null, null];
  private draft: { a: Spot; b: Spot } | null = null;
  private letGoAt = 0;
  private pick: { note: Note; row: number; since: number; wrists: Spot[]; done: boolean } | null = null;
  private fistsSince = 0;
  private width = 0;
  private sound: Sound;

  constructor(sound: Sound) {
    this.sound = sound;
  }

  clear() {
    this.strings = [];
    this.draft = null;
  }

  // Call once per video frame with the hands found, in screen pixels.
  update(hands: Hand[], now: number, width: number) {
    this.width = width;
    const before = this.slots;
    this.slots = [null, null];
    for (const hand of hands) {
      // A hand stays in the slot it was in last frame. MediaPipe's left or right label
      // only decides for a hand that just appeared, so a wrong label for a frame cannot swap them.
      let slot = hand.side === 'left' ? 0 : 1;
      const wrist = hand.points[0];
      const near = [0, 1]
        .filter((i) => before[i])
        .sort((i, j) => apart(before[i]![0], wrist) - apart(before[j]![0], wrist))[0];
      if (near !== undefined && apart(before[near]![0], wrist) < width * 0.08) slot = near;
      if (this.slots[slot]) slot = 1 - slot;
      this.slots[slot] = hand.points;
    }
    this.pinching = this.slots.map((hand, i) => (hand ? isPinching(hand, this.pinching[i]) : false));

    this.pickNote(now);
    this.checkClear(now);
    this.updateDrawing(now);
    this.cut(now);
    this.pluck(now);
    this.strings = this.strings.filter((s) => !s.cutAt || now - s.cutAt < FADE_MS);
  }

  private visible() {
    return this.slots.filter((hand): hand is Point[] => hand !== null);
  }

  // ---------- Picking a note with finger counts ----------

  // The left hand shows 1 to 4 fingers for the row, the right hand shows 1 to 3 for the
  // note in that row. Held still for a moment, the note is picked.
  private pickNote(now: number) {
    const [left, right] = this.slots;
    const row = left ? countFingers(left) : 0;
    const column = right ? countFingers(right) : 0;
    const valid = !this.pinching[0] && !this.pinching[1] && row >= 1 && row <= 4 && column >= 1 && column <= 3;
    if (!left || !right || !valid) {
      this.pick = null;
      return;
    }

    const note = NOTES[(row - 1) * 3 + column - 1];
    const wrists = [left, right].map((hand) => ({ x: hand[0].x, y: hand[0].y }));
    const moved = this.pick ? Math.max(...wrists.map((w, i) => apart(w, this.pick!.wrists[i]))) : 0;
    // Start again when the count changes or the hands move, so playing never picks a note by accident.
    if (!this.pick || this.pick.note !== note || moved > this.width * 0.03) {
      this.pick = { note, row, since: now, wrists, done: false };
      return;
    }
    if (!this.pick.done && now - this.pick.since >= PICK_HOLD_MS) {
      this.pick.done = true;
      this.note = note;
      this.onNoteChange(note);
    }
  }

  // ---------- Clearing ----------

  private checkClear(now: number) {
    const hands = this.visible();
    const bothFists = hands.length === 2 && hands.every(isFist);
    if (!bothFists) {
      this.fistsSince = 0;
      return;
    }
    if (this.fistsSince === -1) return; // already cleared, waiting for the fists to open
    this.fistsSince ||= now;
    if (now - this.fistsSince >= CLEAR_HOLD_MS) {
      this.clear();
      this.fistsSince = -1;
    }
  }

  // ---------- Drawing strings ----------

  private updateDrawing(now: number) {
    const [left, right] = this.slots;
    if (left && right && this.pinching[0] && this.pinching[1]) {
      this.letGoAt = 0;
      this.draft = { a: pinchSpot(left), b: pinchSpot(right) };
      return;
    }

    if (!this.draft) return;
    // Wait a moment after letting go, in case a hand was only missed for a frame.
    this.letGoAt ||= now;
    if (now - this.letGoAt < RELEASE_MS) return;

    if (apart(this.draft.a, this.draft.b) >= this.width * 0.06) this.strings.push(this.makeString(this.draft.a, this.draft.b));
    this.draft = null;
    this.letGoAt = 0;
  }

  private makeString(a: Spot, b: Spot): StringLine {
    const octave = octaveFor(apart(a, b), this.width);
    return {
      a,
      b,
      note: this.note,
      octave,
      frequency: frequency(this.note, octave),
      colour: noteColour(this.note),
      pluckedAt: -Infinity,
      strength: 0,
      cutAt: 0,
    };
  }

  // ---------- Cutting a string with a fist ----------

  private cut(now: number) {
    this.slots.forEach((hand, i) => {
      const last = this.fists[i];
      const fist = hand && isFist(hand) ? { x: hand[9].x, y: hand[9].y } : null;
      if (fist && last && now - last.time < 100) {
        for (const line of this.strings) {
          if (!line.cutAt && crosses(last.spot, fist, line.a, line.b)) line.cutAt = now;
        }
      }
      this.fists[i] = fist ? { spot: fist, time: now } : null;
    });
  }

  // ---------- Plucking ----------

  // A raised fingertip that crosses a string between two frames plucks it. With
  // only the index finger up it plucks one string; an open hand brushed across strums.
  private pluck(now: number) {
    this.slots.forEach((hand, i) => {
      if (!hand) return;
      const up = fingersUp(hand);
      const raised = [[8, up.index], [12, up.middle], [16, up.ring], [20, up.pinky]] as const;

      for (const [tip, isUp] of raised) {
        const key = i * 100 + tip;
        const last = this.tips.get(key);
        const spot = { x: hand[tip].x, y: hand[tip].y };
        this.tips.set(key, { spot, time: now });
        if (this.pinching[i] || !isUp || !last || now - last.time > 100) continue;
        const moved = apart(last.spot, spot);
        // A big jump means a hand was lost and found again, not a real movement.
        if (moved > this.width * 0.25) continue;

        for (const line of this.strings) {
          if (line.cutAt || now - line.pluckedAt < 150 || !crosses(last.spot, spot, line.a, line.b)) continue;
          line.strength = clamp(moved / (now - last.time) / 1.5, 0.15, 1);
          line.pluckedAt = now;
          this.sound.pluck(line.frequency, line.strength);
        }
      }
    });
  }

  // ---------- Drawing on the canvas ----------

  draw(ctx: CanvasRenderingContext2D, now: number) {
    for (const line of this.strings) this.drawString(ctx, line, now);
    if (this.draft) this.drawDraft(ctx);
    this.drawHands(ctx);
    this.drawClear(ctx, now);
    this.drawPick(ctx, now);
  }

  private drawString(ctx: CanvasRenderingContext2D, line: StringLine, now: number) {
    const age = now - line.pluckedAt;
    // How far the middle of the string swings. It dies away over about a second.
    const swing = line.strength * 12 * Math.exp(-age / 700);
    const dx = line.b.x - line.a.x;
    const dy = line.b.y - line.a.y;
    const length = Math.hypot(dx, dy) || 1;

    ctx.save();
    if (line.cutAt) ctx.globalAlpha = Math.max(0, 1 - (now - line.cutAt) / FADE_MS);
    ctx.strokeStyle = line.colour;
    ctx.shadowColor = line.colour;
    ctx.shadowBlur = 3 + swing * 1.5;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(line.a.x, line.a.y);
    if (swing > 0.3) {
      const wave = Math.sin(age * 0.08) * swing;
      for (let i = 1; i <= 32; i++) {
        const t = i / 32;
        const offset = Math.sin(Math.PI * t) * wave;
        ctx.lineTo(line.a.x + dx * t - (dy / length) * offset, line.a.y + dy * t + (dx / length) * offset);
      }
    } else {
      ctx.lineTo(line.b.x, line.b.y);
    }
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = line.colour;
    for (const end of [line.a, line.b]) {
      ctx.beginPath();
      ctx.arc(end.x, end.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha *= 0.7;
    ctx.font = '600 11px Manrope, sans-serif';
    ctx.fillText(`${line.note}${line.octave}`, line.a.x + 8, line.a.y - 8);
    ctx.restore();
  }

  private drawDraft(ctx: CanvasRenderingContext2D) {
    const { a, b } = this.draft!;
    const octave = octaveFor(apart(a, b), this.width);
    ctx.save();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    label(ctx, `${this.note}${octave}`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 14);
    ctx.restore();
  }

  private drawHands(ctx: CanvasRenderingContext2D) {
    ctx.save();
    this.slots.forEach((hand, i) => {
      if (!hand) return;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const [from, to] of HAND_LINES) {
        ctx.moveTo(hand[from].x, hand[from].y);
        ctx.lineTo(hand[to].x, hand[to].y);
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      for (const point of hand) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (this.pinching[i]) {
        const spot = pinchSpot(hand);
        ctx.fillStyle = GOLD;
        ctx.beginPath();
        ctx.arc(spot.x, spot.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    ctx.restore();
  }

  private drawClear(ctx: CanvasRenderingContext2D, now: number) {
    const hands = this.visible();
    if (this.fistsSince <= 0 || hands.length !== 2) return;
    const share = (now - this.fistsSince) / CLEAR_HOLD_MS;
    hands.forEach((hand) => progress(ctx, hand[9], share));
    label(ctx, 'Clearing all strings', (hands[0][9].x + hands[1][9].x) / 2, Math.min(hands[0][9].y, hands[1][9].y) - 60);
  }

  // While finger counts are held, shows the note they make at the top of the screen.
  private drawPick(ctx: CanvasRenderingContext2D, now: number) {
    // Only shown once the hands have been still for a moment, so it does not flash up while playing.
    if (!this.pick || (!this.pick.done && now - this.pick.since < 200)) return;
    const { note, row, since, done } = this.pick;
    const x = this.width / 2;
    const share = done ? 1 : clamp((now - since) / PICK_HOLD_MS, 0, 1);

    ctx.save();
    ctx.fillStyle = 'rgba(14, 14, 14, 0.78)';
    ctx.fillRect(x - 70, 20, 140, 92);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.font = '600 10px Manrope, sans-serif';
    ctx.fillText(done ? 'NOTE SET' : `ROW ${row}`, x, 42);
    ctx.fillStyle = GOLD;
    ctx.font = '600 40px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(note, x, 86);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.fillRect(x - 70, 108, 140, 4);
    ctx.fillStyle = GOLD;
    ctx.fillRect(x - 70, 108, 140 * share, 4);
    ctx.restore();
  }
}

// ---------- Hand shapes ----------

// The index finger stretched out, not curled into a fist.
function isReaching(hand: Point[]) {
  return apart(hand[8], hand[0]) > apart(hand[5], hand[0]) * 1.25;
}

// Thumb and index tips together. It starts when they touch and ends when they
// clearly part, so it does not flicker on and off at the edge.
function isPinching(hand: Point[], wasPinching: boolean) {
  const gap = apart(hand[4], hand[8]) / handSize(hand);
  return isReaching(hand) && gap < (wasPinching ? 0.45 : 0.3);
}

// How many of the four fingers (not the thumb) are up.
function countFingers(hand: Point[]) {
  const f = fingersUp(hand);
  return [f.index, f.middle, f.ring, f.pinky].filter(Boolean).length;
}

function isFist(hand: Point[]) {
  return countFingers(hand) === 0 && !isReaching(hand);
}

function pinchSpot(hand: Point[]): Spot {
  return { x: (hand[4].x + hand[8].x) / 2, y: (hand[4].y + hand[8].y) / 2 };
}

// ---------- Geometry ----------

function apart(a: Spot, b: Spot) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

// True when the path from p1 to p2 crosses the string from a to b.
function crosses(p1: Spot, p2: Spot, a: Spot, b: Spot) {
  const side = (p: Spot, q: Spot, r: Spot) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, p1) * side(a, b, p2) < 0 && side(p1, p2, a) * side(p1, p2, b) < 0;
}

// ---------- Small drawing helpers ----------

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = '600 12px Manrope, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width + 16;
  ctx.fillStyle = 'rgba(14, 14, 14, 0.75)';
  ctx.fillRect(x - width / 2, y - 12, width, 24);
  ctx.fillStyle = GOLD;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function progress(ctx: CanvasRenderingContext2D, at: Spot, share: number) {
  ctx.save();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(at.x, at.y, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(share, 0, 1));
  ctx.stroke();
  ctx.restore();
}
