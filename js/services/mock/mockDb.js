// 模擬資料存取層（對應 Cloud Firestore）。
// 每個函式都先依規格書 §6 的安全規則檢查權限，串接 Firebase 後改由 firestore.rules 把關，
// 頁面只呼叫這裡的函式，不直接碰儲存方式。
import { store } from './mockStore.js';
import { mockAuth } from './mockAuth.js';
import { CONFIG, DOCUMENT_CATEGORY, DEFAULT_CLAIM_QUESTION } from '../../config.js';

const DAY = 86400000;

import { PermissionError } from '../errors.js';
export { PermissionError };

function uid() {
  return mockAuth.currentUser()?.uid || null;
}
function requireAuth() {
  const u = uid();
  if (!u) throw new PermissionError('請先登入');
  return u;
}
function profile() {
  const u = uid();
  return u ? store.get('users', u) : null;
}
function role() {
  return profile()?.role || null;
}
function isAdmin() {
  return role() === 'admin';
}
function isStaffOf(locationId) {
  const p = profile();
  if (!p) return false;
  return p.role === 'admin' || (p.role === 'staff' && p.locationId === locationId);
}
function requireStaffOf(locationId) {
  if (!isStaffOf(locationId)) throw new PermissionError();
}
function randomToken() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const mockDb = {
  onChange(collections, cb) {
    return store.subscribe(collections, cb);
  },

  // ---------- users ----------
  ensureUser(authUser) {
    if (!authUser) return null;
    const existing = store.get('users', authUser.uid);
    if (existing) return existing;
    return store.set('users', authUser.uid, {
      email: authUser.email,
      displayName: authUser.displayName || authUser.email,
      role: 'user',
      locationId: null,
      createdAt: Date.now(),
    });
  },
  getMyProfile() {
    return profile();
  },
  updateUser(targetUid, patch) {
    const me = requireAuth();
    const touchesRole = 'role' in patch || 'locationId' in patch;
    if (touchesRole && !isAdmin()) throw new PermissionError();
    if (!touchesRole && me !== targetUid && !isAdmin()) throw new PermissionError();
    if ('role' in patch && !['user', 'staff', 'admin'].includes(patch.role)) throw new Error('角色不正確');
    return store.update('users', targetUid, patch);
  },
  findUserByEmail(email) {
    if (!isAdmin()) throw new PermissionError();
    const e = (email || '').trim().toLowerCase();
    return store.all('users').find((u) => u.email.toLowerCase() === e) || null;
  },
  listStaff() {
    if (!isAdmin()) throw new PermissionError();
    return store.all('users').filter((u) => u.role !== 'user').sort((a, b) => a.role.localeCompare(b.role));
  },

  // ---------- locations ----------
  listLocations({ includeInactive = false } = {}) {
    return store
      .all('locations')
      .filter((l) => includeInactive || l.active)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  },
  getLocation(id) {
    return store.get('locations', id);
  },
  saveLocation(loc) {
    if (!isAdmin()) throw new PermissionError();
    if (!loc.name?.trim()) throw new Error('請輸入保管點名稱');
    const id = loc.id || store.newId('loc_');
    const data = {
      name: loc.name.trim(),
      building: (loc.building || '').trim(),
      openHours: (loc.openHours || '').trim(),
      mapX: Math.min(100, Math.max(0, Number(loc.mapX) || 50)),
      mapY: Math.min(100, Math.max(0, Number(loc.mapY) || 50)),
      active: loc.active !== false,
    };
    return store.set('locations', id, data);
  },

  // 系統初始化：保管點清單為空時，由管理員一鍵建立預設保管點
  async seedDefaultLocations() {
    if (!isAdmin()) throw new PermissionError();
    const { LOCATIONS } = await import('./seed.js');
    store.transaction(() => LOCATIONS.forEach(({ id, ...l }) => store.set('locations', id, { ...l, active: true })));
  },

  // ---------- items（公開）＋ itemSecrets（限 staff） ----------
  listItems({ statuses } = {}) {
    return store
      .all('items')
      .filter((i) => !statuses || statuses.includes(i.status))
      .sort((a, b) => b.foundAt - a.foundAt);
  },
  getItem(id) {
    return store.get('items', id);
  },
  createItem(item, secret) {
    const me = requireAuth();
    if (!item.locationId || !store.get('locations', item.locationId)) throw new Error('請選擇保管點');
    const id = store.newId('it_');
    const now = Date.now();
    const isDocument = item.category === DOCUMENT_CATEGORY;
    const keepDays = isDocument ? CONFIG.KEEP_DAYS_DOCUMENT : CONFIG.KEEP_DAYS_NORMAL;
    return store.transaction(() => {
      const doc = store.set('items', id, {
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
      });
      store.set('itemSecrets', id, {
        photo: secret.photo || '',
        hiddenFeatures: secret.hiddenFeatures || [],
        claimQuestion: secret.claimQuestion || DEFAULT_CLAIM_QUESTION,
      });
      return doc;
    });
  },
  setItemStatus(id, status) {
    const item = store.get('items', id);
    if (!item) throw new Error('找不到物品');
    requireStaffOf(item.locationId);
    return store.update('items', id, { status });
  },
  getItemSecret(id) {
    const item = store.get('items', id);
    if (!item) throw new Error('找不到物品');
    requireStaffOf(item.locationId);
    return store.get('itemSecrets', id);
  },
  // 認領問題可由申請人看到（只含問題，不含答案）
  getClaimQuestion(itemId) {
    requireAuth();
    return store.get('itemSecrets', itemId)?.claimQuestion || DEFAULT_CLAIM_QUESTION;
  },

  // ---------- reports ----------
  createReport(data) {
    const me = requireAuth();
    const id = store.newId('rp_');
    return store.set('reports', id, {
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
    });
  },
  listMyReports() {
    const me = requireAuth();
    return store
      .all('reports')
      .filter((r) => r.ownerUid === me)
      .sort((a, b) => b.createdAt - a.createdAt);
  },
  getReport(id) {
    const me = requireAuth();
    const r = store.get('reports', id);
    if (!r) return null;
    if (r.ownerUid !== me && !['staff', 'admin'].includes(role())) throw new PermissionError();
    return r;
  },
  closeReport(id) {
    const me = requireAuth();
    const r = store.get('reports', id);
    if (!r || r.ownerUid !== me) throw new PermissionError();
    return store.update('reports', id, { status: 'closed' });
  },

  // ---------- matches ----------
  // 回傳 true 表示新配對（用來決定是否發通知）
  saveMatch({ reportId, itemId, score, reasons }) {
    const me = requireAuth();
    const r = store.get('reports', reportId);
    if (!r || r.ownerUid !== me) throw new PermissionError();
    const id = `${reportId}_${itemId}`;
    const prev = store.get('matches', id);
    if (prev && prev.score === score) return false; // 沒有變化就不寫入
    store.set('matches', id, { reportId, itemId, ownerUid: me, score, reasons, createdAt: prev ? prev.createdAt : Date.now() });
    return !prev;
  },
  listMatchesForReport(reportId) {
    const me = requireAuth();
    return store
      .all('matches')
      .filter((m) => m.reportId === reportId && m.ownerUid === me)
      .sort((a, b) => b.score - a.score);
  },
  listMyMatches() {
    const me = requireAuth();
    return store.all('matches').filter((m) => m.ownerUid === me);
  },

  // ---------- claims ----------
  // 每人每件物品一張認領單（id = itemId_uid），被退回可重新回答，累計 3 次後鎖定
  submitClaim({ itemId, reportId, answer }) {
    const me = requireAuth();
    const item = store.get('items', itemId);
    if (!item) throw new Error('找不到物品');
    if (!['stored', 'pending'].includes(item.status)) throw new Error('這件物品目前無法認領');
    if (!answer?.trim()) throw new Error('請回答特徵問題');
    const id = `${itemId}_${me}`;
    const prev = store.get('claims', id);
    if (prev && prev.rejectCount >= CONFIG.MAX_REJECTS) throw new Error('已被退回 3 次，請直接洽保管點');
    if (prev && ['pending', 'approved', 'redeemed'].includes(prev.status)) return prev;
    const p = profile();
    return store.set('claims', id, {
      itemId,
      reportId: reportId || null,
      claimantUid: me,
      claimantName: p?.displayName || '',
      locationId: item.locationId,
      answer: answer.trim(),
      status: 'pending',
      rejectCount: prev?.rejectCount || 0,
      qrToken: null,
      qrExpireAt: null,
      reviewedBy: null,
      redeemedBy: null,
      redeemedAt: null,
      createdAt: prev?.createdAt || Date.now(),
      updatedAt: Date.now(),
    });
  },
  getMyClaimForItem(itemId) {
    const me = requireAuth();
    return store.get('claims', `${itemId}_${me}`);
  },
  getClaim(id) {
    const me = requireAuth();
    const c = store.get('claims', id);
    if (!c) return null;
    if (c.claimantUid !== me && !isStaffOf(c.locationId)) throw new PermissionError();
    return c;
  },
  listMyClaims() {
    const me = requireAuth();
    return store
      .all('claims')
      .filter((c) => c.claimantUid === me)
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  },
  listClaimsForLocation(locationId, statuses) {
    requireStaffOf(locationId);
    return store
      .all('claims')
      .filter((c) => c.locationId === locationId && (!statuses || statuses.includes(c.status)))
      .sort((a, b) => (a.updatedAt || a.createdAt) - (b.updatedAt || b.createdAt));
  },
  reviewClaim(claimId, approve) {
    const me = requireAuth();
    const c = store.get('claims', claimId);
    if (!c) throw new Error('找不到認領單');
    requireStaffOf(c.locationId);
    if (c.status !== 'pending') throw new Error('這張認領單已審核過');
    const item = store.get('items', c.itemId);
    return store.transaction(() => {
      let updated;
      if (approve) {
        if (!['stored', 'pending'].includes(item.status)) throw new Error('物品已被其他人認領');
        updated = store.update('claims', claimId, {
          status: 'approved',
          qrToken: randomToken(),
          qrExpireAt: Date.now() + CONFIG.QR_VALID_DAYS * DAY,
          reviewedBy: me,
          updatedAt: Date.now(),
        });
        store.update('items', c.itemId, { status: 'claiming' });
      } else {
        updated = store.update('claims', claimId, {
          status: 'rejected',
          rejectCount: (c.rejectCount || 0) + 1,
          reviewedBy: me,
          updatedAt: Date.now(),
        });
      }
      const nid = store.newId('nt_');
      store.set('notifications', nid, {
        uid: c.claimantUid,
        type: approve ? 'claim_approved' : 'claim_rejected',
        title: approve ? `認領已核准：${item.publicDesc}，請在 7 天內憑 QR code 領取` : `認領未通過：${item.publicDesc}`,
        link: `claim.html?id=${claimId}`,
        read: false,
        createdAt: Date.now(),
      });
      return updated;
    });
  },
  // 掃碼：先查詢（顯示物品與申請人），再核銷
  lookupQr(payload) {
    requireAuth();
    let data;
    try {
      data = JSON.parse(payload);
    } catch {
      throw new Error('這不是拾回的領取 QR code');
    }
    const c = store.get('claims', data.c);
    if (!c) throw new Error('找不到這張領取券');
    requireStaffOf(c.locationId);
    return { claim: c, item: store.get('items', c.itemId), tokenOk: c.qrToken === data.t };
  },
  redeemQr(payload) {
    const me = requireAuth();
    const data = JSON.parse(payload);
    return store.transaction(() => {
      const c = store.get('claims', data.c);
      if (!c) throw new Error('找不到這張領取券');
      requireStaffOf(c.locationId);
      if (c.status === 'redeemed') throw Object.assign(new Error('此領取券已使用'), { code: 'used' });
      if (c.status !== 'approved') throw new Error('此認領尚未核准');
      if (c.qrToken !== data.t) throw new Error('領取券無效');
      if (Date.now() > c.qrExpireAt) throw Object.assign(new Error('此領取券已過期'), { code: 'expired' });
      const claim = store.update('claims', c.id, { status: 'redeemed', redeemedBy: me, redeemedAt: Date.now(), updatedAt: Date.now() });
      const item = store.update('items', c.itemId, { status: 'returned' });
      return { claim, item };
    });
  },

  // ---------- notifications ----------
  createNotification({ uid: target, type, title, link }) {
    requireAuth();
    const id = store.newId('nt_');
    return store.set('notifications', id, { uid: target, type, title, link, read: false, createdAt: Date.now() });
  },
  listMyNotifications() {
    const me = uid();
    if (!me) return [];
    return store
      .all('notifications')
      .filter((n) => n.uid === me)
      .sort((a, b) => b.createdAt - a.createdAt);
  },
  markNotificationRead(id) {
    const me = requireAuth();
    const n = store.get('notifications', id);
    if (!n || n.uid !== me) throw new PermissionError();
    return store.update('notifications', id, { read: true });
  },
  markAllNotificationsRead() {
    const me = requireAuth();
    store.transaction(() => {
      store.all('notifications').filter((n) => n.uid === me && !n.read).forEach((n) => store.update('notifications', n.id, { read: true }));
    });
  },
};
