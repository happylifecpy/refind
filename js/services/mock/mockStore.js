// 模擬 Firestore 的底層儲存：8 個集合各自存在 localStorage，並提供即時變更通知。
// 每個集合有自己的版本號：讀取前比對版本，其他分頁寫入後一定讀到新資料；
// 寫入只覆蓋有變動的集合，避免分頁之間互相蓋掉資料。串接 Firebase 後本檔不再使用。
const PREFIX = 'refind-mock-db-v2:';
const VER_PREFIX = 'refind-mock-ver-v2:';
const COLLECTIONS = ['users', 'locations', 'items', 'itemSecrets', 'reports', 'matches', 'claims', 'notifications'];
const bus = new EventTarget();

const cache = {};
const cacheVer = {};
let tx = null; // 交易中：{ dirty: Set }

function col(name) {
  if (!COLLECTIONS.includes(name)) throw new Error('未知集合：' + name);
  const ver = localStorage.getItem(VER_PREFIX + name);
  if (!cache[name] || (!tx && ver !== cacheVer[name])) {
    try {
      cache[name] = JSON.parse(localStorage.getItem(PREFIX + name)) || {};
    } catch {
      cache[name] = {};
    }
    cacheVer[name] = ver;
  }
  return cache[name];
}

function emit(cols) {
  bus.dispatchEvent(new CustomEvent('change', { detail: { collections: cols } }));
}

function persist(cols) {
  if (tx) {
    cols.forEach((c) => tx.dirty.add(c));
    return;
  }
  try {
    cols.forEach((c) => {
      localStorage.setItem(PREFIX + c, JSON.stringify(cache[c] || {}));
      cacheVer[c] = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      localStorage.setItem(VER_PREFIX + c, cacheVer[c]);
    });
  } catch (e) {
    console.error('[mockStore] 儲存失敗（可能超過瀏覽器容量）', e);
    throw new Error('儲存空間不足，請到登入視窗按「重設示範資料」');
  }
  emit(cols);
}

// 其他分頁寫入時同步（模擬 Firestore 即時監聽）
window.addEventListener('storage', (e) => {
  if (!e.key || !e.key.startsWith(VER_PREFIX)) return;
  emit([e.key.slice(VER_PREFIX.length)]);
});

export const store = {
  isEmpty() {
    return !localStorage.getItem(PREFIX + 'locations');
  },
  reset(seedDb) {
    COLLECTIONS.forEach((c) => (cache[c] = (seedDb && seedDb[c]) || {}));
    persist(COLLECTIONS);
  },
  get(name, id) {
    const doc = col(name)[id];
    return doc ? structuredClone(doc) : null;
  },
  all(name) {
    return Object.values(col(name)).map((d) => structuredClone(d));
  },
  set(name, id, data) {
    col(name)[id] = { ...data, id };
    persist([name]);
    return structuredClone(cache[name][id]);
  },
  update(name, id, patch) {
    const c = col(name);
    if (!c[id]) throw new Error(`找不到資料：${name}/${id}`);
    c[id] = { ...c[id], ...patch };
    persist([name]);
    return structuredClone(c[id]);
  },
  // 模擬 transaction：先讀到最新資料，fn 內的寫入一次送出；fn 拋錯則全部不寫入
  transaction(fn) {
    COLLECTIONS.forEach(col);
    const snapshot = JSON.stringify(cache);
    tx = { dirty: new Set() };
    try {
      const result = fn();
      const dirty = [...tx.dirty];
      tx = null;
      if (dirty.length) persist(dirty);
      return result;
    } catch (e) {
      tx = null;
      Object.assign(cache, JSON.parse(snapshot));
      throw e;
    }
  },
  subscribe(cols, cb) {
    const handler = (e) => {
      if (e.detail.collections.some((c) => cols.includes(c))) cb();
    };
    bus.addEventListener('change', handler);
    return () => bus.removeEventListener('change', handler);
  },
  newId(prefix = '') {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  },
};
