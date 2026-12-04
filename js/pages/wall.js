// P4 失物牆（半公開）＋ F10 保管點地圖
import { mountShell } from '../ui/shell.js';
import { db } from '../services/index.js';
import { icon } from '../ui/icons.js';
import { esc, thumbHtml, timeAgo, $, $$ } from '../ui/helpers.js';
import { CATEGORIES, COLORS } from '../config.js';

await mountShell({ active: 'wall' });
const main = $('#app');
const VISIBLE = ['pending', 'stored', 'claiming'];
const state = { view: 'list', category: '', color: '', locationId: '', q: '' };

main.innerHTML = `<div class="page">
  <div class="page-head">
    <div class="page-head__text"><h1>失物牆</h1><p>照片皆已模糊處理；證件類不顯示照片</p></div>
    <div class="segmented" style="width:200px" role="group" aria-label="檢視方式">
      <button type="button" data-view="list" aria-pressed="true">${icon('list', 16)} 列表</button>
      <button type="button" data-view="map" aria-pressed="false">${icon('map', 16)} 地圖</button>
    </div>
  </div>
  <div id="list-view">
    <div class="toolbar">
      <div class="input-icon">${icon('search', 18)}<input id="q" class="input" type="search" placeholder="搜尋物品，例如「黑色水壺」" aria-label="搜尋物品"></div>
      <select id="color" class="select" aria-label="顏色"><option value="">全部顏色</option>${COLORS.map((c) => `<option>${c}</option>`).join('')}</select>
      <select id="loc" class="select" aria-label="保管點"></select>
    </div>
    <div class="pills" role="group" aria-label="類別" style="margin-top:12px">
      <button type="button" class="pill" data-cat="" aria-pressed="true">全部</button>
      ${CATEGORIES.map((c) => `<button type="button" class="pill" data-cat="${c}" aria-pressed="false">${c}</button>`).join('')}
    </div>
    <div class="result-meta"><span id="count"></span><span>最新拾獲在前</span></div>
    <div id="grid"></div>
    <p class="muted small" style="margin-top:20px;text-align:center">沒看到你的東西？<a href="report.html">建立協尋單</a>，有相似物品登記時會通知你。</p>
  </div>
  <div id="map-view" hidden></div>
</div>`;

function locOptions() {
  const locs = db.listLocations();
  $('#loc').innerHTML = `<option value="">全部保管點</option>` + locs.map((l) => `<option value="${l.id}" ${l.id === state.locationId ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
}

function filtered() {
  const q = state.q.trim().toLowerCase();
  return db.listItems({ statuses: VISIBLE }).filter((it) => {
    if (state.category && it.category !== state.category) return false;
    if (state.color && it.color !== state.color) return false;
    if (state.locationId && it.locationId !== state.locationId) return false;
    if (q) {
      const hay = [it.publicDesc, it.category, it.color + '色', it.color, it.foundPlace, ...(it.keywords || [])].join(' ').toLowerCase();
      const terms = q.split(/\s+/).filter(Boolean);
      // 「黑色水壺」這類連寫也能搜到：逐字檢查
      if (!terms.every((t) => hay.includes(t) || [...t].every((ch) => hay.includes(ch)))) return false;
    }
    return true;
  });
}

function renderList() {
  const locs = db.listLocations({ includeInactive: true });
  const locName = (id) => locs.find((l) => l.id === id)?.name || '';
  const items = filtered();
  $('#count').textContent = `共 ${items.length} 件`;
  $('#grid').innerHTML = items.length
    ? `<div class="item-grid">${items
        .map(
          (it) => `<article class="item-card" data-item="${it.id}">
        <div style="position:relative">${thumbHtml(it)}<span class="tag">${it.status === 'pending' ? '待收件' : it.status === 'claiming' ? '認領中' : timeAgo(it.foundAt)}</span></div>
        <div class="item-card__body">
          <span class="item-card__title">${esc(it.publicDesc)}</span>
          <span class="item-card__meta">${esc(it.category)} · ${esc(it.color)}色 · ${esc(it.foundPlace)}</span>
          <span class="item-card__meta">${new Date(it.foundAt).toLocaleDateString('zh-TW')} 拾獲</span>
          <span class="item-card__loc">${esc(locName(it.locationId))}</span>
        </div></article>`
        )
        .join('')}</div>`
    : `<div class="empty card">${icon('search', 32)}<b>沒有符合的物品</b>換個關鍵字或清除篩選試試</div>`;
}

function renderMap() {
  const locs = db.listLocations();
  const items = db.listItems({ statuses: VISIBLE });
  $('#map-view').innerHTML = `
    <div class="map-wrap">
      <img src="assets/campus-map.svg" alt="校園地圖，標示各保管點位置">
      ${locs
        .map((l) => {
          const n = items.filter((i) => i.locationId === l.id).length;
          return `<button type="button" class="map-pin" style="left:${l.mapX}%;top:${l.mapY}%" data-loc="${l.id}" aria-label="${esc(l.name)}，${n} 件，${esc(l.openHours)}">
            <span class="map-pin__dot"><b>${n}</b></span><span class="map-pin__label">${esc(l.name)}</span></button>`;
        })
        .join('')}
    </div>
    <div class="loc-list">
      ${locs
        .map(
          (l) => `<button type="button" class="loc-box card" data-loc="${l.id}" style="cursor:pointer;border:1px solid var(--line)">
          ${icon('building', 22)}<span><b>${esc(l.name)}</b><small>${esc(l.building)} · ${esc(l.openHours)}</small><small>${items.filter((i) => i.locationId === l.id).length} 件失物</small></span></button>`
        )
        .join('')}
    </div>`;
}

function setView(v) {
  state.view = v;
  $$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  $('#list-view').hidden = v !== 'list';
  $('#map-view').hidden = v !== 'map';
  v === 'list' ? renderList() : renderMap();
}

main.addEventListener('click', (e) => {
  const v = e.target.closest('[data-view]');
  if (v) return setView(v.dataset.view);
  const cat = e.target.closest('[data-cat]');
  if (cat) {
    state.category = cat.dataset.cat;
    $$('[data-cat]').forEach((b) => b.setAttribute('aria-pressed', String(b === cat)));
    return renderList();
  }
  const loc = e.target.closest('[data-loc]');
  if (loc) {
    state.locationId = loc.dataset.loc;
    locOptions();
    setView('list');
  }
});
$('#q').addEventListener('input', (e) => {
  state.q = e.target.value;
  renderList();
});
$('#color').addEventListener('change', (e) => {
  state.color = e.target.value;
  renderList();
});
$('#loc').addEventListener('change', (e) => {
  state.locationId = e.target.value;
  renderList();
});

locOptions();
renderList();
db.onChange(['items', 'locations'], () => (state.view === 'list' ? renderList() : renderMap()));
