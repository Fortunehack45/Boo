import { GIFEncoder, quantize, applyPalette } from 'gifenc';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function encodeVideoFramesToGif(
  video: HTMLVideoElement,
  size: number,
  frameCount: number,
  clipDur: number
): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');

  const vw = video.videoWidth || 256;
  const vh = video.videoHeight || 256;
  const side = Math.min(vw, vh);
  const sx = Math.floor((vw - side) / 2);
  const sy = Math.floor((vh - side) / 2);

  const gif = GIFEncoder();
  const delayMs = Math.max(60, Math.round((clipDur * 1000) / frameCount));

  for (let i = 0; i < frameCount; i++) {
    const t = frameCount === 1 ? 0 : (i / (frameCount - 1)) * clipDur;
    await new Promise<void>((resolve) => {
      let done = false;
      const onSeeked = () => {
        if (done) return;
        done = true;
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = Math.min(clipDur, Math.max(0, t));
      window.setTimeout(onSeeked, 220);
    });

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    const palette = quantize(data, 128);
    const index = applyPalette(data, palette);
    gif.writeFrame(index, size, size, { palette, delay: delayMs });
  }

  gif.finish();
  const bytes = gif.bytes();
  return `data:image/gif;base64,${uint8ToBase64(bytes)}`;
}

export async function convertShortVideoToGifEmoji(file: File): Promise<string> {
  if (!file.type.startsWith('video/')) {
    throw new Error('Please choose a video file.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Video must be under 15 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('Could not decode video.'));
      window.setTimeout(() => reject(new Error('Video load timed out.')), 5000);
    });

    const totalDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2.5;
    const clipDur = Math.min(2.6, totalDur);

    let dataUrl = await encodeVideoFramesToGif(video, 64, 20, clipDur);
    if (dataUrl.length > 560 * 1024) {
      dataUrl = await encodeVideoFramesToGif(video, 48, 14, clipDur);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
