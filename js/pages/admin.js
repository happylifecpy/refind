// P9 保管點後台 ＋ P10 系統管理（#roles）
import { mountShell } from '../ui/shell.js';
import { db } from '../services/index.js';
import { icon } from '../ui/icons.js';
import { esc, thumbHtml, toast, errorMessage, fmtDate, fmtDateTime, timeAgo, daysLeft, statusBadge, $, $$ } from '../ui/helpers.js';
import { CONFIG } from '../config.js';

const ctx = await mountShell({ active: 'admin', requireAuth: true, roles: ['staff', 'admin'], bottomNav: false });

const VIEWS = [
  { key: 'overview', label: '總覽', icon: 'dashboard' },
  { key: 'pending', label: '待收件', icon: 'box' },
  { key: 'review', label: '待審核認領', icon: 'shield' },
  { key: 'stock', label: '在庫物品', icon: 'list' },
  { key: 'expiring', label: '即將到期', icon: 'clock' },
  { key: 'scan', label: '掃碼發還', icon: 'scan' },
  { key: 'roles', label: '系統管理', icon: 'users', adminOnly: true },
];

const state = {
  view: (location.hash.slice(1) || 'overview'),
  locationId: null,
  scanner: null,
  scanResult: null,
};

function isAdmin() {
  return ctx.profile.role === 'admin';
}

function data() {
  const locId = state.locationId;
  const items = db.listItems().filter((i) => i.locationId === locId);
  const claims = db.listClaimsForLocation(locId);
  const now = Date.now();
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  return {
    items,
    pending: items.filter((i) => i.status === 'pending').sort((a, b) => a.createdAt - b.createdAt),
    stock: items.filter((i) => ['stored', 'claiming'].includes(i.status)).sort((a, b) => a.expireAt - b.expireAt),
    expiring: items.filter((i) => i.status === 'stored' && i.expireAt - now <= CONFIG.EXPIRING_SOON_DAYS * 86400000).sort((a, b) => a.expireAt - b.expireAt),
    reviews: claims.filter((c) => c.status === 'pending'),
    returnedThisMonth: claims.filter((c) => c.status === 'redeemed' && c.redeemedAt >= monthStart),
  };
}

function layout() {
  const p = ctx.profile;
  const locs = db.listLocations({ includeInactive: true });
  if (!state.locationId) state.locationId = p.role === 'staff' ? p.locationId : locs[0]?.id;
  if (!locs.length && p.role === 'admin' && !location.hash) state.view = 'roles';
  const myLoc = locs.find((l) => l.id === state.locationId);
  $('#app').innerHTML = `<div class="admin">
    <aside class="sidebar">
      ${
        isAdmin()
          ? `<div class="field"><label for="loc-switch">目前保管點</label><select id="loc-switch" class="select">${locs.map((l) => `<option value="${l.id}" ${l.id === state.locationId ? 'selected' : ''}>${esc(l.name)}${l.active ? '' : '（停用）'}</option>`).join('')}</select></div>`
          : `<div class="loc-box">${icon('building', 20)}<span><small>目前保管點</small><b>${esc(myLoc?.name || '未指派')}</b></span></div>`
      }
      <nav aria-label="後台選單" id="side-nav"></nav>
    </aside>
    <section class="admin-main"><div class="admin-main__inner" id="view"></div></section>
  </div>`;
  $('#loc-switch')?.addEventListener('change', (e) => {
    state.locationId = e.target.value;
    render();
  });
  $('#side-nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) go(b.dataset.view);
  });
}

function renderNav(d) {
  const counts = { pending: d.pending.length, review: d.reviews.length, expiring: d.expiring.length };
  $('#side-nav').innerHTML = VIEWS.filter((v) => !v.adminOnly || isAdmin())
    .map((v) => `<button type="button" data-view="${v.key}" ${v.key === state.view ? 'aria-current="page"' : ''}>${icon(v.icon, 18)}<span>${v.label}</span>${counts[v.key] ? `<span class="count">${counts[v.key]}</span>` : ''}</button>`)
    .join('');
}

function go(view) {
  if (state.scanner && view !== 'scan') stopScanner();
  state.view = view;
  history.replaceState(null, '', '#' + view);
  render();
}

