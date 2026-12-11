// P6 配對結果（我的協尋）
import { mountShell } from '../ui/shell.js';
import { db } from '../services/index.js';
import { icon } from '../ui/icons.js';
import { esc, thumbHtml, timeAgo, fmtDate, param, $ } from '../ui/helpers.js';
import { CONFIG } from '../config.js';

const ctx = await mountShell({ active: 'matches', requireAuth: true });
const main = $('#app');
let currentId = param('report');

function claimButton(item, reportId, big) {
  const mine = db.getMyClaimForItem(item.id);
  const cls = big ? 'btn btn--accent btn--lg btn--block' : 'btn btn--ghost btn--sm';
  if (mine && mine.status !== 'rejected') return `<a class="${big ? 'btn btn--primary btn--lg btn--block' : 'btn btn--ghost btn--sm'}" href="claim.html?id=${mine.id}">查看認領進度</a>`;
  if (mine && mine.rejectCount >= CONFIG.MAX_REJECTS) return `<button class="${cls}" disabled>已鎖定，請洽保管點</button>`;
  if (!['stored', 'pending'].includes(item.status)) return `<button class="${cls}" disabled>已被認領</button>`;
  return `<a class="${cls}" href="claim.html?item=${item.id}&report=${reportId}">${big ? '這是我的，開始認領' : '這是我的'}</a>`;
}

function render() {
  const reports = db.listMyReports();
  if (!reports.length) {
    main.innerHTML = `<div class="page page--narrow"><div class="page-head"><div class="page-head__text"><h1>我的協尋</h1></div></div>
      <div class="empty card">${icon('search', 32)}<b>還沒有協尋單</b>建立協尋單後，系統會自動幫你比對失物
        <div style="margin-top:16px"><a class="btn btn--primary" href="report.html">建立協尋單</a></div></div></div>`;
    return;
  }
  if (!currentId || !reports.some((r) => r.id === currentId)) currentId = reports[0].id;
  const report = reports.find((r) => r.id === currentId);
  const locs = db.listLocations({ includeInactive: true });
  const loc = (id) => locs.find((l) => l.id === id);
  const matches = db
    .listMatchesForReport(report.id)
    .map((m) => ({ ...m, item: db.getItem(m.itemId) }))
    .filter((m) => m.item && m.item.status !== 'expired')
    .slice(0, CONFIG.MATCH_TOP_N);
  const [top, ...rest] = matches;

  main.innerHTML = `<div class="page page--narrow">
    <div class="page-head">
      <div class="page-head__text"><h1>配對結果</h1><p>${report.status === 'open' ? '協尋中' : '已結案'} · ${esc(report.text)}</p></div>
      <a class="btn btn--ghost btn--sm" href="report.html">${icon('plus', 16)}新協尋單</a>
    </div>
    ${
      reports.length > 1
        ? `<div class="report-pick pills" role="group" aria-label="切換協尋單" style="margin-bottom:14px">${reports
            .map((r) => `<button type="button" class="pill" data-report="${r.id}" aria-pressed="${r.id === report.id}">${esc(r.category)} · ${fmtDate(r.createdAt)}${r.status === 'closed' ? '（已結案）' : ''}</button>`)
            .join('')}</div>`
        : ''
    }
    ${
      top
        ? `<p class="hint" style="margin-bottom:12px">${icon('sparkle', 16)}AI 找到 <b style="color:var(--ink)">${matches.length} 件</b>候選（相似度 ${CONFIG.MATCH_THRESHOLD}% 以上），依相似度排序</p>
      <article class="match-top">
        <div style="position:relative">${thumbHtml(top.item, { size: 'lg' })}
          <span class="match-top__flag">最可能是你的</span>
          <span class="score-ring"><b>${top.score}%</b><small>相似度</small></span>
        </div>
        <div style="padding:16px" class="stack">
          <div><h2 style="font-size:19px;margin:0">${esc(top.item.publicDesc)}</h2>
            <p class="muted small" style="margin-top:6px">${esc(top.item.foundPlace)} · ${timeAgo(top.item.foundAt)}拾獲</p></div>
          <div class="reasons" style="margin-top:0">${top.reasons.map((r) => `<span>✓ ${esc(r)}</span>`).join('')}</div>
          <div class="loc-box">${icon('building', 20)}<span><b>${esc(loc(top.item.locationId)?.name || '')}</b>${({ pending: ' 待收件', stored: ' 保管中', claiming: ' 認領審核中', returned: ' 已發還', expired: ' 已逾期' })[top.item.status] || ''}<small>${esc(loc(top.item.locationId)?.openHours || '')}</small></span></div>
          ${claimButton(top.item, report.id, true)}
        </div>
      </article>
      ${
        rest.length
          ? `<div class="section-head"><h2>其他候選</h2></div><div class="card" style="padding:0 14px">${rest
              .map(
                (m) => `<div class="match-row">${thumbHtml(m.item, { size: 'sm' })}
              <div class="match-row__text"><b>${esc(m.item.publicDesc)}</b><div class="muted small">${esc(m.item.foundPlace)} · ${timeAgo(m.item.foundAt)}</div></div>
              <span class="match-row__score">${m.score}%</span>${claimButton(m.item, report.id, false)}</div>`
              )
              .join('')}</div>`
          : ''
      }`
        : `<div class="empty card">${icon('search', 32)}<b>目前沒有相似的物品</b>有新的相似物品登記時，會立即在鈴鐺通知你</div>`
    }
    ${report.status === 'open' ? `<p class="notice notice--info" style="margin-top:16px">${icon('bell', 18)}<span>不是這些？有新的相似物品登記時會立即通知你。</span></p>` : ''}
  </div>`;
}

if (ctx) {
  render();
  main.addEventListener('click', (e) => {
    const b = e.target.closest('[data-report]');
    if (b) {
      currentId = b.dataset.report;
      history.replaceState(null, '', `matches.html?report=${currentId}`);
      render();
    }
  });
  db.onChange(['matches', 'items', 'claims', 'reports'], render);
}
