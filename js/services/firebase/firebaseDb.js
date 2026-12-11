// Cloud Firestore 資料存取層。函式名稱與參數和 mockDb 相同：
// 讀取 → 從即時監聽（onSnapshot）維護的本機快取同步回傳；寫入 → 回傳 Promise。
// 權限的最終把關在 firestore.rules；這裡的檢查只是讓畫面先給出清楚的提示。
import { getFirebase } from './firebaseApp.js';
import { firebaseAuth } from './firebaseAuth.js';
import { PermissionError } from '../errors.js';
import { CONFIG, DOCUMENT_CATEGORY, DEFAULT_CLAIM_QUESTION } from '../../config.js';
import { LOCATIONS as DEFAULT_LOCATIONS } from '../mock/seed.js';

const DAY = 86400000;
const COLS = ['users', 'locations', 'items', 'itemSecrets', 'reports', 'matches', 'claims', 'notifications'];
const cache = Object.fromEntries(COLS.map((c) => [c, {}]));
const bus = new EventTarget();
const unsubs = [];
const secretUnsubs = new Map();
let fb = null;

const clone = (o) => (o ? structuredClone(o) : null);
const values = (col) => Object.values(cache[col]).map(clone);

function emit(cols) {
  bus.dispatchEvent(new CustomEvent('change', { detail: { collections: cols } }));
}

function uid() {
  return firebaseAuth.currentUser()?.uid || null;
}
function requireAuth() {
  const u = uid();
  if (!u) throw new PermissionError('請先登入');
  return u;
}
function profile() {
  const u = uid();
  return u ? clone(cache.users[u]) : null;
}
function isAdmin() {
  return profile()?.role === 'admin';
}
function isStaffOf(locationId) {
  const p = profile();
  return !!p && (p.role === 'admin' || (p.role === 'staff' && p.locationId === locationId));
}
function requireStaffOf(locationId) {
  if (!isStaffOf(locationId)) throw new PermissionError();
}
function randomToken() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}
function newId(col) {
  return fb.sdk.doc(fb.sdk.collection(fb.fs, col)).id;
}
function ref(col, id) {
  return fb.sdk.doc(fb.fs, col, id);
}
// Firestore 的權限錯誤統一轉成中文訊息
async function guard(promise) {
  try {
    return await promise;
  } catch (e) {
    if (e?.code === 'permission-denied') throw new PermissionError();
    if (e?.code === 'unavailable') throw new Error('目前無法連線到資料庫，請檢查網路後再試');
    throw e;
  }
}

// ---------- 即時監聽 ----------
function listen(target, col, { single = false } = {}) {
  return new Promise((resolve) => {
    let first = true;
    const done = () => {
      if (first) {
        first = false;
        resolve();
      }
    };
    const unsub = fb.sdk.onSnapshot(
      target,
      (snap) => {
        if (single) {
          if (snap.exists()) cache[col][snap.id] = { ...snap.data(), id: snap.id };
          else delete cache[col][snap.id];
        } else {
          snap.docChanges().forEach((ch) => {
            if (ch.type === 'removed') delete cache[col][ch.doc.id];
            else cache[col][ch.doc.id] = { ...ch.doc.data(), id: ch.doc.id };
          });
        }
        emit([col]);
        done();
      },
      (err) => {
        console.warn(`[firestore] 無法監聽 ${col}：`, err.code || err.message);
        done();
      }
    );
    unsubs.push(unsub);
  });
}

// 保管點人員：監聽自己保管點每件物品的 itemSecrets（依規則只能逐筆讀取）
function syncSecretListeners() {
  const p = profile();
  if (!p || p.role !== 'staff') return;
  const want = new Set(Object.values(cache.items).filter((i) => i.locationId === p.locationId).map((i) => i.id));
  for (const [id, un] of secretUnsubs) {
    if (!want.has(id)) {
      un();
      secretUnsubs.delete(id);
      delete cache.itemSecrets[id];
    }
  }
  want.forEach((id) => {
    if (secretUnsubs.has(id)) return;
    const un = fb.sdk.onSnapshot(
      ref('itemSecrets', id),
      (snap) => {
        if (snap.exists()) cache.itemSecrets[id] = { ...snap.data(), id };
        emit(['itemSecrets']);
      },
      () => {}
    );
    secretUnsubs.set(id, un);
  });
}

