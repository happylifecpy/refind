// P2 拍照登記 ＋ P3 登記完成
import { mountShell } from '../ui/shell.js';
import { db, ai } from '../services/index.js';
import { icon } from '../ui/icons.js';
import { esc, toast, errorMessage, $ } from '../ui/helpers.js';
import { loadImageFromFile, compressPhoto, blurredThumb } from '../core/image.js';
import { CATEGORIES, COLORS, DOCUMENT_CATEGORY } from '../config.js';

const ctx = await mountShell({ active: 'register', requireAuth: true });
const main = $('#app');

const state = {
  step: 'pick', // pick | analyzing | form | done
  photo: '',
  thumb: '',
  fileName: '',
  aiOk: false,
  aiError: '',
  fields: { category: '', color: '', brand: '', publicDesc: '', keywords: [], hiddenFeatures: [], foundPlace: '', locationId: '' },
  saved: null,
};

const locations = () => db.listLocations();

function stepsBar(n) {
  return `<div class="steps" aria-label="步驟 ${n} / 3">${[1, 2, 3].map((i) => `<span class="${i <= n ? 'is-on' : ''}"></span>`).join('')}</div>`;
}

function head(title, sub) {
  return `<div class="page-head">
    <a class="icon-btn" href="index.html" aria-label="返回首頁">${icon('back', 20)}</a>
    <div class="page-head__text"><h1>${title}</h1><p>${sub}</p></div></div>`;
}

