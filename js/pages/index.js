// P1 首頁
import { mountShell, bindAuthLinks } from '../ui/shell.js';
import { db, auth } from '../services/index.js';
import { icon } from '../ui/icons.js';
import { esc, thumbHtml, timeAgo, $ } from '../ui/helpers.js';

const ctx = await mountShell({ active: 'home' });
const main = $('#app');

function render() {
  const user = auth.currentUser();
  const profile = user ? db.getMyProfile() : null;
  const locations = db.listLocations();
  const latest = db.listItems({ statuses: ['pending', 'stored'] }).slice(0, 5);
  const locName = (id) => locations.find((l) => l.id === id)?.name || '';

  let alert = '';
  if (profile) {
    const openReports = db.listMyReports().filter((r) => r.status === 'open');
    const matches = db
      .listMyMatches()
      .filter((m) => openReports.some((r) => r.id === m.reportId))
      .map((m) => ({ ...m, item: db.getItem(m.itemId) }))
      .filter((m) => m.item && ['pending', 'stored'].includes(m.item.status))
      .sort((a, b) => b.score - a.score);
    if (matches.length) {
      const top = matches[0];
      alert = `<a class="alert-card" href="matches.html?report=${top.reportId}">
        <span class="alert-card__icon">${icon('sparkle', 20)}</span>
        <span style="flex:1"><b>找到 ${matches.length} 件可能是你的物品</b><small>${esc(top.item.publicDesc)} · 最高相似度 ${top.score}%</small></span>
        ${icon('chevron', 18)}</a>`;
    }
  }

  main.innerHTML = `
  <div class="page">
    <section class="hero">
      <h1>${profile ? `嗨，${esc(profile.displayName)}，今天想找回什麼？` : '嗨，今天想找回什麼？'}</h1>
      <p>全校 ${locations.length} 個保管點的失物，都在這裡</p>
    </section>
    <div class="entry-grid">
      <a class="entry entry--primary" href="register.html" data-require-auth>
        <span class="entry__icon">${icon('camera', 22)}</span>
        <span><b>我撿到東西</b><small>拍一張照，AI 幫你填好</small></span>
      </a>
      <a class="entry" href="report.html" data-require-auth>
        <span class="entry__icon">${icon('search', 22)}</span>
        <span><b>我掉了東西</b><small>建立協尋單，系統自動比對</small></span>
      </a>
    </div>
    ${alert}
    <div class="section-head"><h2>最新拾獲</h2><a href="wall.html" style="font-size:13px;font-weight:600">查看全部</a></div>
    ${
      latest.length
        ? `<div class="hscroll">${latest
            .map(
              (it) => `<article class="item-card">
            <div style="position:relative">${thumbHtml(it)}<span class="tag">${timeAgo(it.foundAt)}</span></div>
            <div class="item-card__body"><span class="item-card__title">${esc(it.publicDesc)}</span><span class="item-card__meta">${esc(it.foundPlace)}</span><span class="item-card__loc">${esc(locName(it.locationId))}</span></div>
          </article>`
            )
            .join('')}</div>`
        : `<div class="empty card">${icon('box', 32)}<b>目前沒有失物</b>撿到東西時，記得拍照登記</div>`
    }
    <p class="trust">${icon('shield', 16)}照片皆已模糊處理，認領需通過特徵驗證</p>
  </div>`;
}

render();
bindAuthLinks(main);
db.onChange(['items', 'matches', 'reports'], render);
void ctx;
