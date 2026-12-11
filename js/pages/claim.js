// P7 認領驗證與領取券（含「我的認領」清單）
import { mountShell } from '../ui/shell.js';
import { db } from '../services/index.js';
import { icon } from '../ui/icons.js';
import { esc, thumbHtml, toast, errorMessage, fmtDateTime, daysLeft, param, $ } from '../ui/helpers.js';
import { CONFIG, CLAIM_STATUS } from '../config.js';

const ctx = await mountShell({ active: 'claim', requireAuth: true });
const main = $('#app');

const loc = (id) => db.getLocation(id) || {};
// 領取編號：由認領單 id 算出 6 碼（方便口頭核對）
const shortCode = (c) => {
  let h = 0;
  for (const ch of c.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 'RF-' + h.toString(36).toUpperCase().padStart(6, '0').slice(-6);
};

function qrSvg(text) {
  if (typeof window.qrcode !== 'function') return `<p class="muted small">QR 產生器載入失敗</p>`;
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true, alt: '領取 QR code' });
}

function claimStateBadge(c) {
  if (c.status === 'approved' && Date.now() > c.qrExpireAt) return `<span class="badge badge--danger">已過期</span>`;
  const cls = { pending: 'neutral', approved: 'ok', rejected: 'danger', redeemed: 'muted' }[c.status];
  return `<span class="badge badge--${cls}">${CLAIM_STATUS[c.status]}</span>`;
}

function itemHead(item) {
  const l = loc(item.locationId);
  return `<div class="row" style="align-items:center;gap:12px">${thumbHtml(item, { size: 'sm' })}
    <div style="flex:1;min-width:0"><b style="font-size:16px">${esc(item.publicDesc)}</b><div class="muted small">${esc(l.name || '')} · ${esc(l.openHours || '')}</div></div></div>`;
}

function progress(c) {
  const done1 = true;
  const done2 = ['approved', 'redeemed'].includes(c.status);
  const done3 = c.status === 'redeemed';
  return `<ol class="progress" aria-label="認領進度">
    <li class="${done1 ? 'is-done' : ''}">${done1 ? '✓ ' : ''}特徵驗證</li>
    <li class="${done2 ? 'is-done' : ''}">${done2 ? '✓ ' : ''}保管點審核</li>
    <li class="${done3 ? 'is-done' : ''}">${done3 ? '✓ ' : ''}現場領取</li></ol>`;
}

function answerForm(item, reportId, retry) {
  const question = db.getClaimQuestion(item.id);
  return `<form id="claim-form" class="card stack">
    <h2 style="margin:0">${retry ? '重新回答特徵問題' : '回答特徵問題'}</h2>
    <p class="question">${esc(question)}</p>
    <div class="field"><label for="c-answer">你的回答 *</label>
      <textarea id="c-answer" class="textarea" maxlength="120" placeholder="越具體越好，例如顏色、位置、內容物" required></textarea></div>
    <p class="hint">${icon('shield', 14)}保管點人員會對照登記時的隱藏特徵審核</p>
    <p class="field-error" id="c-error" hidden></p>
    <button type="submit" class="btn btn--primary btn--lg btn--block">送出認領</button>
    <input type="hidden" id="c-report" value="${esc(reportId || '')}">
  </form>`;
}

function bindAnswer(itemId) {
  $('#claim-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#c-error');
    try {
      const c = await db.submitClaim({ itemId, reportId: $('#c-report').value || null, answer: $('#c-answer').value });
      toast('已送出，等待保管點審核', 'ok');
      location.href = `claim.html?id=${c.id}`;
    } catch (e2) {
      err.textContent = errorMessage(e2);
      err.hidden = false;
    }
  });
}

function renderList() {
  const claims = db.listMyClaims();
  main.innerHTML = `<div class="page page--narrow">
    <div class="page-head"><div class="page-head__text"><h1>我的認領</h1><p>認領進度與領取券</p></div></div>
    ${
      claims.length
        ? `<div class="stack">${claims
            .map((c) => {
              const item = db.getItem(c.itemId);
              if (!item) return '';
              return `<a class="claim-row" href="claim.html?id=${c.id}">${thumbHtml(item, { size: 'sm' })}
                <span style="flex:1;min-width:0"><b>${esc(item.publicDesc)}</b><span class="muted small" style="display:block">${esc(loc(item.locationId).name || '')} · ${fmtDateTime(c.updatedAt || c.createdAt)}</span></span>
                ${claimStateBadge(c)}${icon('chevron', 18)}</a>`;
            })
            .join('')}</div>`
        : `<div class="empty card">${icon('box', 32)}<b>還沒有認領紀錄</b>在配對結果按「這是我的」即可開始認領
            <div style="margin-top:16px"><a class="btn btn--primary" href="matches.html">查看我的協尋</a></div></div>`
    }</div>`;
}

