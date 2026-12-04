// 模擬 Firebase Authentication（Google 登入）。
// 介面與之後的 firebaseAuth.js 相同：currentUser / onAuthStateChanged / signInWithGoogle / signOut
import { CONFIG } from '../../config.js';
import { DEMO_ACCOUNTS, resetDemoData } from './seed.js';

// 登入狀態存在 sessionStorage：每個分頁可以登入不同帳號，方便同時示範「拾獲者」與「遺失者」；
// 資料庫則存在 localStorage，所有分頁共用。
const SESSION_KEY = 'refind-mock-session';
const listeners = new Set();

function readSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

function emit() {
  const u = readSession();
  listeners.forEach((cb) => cb(u));
}

function uidFromEmail(email) {
  return 'u_' + email.toLowerCase().replace(/[^a-z0-9]/g, '_');
}

function chooseAccount() {
  return new Promise((resolve, reject) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'mock-login';
    dlg.setAttribute('aria-label', '選擇登入帳號');
    dlg.innerHTML = `
      <div class="mock-login__head">
        <span class="badge badge--warn">模擬登入 · 開發用</span>
        <h2>選擇要登入的帳號</h2>
        <p class="muted">正式版會改為 Google 登入視窗</p>
      </div>
      <ul class="mock-login__list">
        ${DEMO_ACCOUNTS.map(
          (a) => `<li><button type="button" class="account" data-email="${a.email}">
            <span class="avatar" aria-hidden="true">${a.displayName.slice(0, 1)}</span>
            <span class="account__text"><b>${a.displayName}</b><small>${a.email} · ${a.roleLabel}</small></span>
          </button></li>`
        ).join('')}
      </ul>
      <form class="mock-login__other" method="dialog">
        <label for="mock-other-email">使用其他 Google 帳號</label>
        <div class="row">
          <input id="mock-other-email" type="email" placeholder="name@example.com" autocomplete="off">
          <button type="submit" class="btn btn--ghost" value="other">登入</button>
        </div>
        <p class="field-error" hidden></p>
      </form>
      <div class="mock-login__foot">
        <button type="button" class="link-btn" data-act="reset">重設示範資料</button>
        <button type="button" class="btn btn--ghost" data-act="cancel">取消</button>
      </div>`;
    document.body.appendChild(dlg);
    const errEl = dlg.querySelector('.field-error');

    const finish = (email) => {
      email = (email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errEl.textContent = '請輸入有效的 Email';
        errEl.hidden = false;
        return;
      }
      if (CONFIG.ALLOWED_DOMAIN && !email.endsWith('@' + CONFIG.ALLOWED_DOMAIN)) {
        errEl.textContent = `只允許 @${CONFIG.ALLOWED_DOMAIN} 帳號登入`;
        errEl.hidden = false;
        return;
      }
      const demo = DEMO_ACCOUNTS.find((a) => a.email === email);
      const user = {
        uid: demo ? demo.uid : uidFromEmail(email),
        email,
        displayName: demo ? demo.displayName : email.split('@')[0],
      };
      dlg.close();
      dlg.remove();
      resolve(user);
    };

    dlg.addEventListener('click', (e) => {
      const acc = e.target.closest('.account');
      if (acc) return finish(acc.dataset.email);
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') {
        dlg.close();
        dlg.remove();
        reject(new Error('cancelled'));
      }
      if (act === 'reset' && confirm('確定要清除所有模擬資料並恢復預設示範資料？')) {
        resetDemoData().then(() => location.reload());
      }
    });
    dlg.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      finish(dlg.querySelector('#mock-other-email').value);
    });
    dlg.addEventListener('cancel', () => {
      dlg.remove();
      reject(new Error('cancelled'));
    });
    dlg.showModal();
  });
}

export const mockAuth = {
  currentUser() {
    return readSession();
  },
  onAuthStateChanged(cb) {
    listeners.add(cb);
    cb(readSession());
    return () => listeners.delete(cb);
  },
  async signInWithGoogle() {
    const user = await chooseAccount();
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
    emit();
    return user;
  },
  async signOut() {
    sessionStorage.removeItem(SESSION_KEY);
    emit();
  },
};
