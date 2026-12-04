// 模擬 Gemini（Firebase AI Logic）。輸出格式與規格書 §8 的 JSON 完全相同。
// 照片辨識：以照片主色推測顏色、以檔名推測類別（模擬用，正式版由 Gemini 判斷）。
// 文字解析：以詞庫比對類別、顏色與關鍵字。
import { CONFIG, CATEGORIES, COLORS, DOCUMENT_CATEGORY } from '../../config.js';
import { loadImage } from '../../core/image.js';

const CATEGORY_WORDS = [
  ['證件', ['學生證', '證件', '身分證', '悠遊卡', '駕照', '識別證', '健保卡']],
  ['錢包', ['錢包', '皮夾', '零錢包', 'wallet']],
  ['鑰匙', ['鑰匙', 'key']],
  ['水壺', ['水壺', '保溫瓶', '水瓶', '保溫杯', '隨行杯', 'bottle']],
  ['雨傘', ['雨傘', '摺疊傘', '長柄傘', '傘', 'umbrella']],
  ['3C 配件', ['耳機', '充電', '行動電源', '滑鼠', '手機', '平板', '筆電', '隨身碟', '傳輸線', 'airpods', 'earbuds', 'phone']],
  ['衣物', ['外套', '帽t', '帽T', '襯衫', '褲', '圍巾', '帽子', '衣', 'jacket', 'hoodie']],
  ['包包', ['背包', '包包', '提袋', '手提包', '袋', 'bag']],
  ['文具書籍', ['計算機', '鉛筆盒', '筆袋', '課本', '筆記本', '書', '筆', 'calculator', 'book']],
];

const COLOR_WORDS = [
  ['黑', ['黑', 'black']],
  ['白', ['白', 'white']],
  ['灰', ['灰', '銀', 'gray', 'grey', 'silver']],
  ['紅', ['紅', '粉', 'red', 'pink']],
  ['橘', ['橘', '橙', 'orange']],
  ['黃', ['黃', '金', 'yellow']],
  ['綠', ['綠', 'green']],
  ['藍', ['藍', 'blue', 'navy']],
  ['紫', ['紫', 'purple']],
];

const KEYWORD_VOCAB = [
  '保溫瓶', '保溫杯', '水壺', '不鏽鋼', '貼紙', '吊飾', '刻字', '摺疊傘', '長柄傘', '耳機', '充電盒', '無線', '行動電源',
  '傳輸線', '鑰匙圈', '鑰匙', '外套', '運動', '帽T', '連帽', '計算機', '工程', '學生證', '皮夾', '錢包', '背包', '筆記本',
  '課本', '鉛筆盒', '手機殼', '眼鏡', '名牌', '卡套', '吸管', '提把',
];

const COLOR_RGB = { 黑: [30, 32, 34], 白: [235, 235, 235], 灰: [130, 134, 136], 紅: [190, 40, 40], 橘: [220, 120, 40], 黃: [220, 190, 50], 綠: [50, 140, 80], 藍: [40, 90, 170], 紫: [120, 70, 160] };

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function failIfNeeded() {
  if (CONFIG.MOCK_AI_FAIL || !navigator.onLine) throw new Error('AI 服務暫時無法使用');
}

function findCategory(text) {
  const t = text.toLowerCase();
  for (const [cat, words] of CATEGORY_WORDS) if (words.some((w) => t.includes(w.toLowerCase()))) return cat;
  return '其他';
}

function findColor(text) {
  const t = text.toLowerCase();
  for (const [c, words] of COLOR_WORDS) if (words.some((w) => t.includes(w))) return c;
  return '其他';
}

export function extractKeywords(text) {
  const t = (text || '').toLowerCase();
  return KEYWORD_VOCAB.filter((k) => t.includes(k.toLowerCase())).slice(0, 6);
}

async function dominantColor(dataUrl) {
  const img = await loadImage(dataUrl);
  const N = 32;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data;
  const at = (x, y) => {
    const i = (y * N + x) * 4;
    return [px[i], px[i + 1], px[i + 2]];
  };
  const avg = (list) => list.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map((v) => v / list.length);
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  // 背景色：取畫面邊緣像素平均；前景：中央區域中與背景差異大的像素
  const edge = [];
  for (let i = 0; i < N; i++) edge.push(at(i, 0), at(i, N - 1), at(0, i), at(N - 1, i));
  const bg = avg(edge);
  const center = [];
  for (let y = 4; y < N - 4; y++) for (let x = 4; x < N - 4; x++) center.push(at(x, y));
  const fgPixels = center.filter((p) => dist(p, bg) > 60);
  const fg = avg(fgPixels.length >= 8 ? fgPixels : center);
  let best = '其他';
  let bestD = Infinity;
  for (const [name, rgb] of Object.entries(COLOR_RGB)) {
    const d = dist(fg, rgb);
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
}

export const mockAi = {
  // 照片 → 標籤
  async analyzePhoto(photoDataUrl, fileName = '') {
    await sleep(CONFIG.MOCK_AI_DELAY_MS);
    failIfNeeded();
    const category = findCategory(fileName);
    const color = await dominantColor(photoDataUrl);
    return {
      category: CATEGORIES.includes(category) ? category : '其他',
      color: COLORS.includes(color) ? color : '其他',
      brand: '',
      publicDesc: `${color === '其他' ? '' : color + '色'}${category === '其他' ? '物品' : category}`,
      keywords: extractKeywords(fileName),
      hiddenFeatures: [],
      isDocument: category === DOCUMENT_CATEGORY,
    };
  },

  // 協尋文字 → 標籤（不含 hiddenFeatures）
  async parseText(text) {
    await sleep(CONFIG.MOCK_AI_DELAY_MS / 2);
    failIfNeeded();
    const category = findCategory(text);
    return {
      category,
      color: findColor(text),
      brand: '',
      publicDesc: text.slice(0, 40),
      keywords: extractKeywords(text),
      isDocument: category === DOCUMENT_CATEGORY,
    };
  },
};
