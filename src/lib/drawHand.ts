import { HAND_LINES } from './hands';
import type { Point } from './hands';

// Draws the hand in gold over a mirrored camera preview.
export function drawHand(canvas: HTMLCanvasElement | null, video: HTMLVideoElement | null, hand: Point[] | null) {
  const ctx = canvas?.getContext('2d');
  if (!canvas || !video || !ctx) return;
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  if (!hand) return;

  const at = (p: Point) => [(1 - p.x) * canvas.width, p.y * canvas.height] as const;
  ctx.strokeStyle = '#D9BF7A';
  ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  for (const [a, b] of HAND_LINES) {
    ctx.beginPath();
    ctx.moveTo(...at(hand[a]));
    ctx.lineTo(...at(hand[b]));
    ctx.stroke();
  }
  for (const point of hand) {
    ctx.beginPath();
    ctx.arc(...at(point), 4, 0, Math.PI * 2);
    ctx.fill();
  }
}