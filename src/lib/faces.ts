// Face detection and recognition, using face-api (loaded by the <script> tag in index.html).
const faceapi = (window as any).faceapi;
const MODELS = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model';
const MATCH_DISTANCE = 0.5; // lower is stricter

export type Member = { name: string; photo: string; samples: number[][] };
export type Face = { x: number; y: number; width: number; height: number; descriptor: number[] };

let ready: Promise<void> | null = null;

export function loadFaceModels() {
  ready ??= Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(MODELS),
    faceapi.nets.faceLandmark68Net.loadFromUri(MODELS),
    faceapi.nets.faceRecognitionNet.loadFromUri(MODELS),
  ]).then(() => {});
  return ready;
}

// Finds every face in the video. Positions are 0 to 1 of the video size.
export async function detectFaces(video: HTMLVideoElement): Promise<Face[]> {
  const results = await faceapi
    .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 }))
    .withFaceLandmarks()
    .withFaceDescriptors();

  return results.map((r: any) => ({
    x: r.detection.box.x / video.videoWidth,
    y: r.detection.box.y / video.videoHeight,
    width: r.detection.box.width / video.videoWidth,
    height: r.detection.box.height / video.videoHeight,
    descriptor: Array.from(r.descriptor as Float32Array),
  }));
}

// Works out who each face is (null for nobody we know). The closest matches are
// given out first and each member can only be one face, so two people are never
// both called the same name.
export function recogniseAll(faces: Face[], members: Member[]): (Member | null)[] {
  const matches: { face: number; member: Member; distance: number }[] = [];
  faces.forEach((face, i) => {
    for (const member of members) {
      const distance = Math.min(...member.samples.map((s) => faceapi.euclideanDistance(face.descriptor, s)));
      if (distance < MATCH_DISTANCE) matches.push({ face: i, member, distance });
    }
  });
  matches.sort((a, b) => a.distance - b.distance);

  const result: (Member | null)[] = faces.map(() => null);
  const used = new Set<Member>();
  for (const match of matches) {
    if (result[match.face] || used.has(match.member)) continue;
    result[match.face] = match.member;
    used.add(match.member);
  }
  return result;
}

// Takes five looks at the face in the video, a moment apart, while the person turns their
// head a little, so the member is recognised more reliably from different angles.
export async function registerFace(video: HTMLVideoElement, name: string): Promise<Member> {
  const samples: number[][] = [];
  let photo = '';

  for (let i = 0; i < 5; i++) {
    const faces = await detectFaces(video);
    if (faces.length !== 1) throw new Error(faces.length ? 'Only one person should be in view.' : 'No face found. Look at the camera.');
    samples.push(faces[0].descriptor);
    if (!photo) photo = facePhoto(video, faces[0]);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { name, photo, samples };
}

// A small square picture of the face, for the members list.
function facePhoto(video: HTMLVideoElement, face: Face) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const size = Math.max(face.width * video.videoWidth, face.height * video.videoHeight) * 1.4;
  const cx = (face.x + face.width / 2) * video.videoWidth;
  const cy = (face.y + face.height / 2) * video.videoHeight;
  canvas.getContext('2d')!.drawImage(video, cx - size / 2, cy - size / 2, size, size, 0, 0, 96, 96);
  return canvas.toDataURL('image/jpeg', 0.8);
}

// Members are saved in this browser, so they are still there next time.
export function loadMembers(): Member[] {
  try {
    return JSON.parse(localStorage.getItem('members') ?? '[]');
  } catch {
    return [];
  }
}

export function saveMembers(members: Member[]) {
  try {
    localStorage.setItem('members', JSON.stringify(members));
  } catch {
    // Storage is full or blocked. The members still work until the page is closed.
  }
}
