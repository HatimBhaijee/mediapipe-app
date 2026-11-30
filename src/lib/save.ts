// Builds a name like "recording-2026-11-05_14-32-08.webm".
export function fileName(prefix: string, extension: string) {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return `${prefix}-${date}_${time}.${extension}`;
}

// Saves a recording, snapshot or drawing.
// On your computer (npm run begin) it goes into the project's recordings folder.
// On the live site it downloads to the visitor's own computer instead.
export async function saveToRecordings(name: string, file: Blob) {
  if (!import.meta.env.DEV) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    return;
  }

  const response = await fetch(`/api/save?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    body: file,
  });
  if (!response.ok) throw new Error('Could not save the file');
}