export async function initFirebaseDb() {
  fb = await getFirebase();
  const { sdk, fs } = fb;
  const me = uid();
  const waits = [listen(sdk.collection(fs, 'locations'), 'locations'), listen(sdk.collection(fs, 'items'), 'items')];
  if (me) {
    const q = (col, field, val) => sdk.query(sdk.collection(fs, col), sdk.where(field, '==', val));
    waits.push(
      listen(ref('users', me), 'users', { single: true }),
      listen(q('reports', 'ownerUid', me), 'reports'),
      listen(q('matches', 'ownerUid', me), 'matches'),
      listen(q('claims', 'claimantUid', me), 'claims'),
      listen(q('notifications', 'uid', me), 'notifications')
    );
  }
  await Promise.all(waits);
  const p = profile();
  if (p?.role === 'admin') {
    await Promise.all([
      listen(sdk.collection(fs, 'users'), 'users'),
      listen(sdk.collection(fs, 'claims'), 'claims'),
      listen(sdk.collection(fs, 'itemSecrets'), 'itemSecrets'),
    ]);
  } else if (p?.role === 'staff' && p.locationId) {
    await listen(sdk.query(sdk.collection(fs, 'claims'), sdk.where('locationId', '==', p.locationId)), 'claims');
    syncSecretListeners();
    bus.addEventListener('change', (e) => {
      if (e.detail.collections.includes('items')) syncSecretListeners();
    });
  }
}

