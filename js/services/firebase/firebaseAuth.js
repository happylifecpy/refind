// Firebase Authentication（Google 登入）。介面與 mockAuth 相同。
import { CONFIG } from '../../config.js';
import { getFirebase } from './firebaseApp.js';

let fb = null;
let current = null;
const listeners = new Set();

function toUser(u) {
  return u ? { uid: u.uid, email: (u.email || '').toLowerCase(), displayName: u.displayName || u.email || '' } : null;
}

// 等 Firebase 還原登入狀態後才回傳（頁面一載入時就知道是否已登入）
export async function initFirebaseAuth() {
  fb = await getFirebase();
  await new Promise((resolve) => {
    let first = true;
    fb.sdk.onAuthStateChanged(fb.auth, (u) => {
      current = toUser(u);
      listeners.forEach((cb) => cb(current));
      if (first) {
        first = false;
        resolve();
      }
    });
  });
}

export const firebaseAuth = {
  currentUser() {
    return current;
  },
  onAuthStateChanged(cb) {
    listeners.add(cb);
    cb(current);
    return () => listeners.delete(cb);
  },
  async signInWithGoogle() {
    const provider = new fb.sdk.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account', ...(CONFIG.ALLOWED_DOMAIN ? { hd: CONFIG.ALLOWED_DOMAIN } : {}) });
    let cred;
    try {
      cred = await fb.sdk.signInWithPopup(fb.auth, provider);
    } catch (e) {
      if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) throw new Error('cancelled');
      if (e.code === 'auth/popup-blocked') throw new Error('瀏覽器擋住了登入視窗，請允許彈出視窗後再試一次');
      if (e.code === 'auth/unauthorized-domain') throw new Error('此網域尚未加入 Firebase 授權網域');
      throw new Error('登入失敗：' + (e.code || e.message));
    }
    const user = toUser(cred.user);
    if (CONFIG.ALLOWED_DOMAIN && !user.email.endsWith('@' + CONFIG.ALLOWED_DOMAIN)) {
      await fb.sdk.signOut(fb.auth);
      throw new Error(`只允許 @${CONFIG.ALLOWED_DOMAIN} 帳號登入`);
    }
    current = user;
    return user;
  },
  async signOut() {
    await fb.sdk.signOut(fb.auth);
    current = null;
  },
};
