// 共用顯示工具
import { categorySvg, CATEGORY_TINT, icon } from './icons.js';
import { ITEM_STATUS } from '../config.js';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function fmtDate(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function timeAgo(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return '剛剛';
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小時前`;
  const d = Math.floor(s / 86400);
  return d === 1 ? '昨天' : `${d} 天前`;
}

export function daysLeft(ts) {
  return Math.ceil((ts - Date.now()) / 86400000);
}

export function param(name) {
  return new URLSearchParams(location.search).get(name);
}

// 公開縮圖：證件類一律不顯示圖片（規格書 F2）
export function thumbHtml(item, { size = 'md' } = {}) {
  const [bg, fg] = CATEGORY_TINT[item.category] || CATEGORY_TINT['其他'];
  if (item.isDocument) {
    return `<div class="thumb thumb--${size} thumb--doc" style="--tint:${bg};--ink:${fg}">${icon('lock', 26)}<span>證件不顯示照片</span></div>`;
  }
  if (item.thumb) {
    return `<div class="thumb thumb--${size}" style="--tint:${bg}"><img src="${item.thumb}" alt="${esc(item.publicDesc)}（模糊縮圖）"></div>`;
  }
  return `<div class="thumb thumb--${size}" style="--tint:${bg};color:${fg}">${categorySvg(item.category, 44)}</div>`;
}

export function statusBadge(status) {
  const cls = { pending: 'neutral', stored: 'ok', claiming: 'warn', returned: 'muted', expired: 'muted' }[status] || 'neutral';
  return `<span class="badge badge--${cls}">${ITEM_STATUS[status] || status}</span>`;
}

let toastTimer;
export function toast(msg, type = 'info') {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.className = `toast toast--${type} is-show`;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-show'), 3200);
}

export function errorMessage(e) {
  if (e?.code === 'permission-denied') return e.message;
  return e?.message || '發生錯誤，請稍後再試';
}
