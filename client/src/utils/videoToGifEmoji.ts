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
      try {
        video.currentTime = Math.min(clipDur, Math.max(0, t));
      } catch {
        onSeeked();
      }
      window.setTimeout(onSeeked, 450);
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

export function isVideoUploadFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|m4v|3gp|mkv|avi)$/i.test(file.name || '');
}

export async function convertShortVideoToGifEmoji(file: File): Promise<string> {
  if (!isVideoUploadFile(file)) {
    throw new Error('Please choose a video file.');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Video must be under 25 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', 'true');
  video.setAttribute('muted', 'true');
  video.preload = 'auto';
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.top = '0';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  video.style.pointerEvents = 'none';
  document.body.appendChild(video);
  video.src = objectUrl;
  video.load();

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('canplay', onReady);
        video.removeEventListener('error', onErr);
        if (err) reject(err);
        else resolve();
      };
      const onReady = () => finish();
      const onErr = () => finish(new Error('Could not decode video. Try a shorter MP4 clip.'));
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('canplay', onReady);
      video.addEventListener('error', onErr);
      window.setTimeout(() => finish(new Error('Video load timed out.')), 15000);
    });

    try {
      await video.play();
      video.pause();
    } catch {
      // Ignore autoplay restrictions; muted + playsInline allows seeking on most WebViews
    }

    const totalDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2.5;
    const clipDur = Math.min(2.6, totalDur);

    let dataUrl = await encodeVideoFramesToGif(video, 64, 18, clipDur);
    if (dataUrl.length > 560 * 1024) {
      dataUrl = await encodeVideoFramesToGif(video, 48, 14, clipDur);
    }
    if (dataUrl.length > 560 * 1024) {
      dataUrl = await encodeVideoFramesToGif(video, 40, 10, clipDur);
    }
    return dataUrl;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
    URL.revokeObjectURL(objectUrl);
  }
}