// ---------- 各畫面 ----------
function expiryCell(item) {
  const d = daysLeft(item.expireAt);
  if (d < 0) return `<span class="is-danger-text">已逾期 ${-d} 天</span>`;
  if (d <= CONFIG.EXPIRING_SOON_DAYS) return `<span class="is-danger-text">${fmtDate(item.expireAt)} · 剩 ${d} 天</span>`;
  return `<span class="muted">${fmtDate(item.expireAt)}</span>`;
}

function stockTable(items, emptyText) {
  if (!items.length) return `<div class="empty">${icon('box', 30)}<b>${emptyText}</b></div>`;
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>物品</th><th>類別</th><th>拾獲日期</th><th>狀態</th><th>保管期限</th><th><span class="sr-only">操作</span></th></tr></thead>
    <tbody>${items
      .map(
        (i) => `<tr><td><span class="cell-item">${thumbHtml(i, { size: 'sm' })}${esc(i.publicDesc)}</span></td>
        <td>${esc(i.category)}</td><td class="muted">${fmtDate(i.foundAt)}</td><td>${statusBadge(i.status)}</td><td>${expiryCell(i)}</td>
        <td>${i.status === 'stored' && daysLeft(i.expireAt) < 0 ? `<button class="btn btn--ghost btn--sm" data-expire="${i.id}">標記已處理</button>` : ''}</td></tr>`
      )
      .join('')}</tbody></table></div>`;
}

function pendingCard(i) {
  let secret = null;
  try {
    secret = db.getItemSecret(i.id);
  } catch {}
  return `<div class="review">
    <div class="row" style="align-items:flex-start;gap:14px;flex-wrap:wrap">
      ${secret?.photo ? `<img class="review__photo" src="${secret.photo}" alt="原圖：${esc(i.publicDesc)}">` : ''}
      <div style="flex:1;min-width:200px" class="stack">
        <div><b style="font-size:16px">${esc(i.publicDesc)}</b><div class="muted small">${esc(i.category)} · ${esc(i.color)}色 · ${esc(i.foundPlace)} · ${timeAgo(i.createdAt)}登記</div></div>
        <div><span class="secret-label">${icon('lock', 14)}隱藏特徵</span><div class="chips" style="margin-top:6px">${(secret?.hiddenFeatures || []).map((h) => `<span class="chip">${esc(h)}</span>`).join('') || '<span class="muted small">未填寫</span>'}</div></div>
      </div>
    </div>
    <button class="btn btn--primary" data-receive="${i.id}">${icon('check', 18)}確認收件</button>
  </div>`;
}

function reviewCard(c) {
  const item = db.getItem(c.itemId);
  let secret = null;
  try {
    secret = db.getItemSecret(c.itemId);
  } catch {}
  return `<div class="review" data-claim="${c.id}">
    <div class="row" style="gap:12px">${thumbHtml(item, { size: 'sm' })}
      <div style="flex:1;min-width:0"><b style="font-size:15px">${esc(item.publicDesc)}</b>
        <div class="muted small">申請人 ${esc(c.claimantName || '')} · ${timeAgo(c.updatedAt || c.createdAt)}${c.rejectCount ? ` · 已退回 ${c.rejectCount} 次` : ''}</div></div>
      ${statusBadge(item.status)}</div>
    <div class="review__compare">
      <div><small>申請人回答</small><b>${esc(c.answer)}</b></div>
      <div class="is-secret"><small>登記時的隱藏特徵</small><b>${(secret?.hiddenFeatures || []).map(esc).join('、') || '（未填寫，請改看原圖）'}</b></div>
    </div>
    ${secret?.photo ? `<details><summary class="muted small" style="cursor:pointer">查看原圖</summary><img class="review__photo" style="margin-top:8px;width:200px;height:auto" src="${secret.photo}" alt="原圖"></details>` : ''}
    <div class="row">
      <button class="btn btn--primary" style="flex:1" data-approve="${c.id}">核准，發送領取券</button>
      <button class="btn btn--danger" data-reject="${c.id}">退回</button>
    </div></div>`;
}

function viewOverview(d) {
  const loc = db.getLocation(state.locationId);
  const h = new Date().getHours();
  return `<div class="row row--wrap" style="justify-content:space-between">
      <div><h1>${h < 12 ? '早安' : h < 18 ? '午安' : '晚安'}，今天有 ${d.pending.length + d.reviews.length} 件事待處理</h1>
        <p class="muted" style="margin-top:6px">${new Date().toLocaleDateString('zh-TW', { month: 'long', day: 'numeric', weekday: 'long' })} · ${esc(loc?.name || '')}</p></div>
      <button class="btn btn--primary" data-go="scan">${icon('scan', 18)}掃碼發還</button>
    </div>
    <div class="stats">
      <button class="stat" data-go="pending"><small>待確認收件</small><b>${d.pending.length}</b><small>拾獲者已登記，等你確認實物</small></button>
      <button class="stat stat--warn" data-go="review"><small>待審核認領</small><b>${d.reviews.length}</b><small>對照特徵答案後核准</small></button>
      <button class="stat" data-go="expiring"><small>7 天內到期</small><b>${d.expiring.length}</b><small>含已逾期物品</small></button>
      <button class="stat" data-go="stock"><small>本月已發還</small><b style="color:var(--primary)">${d.returnedThisMonth.length}</b><small>在庫 ${d.stock.length} 件</small></button>
    </div>
    <div class="row row--wrap" style="align-items:flex-start;gap:20px">
      <section class="card card--lg stack" style="flex:1 1 360px;min-width:0">
        <div class="row"><h2 style="margin:0">待審核認領</h2><span class="spacer"></span><button class="link-btn" data-go="review">全部</button></div>
        ${d.reviews.length ? reviewCard(d.reviews[0]) : `<p class="muted">目前沒有待審核的認領</p>`}
      </section>
      <section class="card card--lg" style="flex:1.3 1 460px;min-width:0">
        <div class="row" style="margin-bottom:8px"><h2 style="margin:0">在庫物品</h2><span class="spacer"></span><span class="muted small">依到期日排序</span></div>
        ${stockTable(d.stock.slice(0, 6), '目前沒有在庫物品')}
      </section>
    </div>`;
}

function viewPending(d) {
  return `<div><h1>待收件</h1><p class="muted" style="margin-top:6px">拾獲者登記後會把物品交到這裡；收到實物後請按「確認收件」，物品才會變成在庫。</p></div>
    ${d.pending.length ? `<div class="stack">${d.pending.map(pendingCard).join('')}</div>` : `<div class="card empty">${icon('box', 30)}<b>沒有待收件的物品</b></div>`}`;
}

function viewReview(d) {
  return `<div><h1>待審核認領</h1><p class="muted" style="margin-top:6px">對照申請人回答與登記時的隱藏特徵；核准後系統會產生 7 天有效的一次性領取券。</p></div>
    ${d.reviews.length ? `<div class="stack">${d.reviews.map(reviewCard).join('')}</div>` : `<div class="card empty">${icon('shield', 30)}<b>沒有待審核的認領</b></div>`}`;
}

function viewStock(d) {
  return `<div><h1>在庫物品</h1><p class="muted" style="margin-top:6px">一般物品保管 ${CONFIG.KEEP_DAYS_NORMAL} 天、證件 ${CONFIG.KEEP_DAYS_DOCUMENT} 天；7 天內到期以紅字標示。</p></div>
    <section class="card card--lg">${stockTable(d.stock, '目前沒有在庫物品')}</section>`;
}

function viewExpiring(d) {
  return `<div><h1>即將到期</h1><p class="muted" style="margin-top:6px">逾期物品可依學校規定處理後按「標記已處理」。</p></div>
    <section class="card card--lg">${stockTable(d.expiring, '7 天內沒有到期的物品')}</section>`;
}

function viewScan() {
  const r = state.scanResult;
  let result = `<div class="card empty">${icon('scan', 30)}<b>等待掃描</b>請失主出示領取券 QR code 與學生證</div>`;
  if (r?.error) {
    result = `<div class="result-card is-error" role="alert"><b style="font-size:17px">${esc(r.error)}</b><button class="btn btn--ghost" data-scan-reset>重新掃描</button></div>`;
  } else if (r?.done) {
    result = `<div class="result-card" role="status">${icon('check', 28)}<b style="font-size:18px">已核銷發還</b>
      <p>${esc(r.item.publicDesc)} · 申請人 ${esc(r.claim.claimantName || '')} · ${fmtDateTime(r.claim.redeemedAt)}</p>
      <button class="btn btn--primary" data-scan-reset>掃描下一張</button></div>`;
  } else if (r) {
    const c = r.claim;
    const expired = Date.now() > c.qrExpireAt;
    const problem = c.status === 'redeemed' ? '此領取券已使用' : !r.tokenOk ? '領取券無效（QR code 不相符）' : c.status !== 'approved' ? '此認領尚未核准' : expired ? '此領取券已過期' : '';
    result = `<div class="result-card ${problem ? 'is-error' : ''}">
      <div class="row">${thumbHtml(r.item, { size: 'sm' })}<div style="flex:1"><b style="font-size:16px">${esc(r.item.publicDesc)}</b>
        <div class="small muted">申請人 ${esc(c.claimantName || '')} · 回答「${esc(c.answer)}」</div></div></div>
      ${
        problem
          ? `<b role="alert">${problem}</b><button class="btn btn--ghost" data-scan-reset>重新掃描</button>`
          : `<p class="small">請核對申請人<b>學生證</b>後再發還。有效期限 ${new Date(c.qrExpireAt).toLocaleDateString('zh-TW')}</p>
             <div class="row"><button class="btn btn--primary" style="flex:1" data-redeem>確認發還（核銷）</button><button class="btn btn--ghost" data-scan-reset>取消</button></div>`
      }</div>`;
  }
  return `<div><h1>掃碼發還</h1><p class="muted" style="margin-top:6px">掃描失主的領取券；每張領取券只能核銷一次。</p></div>
    <div class="scan-box">
      <section class="card card--lg stack">
        <div id="qr-reader"><span class="muted small" style="color:#9fb3ad">相機未開啟</span></div>
        <div class="row row--wrap">
          <button class="btn btn--primary" id="cam-btn">${icon('camera', 18)}${state.scanner ? '關閉相機' : '開啟相機掃描'}</button>
          <label class="btn btn--ghost">${icon('image', 18)}上傳 QR 圖片<input type="file" id="qr-file" accept="image/*" class="sr-only"></label>
        </div>
        <details><summary class="muted small" style="cursor:pointer">測試用：貼上 QR code 內容</summary>
          <form id="qr-manual" class="row" style="margin-top:8px"><input class="input" id="qr-text" placeholder='{"c":"…","t":"…"}' aria-label="QR code 內容"><button class="btn btn--ghost btn--sm">查詢</button></form>
        </details>
      </section>
      <section id="scan-result">${result}</section>
    </div>`;
}

function viewRoles() {
  const locs = db.listLocations({ includeInactive: true });
  const staff = db.listStaff();
  return `<div><h1>系統管理</h1><p class="muted" style="margin-top:6px">管理保管點，並把 Google 帳號指派為保管點人員或管理員。</p></div>
    <section class="card card--lg stack">
      <h2 style="margin:0">指派角色</h2>
      <form id="find-user" class="row row--wrap"><div class="input-icon" style="flex:1 1 260px">${icon('search', 18)}<input id="find-email" class="input" type="email" placeholder="輸入使用者 Email" aria-label="使用者 Email" required></div><button class="btn btn--ghost">搜尋</button></form>
      <div id="user-result"></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>帳號</th><th>角色</th><th>所屬保管點</th></tr></thead><tbody>
        ${staff.map((u) => `<tr><td><b>${esc(u.displayName)}</b><div class="muted small">${esc(u.email)}</div></td><td>${u.role === 'admin' ? '<span class="badge badge--info">系統管理員</span>' : '<span class="badge badge--ok">保管點人員</span>'}</td><td>${esc(locs.find((l) => l.id === u.locationId)?.name || '—')}</td></tr>`).join('')}
      </tbody></table></div>
    </section>
    <section class="card card--lg stack">
      <div class="row"><h2 style="margin:0">保管點</h2><span class="spacer"></span><button class="btn btn--ghost btn--sm" data-loc-edit="">${icon('plus', 16)}新增保管點</button></div>
      ${locs.length ? '' : `<div class="notice notice--info">${icon('building', 18)}<span style="flex:1">還沒有任何保管點。可以一鍵建立 6 個預設保管點（之後都能再編輯）。</span><button class="btn btn--primary btn--sm" data-seed-locs>建立預設保管點</button></div>`}
      <div id="loc-form"></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>名稱</th><th>建築</th><th>開放時間</th><th>地圖座標</th><th>狀態</th><th><span class="sr-only">操作</span></th></tr></thead><tbody>
        ${locs.map((l) => `<tr><td><b>${esc(l.name)}</b></td><td>${esc(l.building)}</td><td>${esc(l.openHours)}</td><td class="muted">${l.mapX}%, ${l.mapY}%</td><td>${l.active ? '<span class="badge badge--ok">啟用</span>' : '<span class="badge badge--muted">停用</span>'}</td><td><button class="btn btn--ghost btn--sm" data-loc-edit="${l.id}">${icon('edit', 16)}編輯</button></td></tr>`).join('')}
      </tbody></table></div>
    </section>`;
}

function userCard(u) {
  const locs = db.listLocations();
  return `<form id="role-form" class="review" data-uid="${u.id}">
    <div class="row"><span class="avatar">${esc(u.displayName.slice(0, 1))}</span><div><b>${esc(u.displayName)}</b><div class="muted small">${esc(u.email)}</div></div></div>
    <div class="form-grid">
      <div class="field"><label for="role-select">角色</label><select id="role-select" class="select">
        <option value="user" ${u.role === 'user' ? 'selected' : ''}>一般使用者</option>
        <option value="staff" ${u.role === 'staff' ? 'selected' : ''}>保管點人員</option>
        <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>系統管理員</option></select></div>
      <div class="field"><label for="role-loc">所屬保管點</label><select id="role-loc" class="select"><option value="">（無）</option>${locs.map((l) => `<option value="${l.id}" ${l.id === u.locationId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
      <button class="btn btn--primary">儲存</button>
    </div></form>`;
}

function locForm(l = {}) {
  return `<form id="loc-edit-form" class="review" data-id="${l.id || ''}">
    <div class="form-grid">
      <div class="field"><label for="lf-name">名稱 *</label><input id="lf-name" class="input" value="${esc(l.name || '')}" required></div>
      <div class="field"><label for="lf-building">建築</label><input id="lf-building" class="input" value="${esc(l.building || '')}"></div>
      <div class="field"><label for="lf-hours">開放時間</label><input id="lf-hours" class="input" value="${esc(l.openHours || '')}" placeholder="平日 9:00–17:00"></div>
      <div class="field"><label for="lf-x">地圖 X（%）</label><input id="lf-x" class="input" type="number" min="0" max="100" value="${l.mapX ?? 50}"></div>
      <div class="field"><label for="lf-y">地圖 Y（%）</label><input id="lf-y" class="input" type="number" min="0" max="100" value="${l.mapY ?? 50}"></div>
      <label class="row" style="min-height:46px"><input type="checkbox" id="lf-active" ${l.active === false ? '' : 'checked'}> 啟用</label>
    </div>
    <div class="row"><button class="btn btn--primary">儲存保管點</button><button type="button" class="btn btn--ghost" data-loc-cancel>取消</button></div></form>`;
}

// ---------- 掃碼 ----------
async function startScanner() {
  if (typeof window.Html5Qrcode !== 'function') return toast('掃碼元件載入失敗', 'error');
  try {
    state.scanner = new window.Html5Qrcode('qr-reader');
    await state.scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 }, (text) => {
      stopScanner();
      handleQr(text);
    });
    $('#cam-btn').innerHTML = `${icon('camera', 18)}關閉相機`;
  } catch (e) {
    state.scanner = null;
    toast('無法開啟相機：' + (e?.message || e), 'error');
  }
}

