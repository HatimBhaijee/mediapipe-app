import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

export type Axis = 'pan' | 'tilt' | 'zoom';

// Opens a camera. An empty deviceId means "any camera".
// withMotors asks the browser for permission to move the camera.
// fast asks for 60 frames a second, when the camera can do it.
export function openCamera(deviceId = '', withMotors = false, fast = false) {
  const video: any = { width: { ideal: 1280 }, height: { ideal: 720 } };
  if (fast) video.frameRate = { ideal: 60 };
  if (deviceId) video.deviceId = { exact: deviceId };
  if (withMotors) {
    video.pan = true;
    video.tilt = true;
    video.zoom = true;
  }
  return navigator.mediaDevices.getUserMedia({ video, audio: false });
}

export function stopCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

// Opens a camera, shows it in the video element and returns its track.
// Pass null as deviceId to wait before opening anything.
export function useCamera(
  videoRef: RefObject<HTMLVideoElement | null>,
  deviceId: string | null,
  withMotors = false,
  fast = false,
) {
  const [track, setTrack] = useState<MediaStreamTrack | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (deviceId === null) return;
    let stream: MediaStream | null = null;
    let cancelled = false;

    openCamera(deviceId, withMotors, fast)
      .then((opened) => {
        if (cancelled) return stopCamera(opened);
        stream = opened;
        if (videoRef.current) videoRef.current.srcObject = opened;
        setTrack(opened.getVideoTracks()[0]);
      })
      .catch(() => setError('Could not open the camera. Check that it is connected and allowed.'));

    return () => {
      cancelled = true;
      stopCamera(stream);
    };
  }, [videoRef, deviceId, withMotors, fast]);

  return { track, error };
}

// Goes through every camera and returns the first one that has pan or tilt motors.
export async function findMovingCamera() {
  // Open any camera once so the browser asks for permission and lists all cameras.
  stopCamera(await openCamera());
  const devices = await navigator.mediaDevices.enumerateDevices();

  for (const device of devices) {
    if (device.kind !== 'videoinput') continue;
    try {
      const stream = await openCamera(device.deviceId, true);
      const capabilities = stream.getVideoTracks()[0].getCapabilities() as any;
      stopCamera(stream);
      if ('pan' in capabilities || 'tilt' in capabilities) return device.deviceId;
    } catch {
      // This camera could not be opened, try the next one.
    }
  }
  return null;
}

// Returns a camera that is not the moving one, for reading hand gestures.
export async function findHandCamera(movingCameraId: string) {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const other = devices.find((d) => d.kind === 'videoinput' && d.deviceId !== movingCameraId);
  return other?.deviceId ?? movingCameraId;
}

// Moves the camera one small step along an axis. direction is 1 or -1.
// Returns false when the camera is already at the end of its range.
export async function moveCamera(track: MediaStreamTrack, axis: Axis, direction: number) {
  const range = (track.getCapabilities() as any)[axis];
  if (!range) return false;
  const current = (track.getSettings() as any)[axis] ?? range.min;
  const unit = range.step || 1;
  const step = Math.max(unit, (range.max - range.min) / 40);
  const next = Math.round((current + step * direction) / unit) * unit;
  const value = Math.min(range.max, Math.max(range.min, next));
  if (value === current) return false;
  await track.applyConstraints({ advanced: [{ [axis]: value }] } as any);
  return true;
}

// Points the camera straight ahead and zooms all the way out.
export async function centerCamera(track: MediaStreamTrack) {
  const capabilities = track.getCapabilities() as any;
  const target: any = {};
  for (const axis of ['pan', 'tilt']) {
    const range = capabilities[axis];
    if (range) target[axis] = Math.min(range.max, Math.max(range.min, 0));
  }
  if (capabilities.zoom) target.zoom = capabilities.zoom.min;
  await track.applyConstraints({ advanced: [target] } as any);
}
