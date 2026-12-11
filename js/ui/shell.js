// 頁面外框：頂部列（桌機導覽）、手機底部導覽、通知中心（P8）、登入狀態、權限守門
import { auth, db, initServices } from '../services/index.js';
import { startSync } from '../core/sync.js';
import { icon } from './icons.js';
import { esc, timeAgo, toast, $ } from './helpers.js';

const NAV = [
  { key: 'home', href: 'index.html', label: '首頁', icon: 'home' },
  { key: 'wall', href: 'wall.html', label: '失物牆', icon: 'grid' },
  { key: 'register', href: 'register.html', label: '拍照登記', icon: 'camera', fab: true },
  { key: 'matches', href: 'matches.html', label: '我的協尋', icon: 'search' },
  { key: 'claim', href: 'claim.html', label: '我的認領', icon: 'user' },
];

export async function signIn() {
  try {
    const u = await auth.signInWithGoogle();
    await db.ensureUser(u);
    toast(`已登入：${u.displayName}`, 'ok');
    return u;
  } catch (e) {
    if (e.message !== 'cancelled') toast(e.message, 'error');
    return null;
  }
}

function headerHtml(active, profile) {
  const isStaff = profile && ['staff', 'admin'].includes(profile.role);
  return `
  <div class="topbar__inner">
    <a class="brand" href="index.html" aria-label="拾回 首頁">
      <span class="brand__mark">${icon('refresh', 20)}</span>
      <span class="brand__text"><b>拾回</b><small>REFIND</small></span>
    </a>
    <nav class="topnav" aria-label="主選單">
      ${NAV.map((n) => `<a href="${n.href}" class="${n.key === active ? 'is-active' : ''}" ${n.key === active ? 'aria-current="page"' : ''}>${n.label}</a>`).join('')}
      ${isStaff ? `<a href="admin.html" class="${active === 'admin' ? 'is-active' : ''}">保管點後台</a>` : ''}
    </nav>
    <div class="topbar__actions">
      ${
        profile
          ? `<button class="icon-btn" id="bell-btn" aria-label="通知" aria-haspopup="dialog" aria-expanded="false">${icon('bell', 20)}<span class="dot" id="bell-dot" hidden></span></button>
             <div class="usermenu">
               <button class="avatar-btn" id="user-btn" aria-haspopup="menu" aria-expanded="false" aria-label="帳號選單"><span class="avatar">${esc(profile.displayName.slice(0, 1))}</span></button>
               <div class="menu" id="user-menu" role="menu" hidden>
                 <div class="menu__head"><b>${esc(profile.displayName)}</b><small>${esc(profile.email)}</small></div>
                 ${isStaff ? `<a role="menuitem" href="admin.html">${icon('dashboard', 18)}保管點後台</a>` : ''}
                 <button role="menuitem" id="signout-btn">${icon('logout', 18)}登出</button>
               </div>
             </div>`
          : `<button class="btn btn--primary btn--sm" id="signin-btn">登入</button>`
      }
    </div>
  </div>
  <div class="notif-panel" id="notif-panel" role="dialog" aria-label="通知中心" hidden>
    <div class="notif-panel__head"><b>通知</b><button class="link-btn" id="read-all">全部標為已讀</button></div>
    <ul class="notif-list" id="notif-list"></ul>
  </div>`;
}

function bottomNavHtml(active) {
  return NAV.map((n) =>
    n.fab
      ? `<a href="${n.href}" class="bn-fab" aria-label="${n.label}">${icon(n.icon, 24)}</a>`
      : `<a href="${n.href}" class="${n.key === active ? 'is-active' : ''}" ${n.key === active ? 'aria-current="page"' : ''}>${icon(n.icon, 22)}<span>${n.label}</span></a>`
  ).join('');
}

function renderNotifications() {
  const list = $('#notif-list');
  if (!list) return;
  const notes = db.listMyNotifications();
  const unread = notes.filter((n) => !n.read).length;
  const dot = $('#bell-dot');
  if (dot) {
    dot.hidden = unread === 0;
    dot.textContent = unread > 9 ? '9+' : unread;
  }
  $('#bell-btn')?.setAttribute('aria-label', unread ? `通知（${unread} 則未讀）` : '通知');
  list.innerHTML = notes.length
    ? notes
        .slice(0, 30)
        .map(
          (n) => `<li><a href="${esc(n.link)}" data-id="${n.id}" class="${n.read ? '' : 'is-unread'}">
            <span class="notif-ico notif-ico--${n.type}">${icon(n.type === 'match' ? 'sparkle' : n.type === 'claim_rejected' ? 'x' : n.type === 'qr_expiring' ? 'clock' : 'check', 16)}</span>
            <span class="notif-text">${esc(n.title)}<small>${timeAgo(n.createdAt)}</small></span></a></li>`
        )
        .join('')
    : `<li class="empty-note">目前沒有通知</li>`;
}