async function stopScanner() {
  const s = state.scanner;
  state.scanner = null;
  try {
    await s?.stop();
    s?.clear();
  } catch {}
}

function handleQr(text) {
  try {
    state.scanResult = db.lookupQr(text.trim());
  } catch (e) {
    state.scanResult = { error: errorMessage(e) };
  }
  state.scanResult.payload = text.trim();
  render();
}

// ---------- 事件 ----------
function bindView() {
  const view = $('#view');
  view.onclick = async (e) => {
    const t = e.target;
    const goBtn = t.closest('[data-go]');
    if (goBtn) return go(goBtn.dataset.go);
    const rec = t.closest('[data-receive]');
    if (rec) return act(() => db.setItemStatus(rec.dataset.receive, 'stored'), '已確認收件，物品已上架');
    const ap = t.closest('[data-approve]');
    if (ap) return act(() => db.reviewClaim(ap.dataset.approve, true), '已核准，領取券已送出');
    const rj = t.closest('[data-reject]');
    if (rj) return act(() => db.reviewClaim(rj.dataset.reject, false), '已退回');
    const ex = t.closest('[data-expire]');
    if (ex) return act(() => db.setItemStatus(ex.dataset.expire, 'expired'), '已標記為已處理');
    if (t.closest('#cam-btn')) return state.scanner ? (await stopScanner(), render()) : startScanner();
    if (t.closest('[data-scan-reset]')) {
      state.scanResult = null;
      return render();
    }
    if (t.closest('[data-redeem]')) {
      try {
        const res = await db.redeemQr(state.scanResult.payload);
        state.scanResult = { done: true, ...res };
        toast('核銷完成', 'ok');
      } catch (err) {
        state.scanResult = { error: errorMessage(err) };
      }
      return render();
    }
    const le = t.closest('[data-loc-edit]');
    if (le) {
      $('#loc-form').innerHTML = locForm(le.dataset.locEdit ? db.getLocation(le.dataset.locEdit) : {});
      return $('#lf-name').focus();
    }
    if (t.closest('[data-loc-cancel]')) $('#loc-form').innerHTML = '';
    if (t.closest('[data-seed-locs]')) return act(() => db.seedDefaultLocations(), '已建立預設保管點');
  };
  view.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.id === 'qr-manual') return handleQr($('#qr-text').value);
    if (f.id === 'find-user') {
      try {
        const u = await db.findUserByEmail($('#find-email').value);
        $('#user-result').innerHTML = u ? userCard(u) : `<p class="muted">找不到這個帳號。對方需要先用 Google 登入過一次。</p>`;
      } catch (err) {
        toast(errorMessage(err), 'error');
      }
      return;
    }
    if (f.id === 'role-form') {
      const role = $('#role-select').value;
      const loc = $('#role-loc').value || null;
      if (role === 'staff' && !loc) return toast('保管點人員需指定所屬保管點', 'error');
      return act(() => db.updateUser(f.dataset.uid, { role, locationId: role === 'staff' ? loc : null }), '角色已更新，對方重新整理後生效');
    }
    if (f.id === 'loc-edit-form') {
      return act(
        () =>
          db.saveLocation({
            id: f.dataset.id || undefined,
            name: $('#lf-name').value,
            building: $('#lf-building').value,
            openHours: $('#lf-hours').value,
            mapX: $('#lf-x').value,
            mapY: $('#lf-y').value,
            active: $('#lf-active').checked,
          }),
        '保管點已儲存'
      );
    }
  };
  $('#qr-file')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (typeof window.Html5Qrcode !== 'function') return toast('掃碼元件載入失敗', 'error');
    try {
      const reader = new window.Html5Qrcode('qr-reader');
      const text = await reader.scanFile(file, false);
      reader.clear();
      handleQr(text);
    } catch {
      state.scanResult = { error: '圖片中找不到 QR code' };
      render();
    }
  });
}

