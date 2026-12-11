// 服務入口：頁面只從這裡取得 auth、db、ai，不直接引用實作。
// config.js 填好 FIREBASE_CONFIG 就使用 Firebase；沒填（或強制模擬模式）就使用模擬服務。
// 兩種實作的函式名稱與參數完全相同，頁面程式不用改。
import { CONFIG } from '../config.js';
import { mockAuth } from './mock/mockAuth.js';
import { mockDb } from './mock/mockDb.js';
import { mockAi, extractKeywords } from './mock/mockAi.js';
import { ensureSeeded } from './mock/seed.js';

// 開發／自動測試用：localStorage 設 refind-force-mock = 1 可強制使用模擬服務
export const USING_MOCK =
  CONFIG.USE_MOCK || !CONFIG.FIREBASE_CONFIG.apiKey || localStorage.getItem('refind-force-mock') === '1';

export let auth = mockAuth;
export let db = mockDb;
let aiImpl = mockAi;

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('AI 回應逾時')), ms))]);
}

// AI 呼叫一律包上逾時（規格書 §8：逾時 10 秒改手動填寫）
export const ai = {
  analyzePhoto: (photo, fileName) => withTimeout(aiImpl.analyzePhoto(photo, fileName), CONFIG.AI_TIMEOUT_MS),
  parseText: (text) => withTimeout(aiImpl.parseText(text), CONFIG.AI_TIMEOUT_MS),
  // 使用者修改描述後補抽關鍵字（本地詞庫，不呼叫 AI）
  extractKeywords,
};

let ready = null;
export function initServices() {
  if (!ready) {
    ready = (async () => {
      if (USING_MOCK) {
        await ensureSeeded();
      } else {
        const [{ initFirebaseAuth, firebaseAuth }, { initFirebaseDb, firebaseDb }, { firebaseAi }] = await Promise.all([
          import('./firebase/firebaseAuth.js'),
          import('./firebase/firebaseDb.js'),
          import('./firebase/firebaseAi.js'),
        ]);
        await initFirebaseAuth();
        auth = firebaseAuth;
        db = firebaseDb;
        aiImpl = firebaseAi;
        const u = auth.currentUser();
        if (u) await db.ensureUser(u);
        await initFirebaseDb();
        return;
      }
      const u = auth.currentUser();
      if (u) await db.ensureUser(u);
    })();
  }
  return ready;
}
