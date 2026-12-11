// P5 建立協尋單
import { mountShell } from '../ui/shell.js';
import { db, ai } from '../services/index.js';
import { matchForNewReport } from '../core/sync.js';
import { icon } from '../ui/icons.js';
import { esc, toast, errorMessage, $, $$ } from '../ui/helpers.js';
import { loadImageFromFile, compressPhoto } from '../core/image.js';
import { CATEGORIES, COLORS } from '../config.js';

const ctx = await mountShell({ active: 'matches', requireAuth: true });
const main = $('#app');
const DAY = 86400000;
const WHEN = [
  { key: 'today', label: '今天', offset: 0 },
  { key: 'yesterday', label: '昨天', offset: 1 },
  { key: 'days', label: '2–3 天前', offset: 2 },
  { key: 'earlier', label: '更早', offset: 7 },
];
const state = { tags: null, aiFailed: false, parsing: false, when: 'today', photo: '' };
let timer;

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function tagPreview() {
  if (state.parsing) return `<span class="hint"><span class="spinner" style="width:14px;height:14px;border-width:2px"></span>AI 解析中…</span>`;
  if (state.aiFailed) return `<span class="hint" style="color:var(--accent-700)">${icon('x', 14)}AI 暫時無法解析，請在下方手動選擇類別與顏色</span>`;
  if (!state.tags) return `<span class="hint">${icon('sparkle', 14)}輸入描述後，AI 會自動整理成標籤</span>`;
  const t = state.tags;
  return `<span class="hint">${icon('sparkle', 14)}AI 理解為</span>
    <span class="chip chip--accent">${esc(t.category)}</span>
    <span class="chip chip--accent">${esc(t.color)}色</span>
    ${t.keywords.map((k) => `<span class="chip chip--accent">${esc(k)}</span>`).join('')}`;
}

function render() {
  main.innerHTML = `<div class="page page--narrow">
    <div class="page-head">
      <a class="icon-btn" href="index.html" aria-label="返回首頁">${icon('back', 20)}</a>
      <div class="page-head__text"><h1>建立協尋單</h1><p>描述越具體，配對越準確</p></div>
    </div>
    <form id="report-form" class="stack" novalidate>
      <section class="card stack">
        <div class="field">
          <label for="r-text">你掉了什麼？ *</label>
          <textarea id="r-text" class="textarea" maxlength="200" placeholder="例如：黑色保溫瓶，瓶身貼了一張橘色貓咪貼紙，大概 500 ml" required></textarea>
        </div>
        <div class="chips" id="tag-preview" aria-live="polite">${tagPreview()}</div>
        <div class="field" id="manual-tags" ${state.aiFailed || state.tags ? '' : 'hidden'}>
          <span class="field__label">類別與顏色（可修正）</span>
          <div class="grid-2">
            <select id="r-category" class="select" aria-label="類別"><option value="">請選擇類別</option>${CATEGORIES.map((c) => `<option>${c}</option>`).join('')}</select>
            <select id="r-color" class="select" aria-label="顏色"><option value="">請選擇顏色</option>${COLORS.map((c) => `<option>${c}</option>`).join('')}</select>
          </div>
        </div>
        <label class="loc-box" style="cursor:pointer;border:1.5px dashed #c9d6d2;background:#fff">
          ${icon('image', 22)}<span style="flex:1"><b id="photo-label">上傳舊照片（選填）</b><small>有照片可以幫 AI 判斷顏色</small></span>
          <input type="file" id="r-photo" accept="image/*" class="sr-only">
        </label>
      </section>
      <section class="card stack">
        <div class="field"><span class="field__label">大約什麼時候遺失？ *</span>
          <div class="segmented" role="group" aria-label="遺失時間">${WHEN.map((w) => `<button type="button" data-when="${w.key}" aria-pressed="${w.key === state.when}">${w.label}</button>`).join('')}</div>
        </div>
        <div class="field"><label for="r-place">可能掉在哪裡？</label><div class="input-icon">${icon('pin', 18)}<input id="r-place" class="input" placeholder="例如：工程館、二樓教室附近"></div></div>
      </section>
      <p class="notice notice--info">${icon('bell', 18)}<span>配對到相似物品時，會在右上角鈴鐺通知你。</span></p>
      <p class="field-error" id="r-error" hidden></p>
      <div class="sticky-cta"><button type="submit" class="btn btn--primary btn--lg btn--block" id="r-submit">${icon('sparkle', 18)}開始比對</button></div>
    </form>
  </div>`;
  bind();
}

function refreshPreview() {
  $('#tag-preview').innerHTML = tagPreview();
  $('#manual-tags').hidden = !(state.aiFailed || state.tags);
  if (state.tags) {
    $('#r-category').value = state.tags.category;
    $('#r-color').value = state.tags.color;
  }
}

async function parse() {
  const text = $('#r-text').value.trim();
  if (text.length < 2) {
    state.tags = null;
    state.aiFailed = false;
    return refreshPreview();
  }
  state.parsing = true;
  refreshPreview();
  try {
    state.tags = await ai.parseText(text);
    if (state.photoColor && state.tags.color === '其他') state.tags.color = state.photoColor;
    state.aiFailed = false;
  } catch {
    state.tags = null;
    state.aiFailed = true;
  }
  state.parsing = false;
  refreshPreview();
}

function bind() {
  $('#r-text').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(parse, 700);
  });
  $$('[data-when]').forEach((b) =>
    b.addEventListener('click', () => {
      state.when = b.dataset.when;
      $$('[data-when]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    })
  );
  $('#r-photo').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const img = await loadImageFromFile(file);
      state.photo = compressPhoto(img);
      $('#photo-label').textContent = `已選擇：${file.name}`;
      const r = await ai.analyzePhoto(state.photo, file.name);
      state.photoColor = r.color;
      if (state.tags && state.tags.color === '其他') {
        state.tags.color = r.color;
        refreshPreview();
      }
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  });
  $('#report-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#r-error');
    const text = $('#r-text').value.trim();
    if (text.length < 2) {
      err.textContent = '請描述你遺失的物品';
      err.hidden = false;
      return;
    }
    const btn = $('#r-submit');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner" style="width:18px;height:18px;border-color:rgba(255,255,255,.3);border-top-color:#fff"></span>比對中…';
    if (!state.tags && !state.aiFailed) await parse();
    const category = $('#r-category').value;
    const color = $('#r-color').value;
    if (!category || !color) {
      err.textContent = '請選擇類別與顏色';
      err.hidden = false;
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkle', 18)}開始比對`;
      return;
    }
    try {
      const offset = WHEN.find((w) => w.key === state.when).offset;
      const report = await db.createReport({
        text,
        category,
        color,
        brand: state.tags?.brand || '',
        keywords: state.tags?.keywords || ai.extractKeywords(text),
        lostDate: startOfToday() - offset * DAY,
        lostPlace: $('#r-place').value.trim(),
      });
      await matchForNewReport(report);
      location.href = `matches.html?report=${report.id}`;
    } catch (e2) {
      err.textContent = errorMessage(e2);
      err.hidden = false;
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkle', 18)}開始比對`;
    }
  });
}

if (ctx) render();
