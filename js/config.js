// 拾回 ReFind 全域設定
// FIREBASE_CONFIG 填好就使用 Firebase；留空（或 USE_MOCK 設為 true）就使用模擬服務。
export const CONFIG = {
  USE_MOCK: false,

  // Firebase 主控台 → 專案設定 → 你的應用程式 → firebaseConfig（這些值本來就公開在前端，不是密碼）
  FIREBASE_CONFIG: {
    apiKey: 'AIzaSyAfmxgLgMNqGy4ZdnTOjfDAcmkrHq_kULI',
    authDomain: 'refind-8abfb.firebaseapp.com',
    projectId: 'refind-8abfb',
    storageBucket: 'refind-8abfb.firebasestorage.app',
    messagingSenderId: '791831057013',
    appId: '1:791831057013:web:900c978d8308ef87109e3c',
  },
  // Firebase AI Logic（Gemini Developer API，免費、不需綁卡）的模型名稱
  GEMINI_MODEL: 'gemini-3.5-flash-lite',
  // 選填：App Check 的 reCAPTCHA Enterprise 網站金鑰；留空則不啟用 App Check
  APP_CHECK_SITE_KEY: '6LfjzEQuAAAAALdB_V6iypsHmHyj3hBXSZRzY-cp',

  // 限制登入網域，例如 'xxx.edu.tw'；空字串表示任何 Google 帳號皆可登入（規格書 §12 預設值）
  ALLOWED_DOMAIN: '',

  // 模擬 AI：設為 true 可模擬 AI 呼叫失敗（驗收 T4）；瀏覽器離線時也會自動失敗
  MOCK_AI_FAIL: false,
  MOCK_AI_DELAY_MS: 1200,
  AI_TIMEOUT_MS: 10000,

  // 業務規則（規格書 §3、§8、§12）
  MATCH_THRESHOLD: 60,
  MATCH_TOP_N: 5,
  MATCH_LOOKBACK_DAYS: 30,
  KEEP_DAYS_NORMAL: 30,
  KEEP_DAYS_DOCUMENT: 90,
  EXPIRING_SOON_DAYS: 7,
  QR_VALID_DAYS: 7,
  MAX_REJECTS: 3,

  // 影像（規格書 §9）
  PHOTO_MAX_EDGE: 800,
  PHOTO_MAX_BYTES: 300 * 1024,
  THUMB_MAX_EDGE: 240,
  THUMB_MAX_BYTES: 60 * 1024,
};

export const CATEGORIES = ['水壺', '雨傘', '3C 配件', '證件', '錢包', '鑰匙', '衣物', '包包', '文具書籍', '其他'];
export const COLORS = ['黑', '白', '灰', '紅', '橘', '黃', '綠', '藍', '紫', '其他'];
export const DOCUMENT_CATEGORY = '證件';

export const ITEM_STATUS = {
  pending: '待收件',
  stored: '在庫',
  claiming: '認領中',
  returned: '已發還',
  expired: '已逾期',
};

export const CLAIM_STATUS = {
  pending: '待審核',
  approved: '已核准',
  rejected: '已退回',
  redeemed: '已領取',
};

export const DEFAULT_CLAIM_QUESTION = '這件物品上有什麼只有失主才知道的特徵？（例如貼紙、刻字、內容物）';
