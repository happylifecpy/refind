// 服務入口：頁面只從這裡取得 auth、db、ai，不直接引用實作。
// 串接 Firebase 時：新增 firebaseAuth.js / firebaseDb.js / firebaseAi.js，函式名稱與參數保持相同，
// 再把 CONFIG.USE_MOCK 改為 false 即可，頁面程式不用改。
import { CONFIG } from '../config.js';
import { mockAuth } from './mock/mockAuth.js';
import { mockDb } from './mock/mockDb.js';
import { mockAi, extractKeywords } from './mock/mockAi.js';
import { ensureSeeded } from './mock/seed.js';

if (!CONFIG.USE_MOCK) {
  console.warn('[ReFind] 尚未實作 Firebase 服務，暫時使用模擬服務');
}

export const auth = mockAuth;
export const db = mockDb;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('AI 回應逾時')), ms)),
  ]);
}

// AI 呼叫一律包上逾時（規格書 §8：逾時 10 秒改手動填寫）
export const ai = {
  analyzePhoto: (photo, fileName) => withTimeout(mockAi.analyzePhoto(photo, fileName), CONFIG.AI_TIMEOUT_MS),
  parseText: (text) => withTimeout(mockAi.parseText(text), CONFIG.AI_TIMEOUT_MS),
  // 使用者修改描述後補抽關鍵字（本地詞庫，不呼叫 AI）
  extractKeywords,
};

export async function initServices() {
  await ensureSeeded();
  const u = auth.currentUser();
  if (u) db.ensureUser(u);
}
