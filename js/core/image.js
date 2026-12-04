// 影像處理（在瀏覽器完成，串接 Firebase 後照樣使用）：壓縮原圖、產生模糊縮圖
import { CONFIG } from '../config.js';

export function dataUrlBytes(dataUrl) {
  const b64 = dataUrl.split(',')[1] || '';
  return Math.floor((b64.length * 3) / 4);
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法讀取圖片'));
    img.src = src;
  });
}

export async function loadImageFromFile(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('請選擇圖片檔');
  const url = URL.createObjectURL(file);
  try {
    return await loadImage(url);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function drawScaled(img, maxEdge) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function encodeUnder(canvas, maxBytes) {
  let q = 0.86;
  let out = canvas.toDataURL('image/jpeg', q);
  while (dataUrlBytes(out) > maxBytes && q > 0.4) {
    q -= 0.08;
    out = canvas.toDataURL('image/jpeg', q);
  }
  let c = canvas;
  while (dataUrlBytes(out) > maxBytes && c.width > 64) {
    const smaller = document.createElement('canvas');
    smaller.width = Math.round(c.width * 0.8);
    smaller.height = Math.round(c.height * 0.8);
    smaller.getContext('2d').drawImage(c, 0, 0, smaller.width, smaller.height);
    c = smaller;
    out = c.toDataURL('image/jpeg', 0.6);
  }
  return out;
}

// 原圖：長邊 ≤ 800px、≤ 300 KB
export function compressPhoto(img) {
  return encodeUnder(drawScaled(img, CONFIG.PHOTO_MAX_EDGE), CONFIG.PHOTO_MAX_BYTES);
}

// 模糊縮圖：長邊 ≤ 240px、≤ 60 KB。先縮到極小再放大，任何瀏覽器都能產生確實的模糊（不是 CSS 假模糊）
export function blurredThumb(img) {
  const base = drawScaled(img, CONFIG.THUMB_MAX_EDGE);
  const tiny = document.createElement('canvas');
  tiny.width = Math.max(4, Math.round(base.width / 14));
  tiny.height = Math.max(4, Math.round(base.height / 14));
  const tctx = tiny.getContext('2d');
  tctx.imageSmoothingEnabled = true;
  tctx.drawImage(base, 0, 0, tiny.width, tiny.height);
  const out = document.createElement('canvas');
  out.width = base.width;
  out.height = base.height;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(tiny, 0, 0, out.width, out.height);
  return encodeUnder(out, CONFIG.THUMB_MAX_BYTES);
}