async function act(fn, okMsg) {
  try {
    await fn();
    toast(okMsg, 'ok');
  } catch (e) {
    toast(errorMessage(e), 'error');
  }
  render();
}

function render() {
  if (state.view === 'roles' && !isAdmin()) state.view = 'overview';
  if (!VIEWS.some((v) => v.key === state.view)) state.view = 'overview';
  const d = data();
  renderNav(d);
  const views = { overview: viewOverview, pending: viewPending, review: viewReview, stock: viewStock, expiring: viewExpiring, scan: viewScan, roles: viewRoles };
  $('#view').innerHTML = views[state.view](d);
  bindView();
}

if (ctx) {
  if (ctx.profile.role === 'staff' && !ctx.profile.locationId) {
    $('#app').innerHTML = `<section class="gate card"><h1>尚未指派保管點</h1><p class="muted">請聯絡系統管理員指派你所屬的保管點。</p></section>`;
  } else {
    layout();
    render();
    window.addEventListener('hashchange', () => {
      const v = location.hash.slice(1);
      if (v && v !== state.view) go(v);
    });
    db.onChange(['items', 'claims', 'locations', 'users', 'itemSecrets'], () => {
      // 正在填表時不重繪，避免輸入被清掉
      if (document.activeElement?.closest('form')) return;
      if (state.view === 'scan') return;
      layout();
      render();
    });
  }
}