export const firebaseDb = {
  onChange(collections, cb) {
    const handler = (e) => {
      if (e.detail.collections.some((c) => collections.includes(c))) cb();
    };
    bus.addEventListener('change', handler);
    return () => bus.removeEventListener('change', handler);
  },

  // ---------- users ----------
  async ensureUser(authUser) {
    if (!authUser) return null;
    fb = fb || (await getFirebase());
    const r = ref('users', authUser.uid);
    const snap = await guard(fb.sdk.getDoc(r));
    if (snap.exists()) {
      cache.users[authUser.uid] = { ...snap.data(), id: authUser.uid };
      return clone(cache.users[authUser.uid]);
    }
    const data = { email: authUser.email, displayName: authUser.displayName || authUser.email, role: 'user', locationId: null, createdAt: Date.now() };
    await guard(fb.sdk.setDoc(r, data));
    cache.users[authUser.uid] = { ...data, id: authUser.uid };
    return clone(cache.users[authUser.uid]);
  },
  getMyProfile() {
    return profile();
  },
  async updateUser(targetUid, patch) {
    const me = requireAuth();
    const touchesRole = 'role' in patch || 'locationId' in patch;
    if (touchesRole && !isAdmin()) throw new PermissionError();
    if (!touchesRole && me !== targetUid && !isAdmin()) throw new PermissionError();
    if ('role' in patch && !['user', 'staff', 'admin'].includes(patch.role)) throw new Error('角色不正確');
    await guard(fb.sdk.updateDoc(ref('users', targetUid), patch));
  },
  async findUserByEmail(email) {
    if (!isAdmin()) throw new PermissionError();
    const e = (email || '').trim().toLowerCase();
    const snap = await guard(fb.sdk.getDocs(fb.sdk.query(fb.sdk.collection(fb.fs, 'users'), fb.sdk.where('email', '==', e))));
    const d = snap.docs[0];
    return d ? { ...d.data(), id: d.id } : null;
  },
  listStaff() {
    if (!isAdmin()) throw new PermissionError();
    return values('users').filter((u) => u.role !== 'user').sort((a, b) => a.role.localeCompare(b.role));
  },

  // ---------- locations ----------
  listLocations({ includeInactive = false } = {}) {
    return values('locations')
      .filter((l) => includeInactive || l.active)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  },
  getLocation(id) {
    return clone(cache.locations[id]);
  },
  async saveLocation(loc) {
    if (!isAdmin()) throw new PermissionError();
    if (!loc.name?.trim()) throw new Error('請輸入保管點名稱');
    const id = loc.id || newId('locations');
    const data = {
      name: loc.name.trim(),
      building: (loc.building || '').trim(),
      openHours: (loc.openHours || '').trim(),
      mapX: Math.min(100, Math.max(0, Number(loc.mapX) || 50)),
      mapY: Math.min(100, Math.max(0, Number(loc.mapY) || 50)),
      active: loc.active !== false,
    };
    await guard(fb.sdk.setDoc(ref('locations', id), data));
    return { ...data, id };
  },
  // 系統初始化：保管點清單為空時，由管理員一鍵建立預設保管點
  async seedDefaultLocations() {
    if (!isAdmin()) throw new PermissionError();
    const batch = fb.sdk.writeBatch(fb.fs);
    DEFAULT_LOCATIONS.forEach(({ id, ...l }) => batch.set(ref('locations', id), { ...l, active: true }));
    await guard(batch.commit());
  },

  // ---------- items ＋ itemSecrets ----------
  listItems({ statuses } = {}) {
    return values('items')
      .filter((i) => !statuses || statuses.includes(i.status))
      .sort((a, b) => b.foundAt - a.foundAt);
  },
  getItem(id) {
    return clone(cache.items[id]);
  },
  async createItem(item, secret) {
    const me = requireAuth();
    if (!item.locationId || !cache.locations[item.locationId]) throw new Error('請選擇保管點');
    const id = newId('items');
    const now = Date.now();
    const isDocument = item.category === DOCUMENT_CATEGORY;
    const keepDays = isDocument ? CONFIG.KEEP_DAYS_DOCUMENT : CONFIG.KEEP_DAYS_NORMAL;
    const doc = {
      category: item.category,
      color: item.color,
      brand: item.brand || '',
      publicDesc: item.publicDesc || '',
      keywords: item.keywords || [],
      foundPlace: item.foundPlace || '',
      foundAt: item.foundAt || now,
      locationId: item.locationId,
      isDocument,
      thumb: isDocument ? '' : item.thumb || '',
      status: 'pending',
      expireAt: (item.foundAt || now) + keepDays * DAY,
      createdBy: me,
      createdAt: now,
    };
    const batch = fb.sdk.writeBatch(fb.fs);
    batch.set(ref('items', id), doc);
    batch.set(ref('itemSecrets', id), {
      photo: secret.photo || '',
      hiddenFeatures: secret.hiddenFeatures || [],
      claimQuestion: secret.claimQuestion || DEFAULT_CLAIM_QUESTION,
    });
    await guard(batch.commit());
    return { ...doc, id };
  },
  async setItemStatus(id, status) {
    const item = cache.items[id];
    if (!item) throw new Error('找不到物品');
    requireStaffOf(item.locationId);
    await guard(fb.sdk.updateDoc(ref('items', id), { status }));
  },
  getItemSecret(id) {
    const item = cache.items[id];
    if (!item) throw new Error('找不到物品');
    requireStaffOf(item.locationId);
    return clone(cache.itemSecrets[id]);
  },
  // itemSecrets 只有保管點人員能讀，所以申請人看到的是統一的認領問題
  getClaimQuestion() {
    requireAuth();
    return DEFAULT_CLAIM_QUESTION;
  },

  // ---------- reports ----------
  async createReport(data) {
    const me = requireAuth();
    const id = newId('reports');
    const doc = {
      ownerUid: me,
      text: data.text,
      category: data.category,
      color: data.color,
      brand: data.brand || '',
      keywords: data.keywords || [],
      lostDate: data.lostDate,
      lostPlace: data.lostPlace || '',
      status: 'open',
      createdAt: Date.now(),
    };
    await guard(fb.sdk.setDoc(ref('reports', id), doc));
    cache.reports[id] = { ...doc, id };
    return { ...doc, id };
  },
  listMyReports() {
    const me = requireAuth();
    return values('reports')
      .filter((r) => r.ownerUid === me)
      .sort((a, b) => b.createdAt - a.createdAt);
  },
  getReport(id) {
    const me = requireAuth();
    const r = cache.reports[id];
    if (!r) return null;
    if (r.ownerUid !== me && !['staff', 'admin'].includes(profile()?.role)) throw new PermissionError();
    return clone(r);
  },
  async closeReport(id) {
    const me = requireAuth();
    const r = cache.reports[id];
    if (!r || r.ownerUid !== me) throw new PermissionError();
    await guard(fb.sdk.updateDoc(ref('reports', id), { status: 'closed' }));
  },

  // ---------- matches ----------
  async saveMatch({ reportId, itemId, score, reasons }) {
    const me = requireAuth();
    const r = cache.reports[reportId];
    if (!r || r.ownerUid !== me) throw new PermissionError();
    const id = `${reportId}_${itemId}`;
    const prev = cache.matches[id];
    if (prev && prev.score === score) return false;
    const doc = { reportId, itemId, ownerUid: me, score, reasons, createdAt: prev ? prev.createdAt : Date.now() };
    cache.matches[id] = { ...doc, id };
    await guard(fb.sdk.setDoc(ref('matches', id), doc));
    return !prev;
  },
  listMatchesForReport(reportId) {
    const me = requireAuth();
    return values('matches')
      .filter((m) => m.reportId === reportId && m.ownerUid === me)
      .sort((a, b) => b.score - a.score);
  },
  listMyMatches() {
    const me = requireAuth();
    return values('matches').filter((m) => m.ownerUid === me);
  },

  // ---------- claims ----------
  async submitClaim({ itemId, reportId, answer }) {
    const me = requireAuth();
    const item = cache.items[itemId];
    if (!item) throw new Error('找不到物品');
    if (!['stored', 'pending'].includes(item.status)) throw new Error('這件物品目前無法認領');
    if (!answer?.trim()) throw new Error('請回答特徵問題');
    const id = `${itemId}_${me}`;
    const prev = cache.claims[id];
    if (prev && prev.rejectCount >= CONFIG.MAX_REJECTS) throw new Error('已被退回 3 次，請直接洽保管點');
    if (prev && ['pending', 'approved', 'redeemed'].includes(prev.status)) return clone(prev);
    const now = Date.now();
    if (prev) {
      // 被退回後重新回答：只能改回答與狀態
      await guard(fb.sdk.updateDoc(ref('claims', id), { answer: answer.trim(), status: 'pending', updatedAt: now }));
      return { ...prev, answer: answer.trim(), status: 'pending', updatedAt: now };
    }
    const doc = {
      itemId,
      reportId: reportId || null,
      claimantUid: me,
      claimantName: profile()?.displayName || '',
      locationId: item.locationId,
      answer: answer.trim(),
      status: 'pending',
      rejectCount: 0,
      qrToken: null,
      qrExpireAt: null,
      reviewedBy: null,
      redeemedBy: null,
      redeemedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await guard(fb.sdk.setDoc(ref('claims', id), doc));
    return { ...doc, id };
  },
  getMyClaimForItem(itemId) {
    const me = requireAuth();
    return clone(cache.claims[`${itemId}_${me}`]);
  },
  getClaim(id) {
    const me = requireAuth();
    const c = cache.claims[id];
    if (!c) return null;
    if (c.claimantUid !== me && !isStaffOf(c.locationId)) throw new PermissionError();
    return clone(c);
  },
  listMyClaims() {
    const me = requireAuth();
    return values('claims')
      .filter((c) => c.claimantUid === me)
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  },
  listClaimsForLocation(locationId, statuses) {
    requireStaffOf(locationId);
    return values('claims')
      .filter((c) => c.locationId === locationId && (!statuses || statuses.includes(c.status)))
      .sort((a, b) => (a.updatedAt || a.createdAt) - (b.updatedAt || b.createdAt));
  },
  async reviewClaim(claimId, approve) {
    const me = requireAuth();
    const cached = cache.claims[claimId];
    if (!cached) throw new Error('找不到認領單');
    requireStaffOf(cached.locationId);
    const { sdk, fs } = fb;
    return guard(
      sdk.runTransaction(fs, async (tx) => {
        const cSnap = await tx.get(ref('claims', claimId));
        const c = cSnap.data();
        if (c.status !== 'pending') throw new Error('這張認領單已審核過');
        const iSnap = await tx.get(ref('items', c.itemId));
        const item = iSnap.data();
        const now = Date.now();
        let patch;
        if (approve) {
          if (!['stored', 'pending'].includes(item.status)) throw new Error('物品已被其他人認領');
          patch = { status: 'approved', qrToken: randomToken(), qrExpireAt: now + CONFIG.QR_VALID_DAYS * DAY, reviewedBy: me, updatedAt: now };
          tx.update(ref('items', c.itemId), { status: 'claiming' });
        } else {
          patch = { status: 'rejected', rejectCount: (c.rejectCount || 0) + 1, reviewedBy: me, updatedAt: now };
        }
        tx.update(ref('claims', claimId), patch);
        tx.set(ref('notifications', newId('notifications')), {
          uid: c.claimantUid,
          type: approve ? 'claim_approved' : 'claim_rejected',
          title: approve ? `認領已核准：${item.publicDesc}，請在 7 天內憑 QR code 領取` : `認領未通過：${item.publicDesc}`,
          link: `claim.html?id=${claimId}`,
          read: false,
          createdAt: now,
        });
        return { ...c, ...patch, id: claimId };
      })
    );
  },
  lookupQr(payload) {
    requireAuth();
    let data;
    try {
      data = JSON.parse(payload);
    } catch {
      throw new Error('這不是拾回的領取 QR code');
    }
    const c = cache.claims[data.c];
    if (!c) throw new Error('找不到這張領取券');
    requireStaffOf(c.locationId);
    return { claim: clone(c), item: clone(cache.items[c.itemId]), tokenOk: c.qrToken === data.t };
  },
  async redeemQr(payload) {
    const me = requireAuth();
    const data = JSON.parse(payload);
    const { sdk, fs } = fb;
    return guard(
      sdk.runTransaction(fs, async (tx) => {
        const cSnap = await tx.get(ref('claims', data.c));
        if (!cSnap.exists()) throw new Error('找不到這張領取券');
        const c = { ...cSnap.data(), id: cSnap.id };
        requireStaffOf(c.locationId);
        if (c.status === 'redeemed') throw Object.assign(new Error('此領取券已使用'), { code: 'used' });
        if (c.status !== 'approved') throw new Error('此認領尚未核准');
        if (c.qrToken !== data.t) throw new Error('領取券無效');
        if (Date.now() > c.qrExpireAt) throw Object.assign(new Error('此領取券已過期'), { code: 'expired' });
        const iSnap = await tx.get(ref('items', c.itemId));
        const now = Date.now();
        tx.update(ref('claims', c.id), { status: 'redeemed', redeemedBy: me, redeemedAt: now, updatedAt: now });
        tx.update(ref('items', c.itemId), { status: 'returned' });
        return {
          claim: { ...c, status: 'redeemed', redeemedBy: me, redeemedAt: now },
          item: { ...iSnap.data(), id: c.itemId, status: 'returned' },
        };
      })
    );
  },

  // ---------- notifications ----------
  async createNotification({ uid: target, type, title, link }) {
    requireAuth();
    await guard(fb.sdk.setDoc(ref('notifications', newId('notifications')), { uid: target, type, title, link, read: false, createdAt: Date.now() }));
  },
  listMyNotifications() {
    const me = uid();
    if (!me) return [];
    return values('notifications')
      .filter((n) => n.uid === me)
      .sort((a, b) => b.createdAt - a.createdAt);
  },
  async markNotificationRead(id) {
    const me = requireAuth();
    const n = cache.notifications[id];
    if (!n || n.uid !== me) throw new PermissionError();
    await guard(fb.sdk.updateDoc(ref('notifications', id), { read: true }));
  },
  async markAllNotificationsRead() {
    const me = requireAuth();
    const unread = Object.values(cache.notifications).filter((n) => n.uid === me && !n.read);
    if (!unread.length) return;
    const batch = fb.sdk.writeBatch(fb.fs);
    unread.forEach((n) => batch.update(ref('notifications', n.id), { read: true }));
    await guard(batch.commit());
  },
};