function renderPick() {
  main.innerHTML = `<div class="page page--narrow">
    ${head('拍照登記', '步驟 1 / 3 · 拍下撿到的物品')}
    ${stepsBar(1)}
    <label class="dropzone" id="dropzone">
      <span class="dropzone__icon">${icon('camera', 30)}</span>
      <b style="font-size:17px">拍照或選擇照片</b>
      <span class="muted small">AI 會自動辨識類別與顏色，你只需要確認</span>
      <input type="file" id="photo-input" accept="image/*" capture="environment" aria-label="拍照或選擇照片">
    </label>
    <p class="hint" style="margin-top:14px">${icon('shield', 16)}公開頁面只會顯示模糊縮圖，原圖僅保管點人員可見</p>
  </div>`;
  const input = $('#photo-input');
  input.addEventListener('change', () => input.files[0] && handleFile(input.files[0]));
  const dz = $('#dropzone');
  dz.addEventListener('dragover', (e) => {
    e.preventDefault();
    dz.classList.add('is-drag');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('is-drag'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('is-drag');
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
}

async function handleFile(file) {
  try {
    const img = await loadImageFromFile(file);
    state.photo = compressPhoto(img);
    state.thumb = blurredThumb(img);
    state.fileName = file.name;
  } catch (e) {
    toast(errorMessage(e), 'error');
    return;
  }
  state.step = 'analyzing';
  render();
  try {
    const r = await ai.analyzePhoto(state.photo, state.fileName);
    state.aiOk = true;
    state.aiError = '';
    Object.assign(state.fields, {
      category: r.category,
      color: r.color,
      brand: r.brand || '',
      publicDesc: r.publicDesc || '',
      keywords: r.keywords || [],
      hiddenFeatures: r.hiddenFeatures || [],
    });
  } catch (e) {
    state.aiOk = false;
    state.aiError = e.message;
  }
  state.step = 'form';
  render();
}

function options(list, selected, placeholder) {
  return `<option value="" ${selected ? '' : 'selected'} disabled>${placeholder}</option>` + list.map((v) => `<option ${v === selected ? 'selected' : ''}>${esc(v)}</option>`).join('');
}

function renderForm() {
  const f = state.fields;
  const analyzing = state.step === 'analyzing';
  const locs = locations();
  main.innerHTML = `<div class="page">
    ${head('拍照登記', analyzing ? '步驟 2 / 3 · AI 辨識中' : '步驟 2 / 3 · 確認 AI 辨識結果')}
    ${stepsBar(2)}
    <div class="two-col">
      <div class="stack">
        <div class="preview">
          <img src="${state.photo}" alt="你拍的照片">
          ${
            analyzing
              ? `<div class="analyzing"><span class="spinner"></span>AI 辨識中…</div>`
              : state.aiOk
                ? `<span class="preview__badge">${icon('check', 14)}AI 辨識完成</span>`
                : `<span class="preview__badge is-warn">${icon('x', 14)}改為手動填寫</span>`
          }
          <button type="button" class="preview__retake" id="retake">重拍</button>
        </div>
        ${
          !analyzing && !state.aiOk
            ? `<div class="notice notice--warn" role="alert">${icon('x', 18)}<span>AI 暫時無法使用（${esc(state.aiError)}），請手動填寫，仍可正常送出。</span></div>`
            : ''
        }
      </div>
      <form id="item-form" class="stack" novalidate ${analyzing ? 'inert' : ''}>
        <section class="card stack">
          <div class="row"><h2 style="margin:0">${state.aiOk ? 'AI 已自動填好' : '物品資訊'}</h2><span class="spacer"></span><span class="muted small">都可以修改</span></div>
          <div class="grid-2">
            <div class="field"><label for="f-category">類別 *</label><select id="f-category" class="select" required>${options(CATEGORIES, f.category, '請選擇')}</select></div>
            <div class="field"><label for="f-color">顏色 *</label><select id="f-color" class="select" required>${options(COLORS, f.color, '請選擇')}</select></div>
          </div>
          <div class="field"><label for="f-brand">品牌（選填）</label><input id="f-brand" class="input" value="${esc(f.brand)}" placeholder="看不出來可留空"></div>
          <div class="field"><label for="f-desc">公開描述</label><input id="f-desc" class="input" value="${esc(f.publicDesc)}" maxlength="40" placeholder="例如：黑色保溫瓶，約 500 ml"><span class="hint">會顯示在失物牆，請勿寫出可證明失主身分的細節</span></div>
          <div class="field">
            <span class="secret-label">${icon('lock', 14)}隱藏特徵 · 不公開，只用於認領驗證</span>
            <div class="chips" id="hidden-chips">${f.hiddenFeatures.map((h, i) => `<span class="chip">${esc(h)}<button type="button" data-del="${i}" aria-label="刪除 ${esc(h)}">${icon('x', 14)}</button></span>`).join('') || '<span class="muted small">尚未新增</span>'}</div>
            <div class="add-chip"><input id="f-hidden" class="input" placeholder="例如：瓶身有橘色貓咪貼紙" aria-label="新增隱藏特徵"><button type="button" class="btn btn--ghost btn--sm" id="add-hidden">${icon('plus', 16)}新增</button></div>
          </div>
        </section>
        <section class="card stack">
          <div class="field"><label for="f-place">撿到的地點 *</label><div class="input-icon">${icon('pin', 18)}<input id="f-place" class="input" value="${esc(f.foundPlace)}" placeholder="例如：工程館 E2-104 教室" required></div></div>
          <div class="field"><label for="f-loc">交到哪個保管點 *</label><select id="f-loc" class="select" required>
            <option value="" ${f.locationId ? '' : 'selected'} disabled>請選擇保管點</option>
            ${locs.map((l) => `<option value="${l.id}" ${l.id === f.locationId ? 'selected' : ''}>${esc(l.name)} · ${esc(l.openHours)}</option>`).join('')}
          </select></div>
          ${f.category === DOCUMENT_CATEGORY ? `<div class="notice notice--info">${icon('shield', 18)}<span>證件類物品不會在失物牆顯示任何照片，建議交到大門警衛室或學務處。</span></div>` : ''}
          <p class="field-error" id="form-error" hidden></p>
        </section>
        <div class="sticky-cta"><button type="submit" class="btn btn--primary btn--lg btn--block" id="submit-btn">送出登記</button></div>
      </form>
    </div>
  </div>`;

  $('#retake').addEventListener('click', () => {
    state.step = 'pick';
    render();
  });
  if (analyzing) return;
  const form = $('#item-form');
  const sync = () => {
    f.category = $('#f-category').value;
    f.color = $('#f-color').value;
    f.brand = $('#f-brand').value.trim();
    f.publicDesc = $('#f-desc').value.trim();
    f.foundPlace = $('#f-place').value.trim();
    f.locationId = $('#f-loc').value;
  };
  $('#f-category').addEventListener('change', () => {
    sync();
    render();
  });
  const addHidden = () => {
    const v = $('#f-hidden').value.trim();
    if (!v) return;
    sync();
    f.hiddenFeatures.push(v);
    render();
    $('#f-hidden').focus();
  };
  $('#add-hidden').addEventListener('click', addHidden);
  $('#f-hidden').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addHidden();
    }
  });
  $('#hidden-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    sync();
    f.hiddenFeatures.splice(Number(b.dataset.del), 1);
    render();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    sync();
    const err = $('#form-error');
    const missing = [];
    if (!f.category) missing.push('類別');
    if (!f.color) missing.push('顏色');
    if (!f.foundPlace) missing.push('撿到的地點');
    if (!f.locationId) missing.push('保管點');
    if (missing.length) {
      err.textContent = `請填寫：${missing.join('、')}`;
      err.hidden = false;
      err.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const btn = $('#submit-btn');
    btn.disabled = true;
    btn.textContent = '送出中…';
    try {
      const desc = f.publicDesc || `${f.color === '其他' ? '' : f.color + '色'}${f.category}`;
      const keywords = Array.from(new Set([...(f.keywords || []), ...ai.extractKeywords(desc)]));
      state.saved = await db.createItem(
        { category: f.category, color: f.color, brand: f.brand, publicDesc: desc, keywords, foundPlace: f.foundPlace, locationId: f.locationId, thumb: state.thumb },
        { photo: state.photo, hiddenFeatures: f.hiddenFeatures }
      );
      location.hash = 'done';
    } catch (e2) {
      err.textContent = errorMessage(e2);
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = '送出登記';
    }
  });
}

function renderDone() {
  const it = state.saved;
  const loc = it && db.getLocation(it.locationId);
  main.innerHTML = `<div class="page page--narrow">
    ${stepsBar(3)}
    <section class="card card--lg done">
      <span class="done__icon">${icon('check', 36)}</span>
      <h1>登記完成，謝謝你！</h1>
      <p class="muted">請把物品交到下列保管點，保管點人員確認收件後就會出現在失物牆。</p>
      ${
        loc
          ? `<div class="loc-box">${icon('building', 22)}<span><b>${esc(loc.name)}</b><small>${esc(loc.building)} · ${esc(loc.openHours)}</small></span></div>`
          : ''
      }
      <div class="row row--wrap" style="justify-content:center;margin-top:6px">
        <a class="btn btn--primary" href="index.html">返回首頁</a>
        <a class="btn btn--ghost" href="register.html">再登記一件</a>
      </div>
    </section>
  </div>`;
}

function render() {
  if (location.hash === '#done' && state.saved) return renderDone();
  if (state.step === 'pick') return renderPick();
  return renderForm();
}

if (ctx) {
  if (location.hash === '#done') history.replaceState(null, '', 'register.html');
  window.addEventListener('hashchange', render);
  render();
}