function renderNew(itemId, reportId) {
  const item = db.getItem(itemId);
  if (!item) {
    main.innerHTML = `<div class="page page--narrow"><div class="empty card"><b>找不到這件物品</b><a href="matches.html">回到配對結果</a></div></div>`;
    return;
  }
  const existing = db.getMyClaimForItem(itemId);
  if (existing && existing.status !== 'rejected') {
    location.replace(`claim.html?id=${existing.id}`);
    return;
  }
  if (existing) return renderClaim(existing.id);
  const available = ['stored', 'pending'].includes(item.status);
  main.innerHTML = `<div class="page page--narrow">
    <div class="page-head"><a class="icon-btn" href="javascript:history.back()" aria-label="返回">${icon('back', 20)}</a>
      <div class="page-head__text"><h1>認領物品</h1><p>回答問題後由保管點審核，約 1 個工作天內完成</p></div></div>
    <div class="stack">
      <section class="card">${itemHead(item)}</section>
      ${available ? answerForm(item, reportId, false) : `<div class="notice notice--warn">${icon('x', 18)}<span>這件物品已被其他人認領或已發還。</span></div>`}
    </div></div>`;
  bindAnswer(itemId);
}

function renderClaim(id) {
  let c;
  try {
    c = db.getClaim(id);
  } catch (e) {
    main.innerHTML = `<div class="page page--narrow"><div class="empty card"><b>${esc(errorMessage(e))}</b></div></div>`;
    return;
  }
  if (!c) {
    main.innerHTML = `<div class="page page--narrow"><div class="empty card"><b>找不到這張認領單</b><a href="claim.html">回到我的認領</a></div></div>`;
    return;
  }
  const item = db.getItem(c.itemId);
  const l = loc(c.locationId);
  const expired = c.status === 'approved' && Date.now() > c.qrExpireAt;
  let body = '';

  if (c.status === 'pending') {
    body = `<section class="card stack">
      <div class="notice notice--info">${icon('clock', 18)}<span>已送出，等待 <b>${esc(l.name || '')}</b> 審核。結果會在鈴鐺通知你。</span></div>
      <div><span class="muted small">你的回答</span><p style="margin-top:4px;font-weight:600">${esc(c.answer)}</p></div></section>`;
  } else if (c.status === 'rejected') {
    const left = CONFIG.MAX_REJECTS - c.rejectCount;
    body = `<div class="notice notice--danger" role="alert">${icon('x', 18)}<span>認領未通過（已退回 ${c.rejectCount} 次）。${left > 0 ? `還可以再回答 ${left} 次。` : '已達上限，請攜帶證明直接洽保管點。'}</span></div>
      ${left > 0 && ['stored', 'pending'].includes(item.status) ? answerForm(item, c.reportId, true) : `<button class="btn btn--ghost btn--block" disabled>認領已鎖定，請洽 ${esc(l.name || '保管點')}</button>`}`;
  } else if (c.status === 'approved' && !expired) {
    const payload = JSON.stringify({ c: c.id, t: c.qrToken });
    const dl = daysLeft(c.qrExpireAt);
    body = `<article class="ticket">
      <div style="padding:20px 20px 14px" class="row">${thumbHtml(item, { size: 'sm' })}
        <div style="flex:1;min-width:0"><b style="font-size:17px">${esc(item.publicDesc)}</b><div class="muted small">領取編號 ${shortCode(c)}</div></div>
        <span class="badge badge--ok">可領取</span></div>
      <div class="ticket__qr"><div id="qr">${qrSvg(payload)}</div></div>
      <p style="text-align:center;margin:0 24px 18px;font-size:14px;color:var(--ink-2)">到保管點出示此 QR code 與<b style="color:var(--ink)">學生證</b>即可領回</p>
      <div class="ticket__cut"><span></span></div>
      <dl class="kv">
        <div><dt>領取地點</dt><dd>${esc(l.name || '')}</dd></div>
        <div><dt>開放時間</dt><dd>${esc(l.openHours || '')}</dd></div>
        <div><dt>有效期限</dt><dd style="color:var(--accent)">${new Date(c.qrExpireAt).toLocaleDateString('zh-TW')} 前 · 剩 ${dl} 天</dd></div>
        <div><dt>使用次數</dt><dd>一次性</dd></div>
      </dl></article>`;
  } else if (expired) {
    body = `<div class="notice notice--danger" role="alert">${icon('clock', 18)}<span>領取券已於 ${new Date(c.qrExpireAt).toLocaleDateString('zh-TW')} 過期，請直接洽 ${esc(l.name || '保管點')}。</span></div>`;
  } else if (c.status === 'redeemed') {
    body = `<section class="card done">
      <span class="done__icon">${icon('check', 32)}</span><h2 style="font-size:20px">已領回，恭喜找回！</h2>
      <p class="muted">${fmtDateTime(c.redeemedAt)} 於 ${esc(l.name || '')} 領取</p></section>`;
  }

  main.innerHTML = `<div class="page page--narrow">
    <div class="page-head"><a class="icon-btn" href="claim.html" aria-label="回到我的認領">${icon('back', 20)}</a>
      <div class="page-head__text"><h1>認領進度</h1><p>${esc(item?.publicDesc || '')}</p></div>${claimStateBadge(c)}</div>
    ${progress(c)}
    <div class="stack">${c.status === 'approved' && !expired ? '' : `<section class="card">${itemHead(item)}</section>`}${body}</div>
  </div>`;
  bindAnswer(c.itemId);
}

function render() {
  const id = param('id');
  const item = param('item');
  if (id) return renderClaim(id);
  if (item) return renderNew(item, param('report'));
  return renderList();
}

if (ctx) {
  render();
  db.onChange(['claims'], () => {
    // 審核結果即時更新（輸入中則不重繪）
    if (!document.activeElement?.matches('textarea')) render();
  });
}
