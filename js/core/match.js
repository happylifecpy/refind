// 配對計分（規格書 §8）：純函式，不依賴資料來源，串接 Firebase 後照樣使用。
import { CONFIG } from '../config.js';

const DAY = 86400000;

function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function placeTokens(text) {
  return (text || '')
    .split(/[\s、，,。．.\/／]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

// 回傳 { score, reasons }；類別不同回傳 null（不列入候選）
export function scoreMatch(report, item) {
  if (!report || !item || report.category !== item.category) return null;
  let score = 40;
  const reasons = ['類別相符'];

  if (report.color && item.color) {
    if (report.color === item.color) {
      score += 25;
      reasons.push('顏色相符');
    } else if (report.color === '其他' || item.color === '其他') {
      score += 10;
      reasons.push('顏色可能相符');
    }
  }

  const rk = (report.keywords || []).map((k) => k.toLowerCase());
  if (rk.length) {
    const ik = new Set((item.keywords || []).map((k) => k.toLowerCase()));
    const overlap = rk.filter((k) => ik.has(k)).length;
    if (overlap > 0) {
      score += Math.round((15 * overlap) / rk.length);
      reasons.push('關鍵字相符');
    }
  }

  if (report.lostDate && item.foundAt) {
    const diff = (startOfDay(item.foundAt) - startOfDay(report.lostDate)) / DAY;
    if (diff >= 0 && diff <= 3) {
      score += 10;
      reasons.push('時間吻合');
    } else if (diff >= 0 && diff <= 7) {
      score += 5;
      reasons.push('時間接近');
    }
  }

  const tokens = placeTokens(report.lostPlace);
  if (tokens.some((t) => (item.foundPlace || '').includes(t))) {
    score += 10;
    reasons.push('地點相近');
  }

  return { score: Math.min(100, score), reasons };
}

// 從候選物品中取出 ≥ 門檻的前 N 名
export function rankMatches(report, items) {
  return items
    .map((item) => ({ item, ...(scoreMatch(report, item) || { score: -1 }) }))
    .filter((m) => m.score >= CONFIG.MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score || b.item.foundAt - a.item.foundAt)
    .slice(0, CONFIG.MATCH_TOP_N);
}