function bindHeader() {
  $('#signin-btn')?.addEventListener('click', async () => {
    if (await signIn()) location.reload();
  });
  $('#signout-btn')?.addEventListener('click', async () => {
    await auth.signOut();
    location.href = 'index.html';
  });
  const userBtn = $('#user-btn');
  const menu = $('#user-menu');
  userBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    userBtn.setAttribute('aria-expanded', String(!menu.hidden));
  });
  const bell = $('#bell-btn');
  const panel = $('#notif-panel');
  bell?.addEventListener('click', (e) => {
    e.stopPropagation();
    panel.hidden = !panel.hidden;
    bell.setAttribute('aria-expanded', String(!panel.hidden));
  });
  document.addEventListener('click', (e) => {
    if (menu && !menu.hidden && !e.target.closest('.usermenu')) menu.hidden = true;
    if (panel && !panel.hidden && !e.target.closest('#notif-panel')) panel.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (menu) menu.hidden = true;
      if (panel) panel.hidden = true;
    }
  });
  $('#notif-list')?.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-id]');
    if (a) Promise.resolve(db.markNotificationRead(a.dataset.id)).catch(() => {});
  });
  $('#read-all')?.addEventListener('click', () => Promise.resolve(db.markAllNotificationsRead()).catch((e) => toast(e.message, 'error')));
}

/**
 * 掛載頁面外框
 * @param {object} opt
 * @param {string} opt.active 目前頁面 key
 * @param {boolean} [opt.requireAuth] 需登入
 * @param {string[]} [opt.roles] 允許的角色
 * @param {boolean} [opt.bottomNav=true]
 * @returns {Promise<{user, profile} | null>} 未通過守門時回傳 null（已顯示提示）
 */
export async function mountShell({ active, requireAuth = false, roles = null, bottomNav = true }) {
  await initServices();
  const user = auth.currentUser();
  const profile = user ? db.getMyProfile() : null;

  const header = document.getElementById('app-header');
  header.className = 'topbar';
  header.innerHTML = headerHtml(active, profile);
  if (bottomNav) {
    const bn = document.createElement('nav');
    bn.className = 'bottomnav';
    bn.setAttribute('aria-label', '主選單');
    bn.innerHTML = bottomNavHtml(active);
    document.body.appendChild(bn);
    document.body.classList.add('has-bottomnav');
  }
  bindHeader();

  if (profile) {
    renderNotifications();
    db.onChange(['notifications'], renderNotifications);
    startSync();
  }

  const main = document.getElementById('app');
  if (requireAuth && !profile) {
    main.innerHTML = `<section class="gate card">
      <div class="gate__icon">${icon('lock', 28)}</div>
      <h1>請先登入</h1>
      <p class="muted">為了保護失物與個資，登記、協尋與認領都需要使用 Google 帳號登入。</p>
      <button class="btn btn--primary btn--lg" id="gate-signin">使用 Google 帳號登入</button>
    </section>`;
    $('#gate-signin').addEventListener('click', async () => {
      if (await signIn()) location.reload();
    });
    return null;
  }
  if (roles && (!profile || !roles.includes(profile.role))) {
    main.innerHTML = `<section class="gate card">
      <div class="gate__icon">${icon('shield', 28)}</div>
      <h1>沒有權限</h1>
      <p class="muted">這個頁面只開放給保管點人員與系統管理員。</p>
      <a class="btn btn--primary" href="index.html">回首頁</a>
    </section>`;
    return null;
  }
  main.hidden = false;
  return { user, profile };
}

// 需要登入才能進行的連結（未登入時先登入再前往）
export function bindAuthLinks(root = document) {
  root.addEventListener('click', async (e) => {
    const a = e.target.closest('a[data-require-auth]');
    if (!a || auth.currentUser()) return;
    e.preventDefault();
    if (await signIn()) location.href = a.href;
  });
}
