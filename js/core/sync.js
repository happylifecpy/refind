// 背景同步（在登入使用者自己的瀏覽器執行，符合安全規則：只寫自己的 matches 與 notifications）
// 1. 新物品登記時，比對自己 open 的協尋單（規格書 §8 觸發時機②），新配對發站內通知
// 2. 已領回的協尋單自動結案
// 3. 領取券 2 天內到期時提醒一次（qr_expiring）
import { db, auth } from '../services/index.js';
import { rankMatches } from './match.js';
import { CONFIG } from '../config.js';

const DAY = 86400000;
let running = false;
let again = false; // 執行中又有新變更時，結束後再跑一次

// 協尋單建立時：比對近 30 天、狀態為 stored 的同類別物品（觸發時機①）
export async function matchForNewReport(report) {
  const since = Date.now() - CONFIG.MATCH_LOOKBACK_DAYS * DAY;
  const candidates = db.listItems({ statuses: ['stored'] }).filter((i) => i.foundAt >= since);
  const ranked = rankMatches(report, candidates);
  for (const m of ranked) await db.saveMatch({ reportId: report.id, itemId: m.item.id, score: m.score, reasons: m.reasons });
  if (ranked.length) {
    await db.createNotification({
      uid: report.ownerUid,
      type: 'match',
      title: `找到 ${ranked.length} 件可能是你的物品，最高相似度 ${ranked[0].score}%`,
      link: `matches.html?report=${report.id}`,
    });
  }
  return ranked;
}

export async function syncForCurrentUser() {
  const user = auth.currentUser();
  if (!user) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    const reports = db.listMyReports();
    const claims = db.listMyClaims();

    // 已領回 → 協尋單結案
    for (const c of claims.filter((x) => x.status === 'redeemed' && x.reportId)) {
      const r = reports.find((x) => x.id === c.reportId);
      if (r && r.status === 'open') await db.closeReport(r.id);
    }

    // 新登記的物品（待收件或在庫）比對 open 協尋單
    const since = Date.now() - CONFIG.MATCH_LOOKBACK_DAYS * DAY;
    const items = db.listItems({ statuses: ['pending', 'stored'] }).filter((i) => i.foundAt >= since);
    for (const report of db.listMyReports().filter((r) => r.status === 'open')) {
      const fresh = items.filter((i) => i.createdAt > report.createdAt || i.status === 'stored');
      for (const m of rankMatches(report, fresh)) {
        const isNew = await db.saveMatch({ reportId: report.id, itemId: m.item.id, score: m.score, reasons: m.reasons });
        if (isNew) {
          await db.createNotification({
            uid: user.uid,
            type: 'match',
            title: `新配對：${m.item.publicDesc}（相似度 ${m.score}%）`,
            link: `matches.html?report=${report.id}`,
          });
        }
      }
    }

    // 領取券即將到期
    const notes = db.listMyNotifications();
    for (const c of claims.filter((x) => x.status === 'approved' && x.qrExpireAt - Date.now() < 2 * DAY && x.qrExpireAt > Date.now())) {
      const link = `claim.html?id=${c.id}`;
      if (!notes.some((n) => n.type === 'qr_expiring' && n.link === link)) {
        await db.createNotification({ uid: user.uid, type: 'qr_expiring', title: '你的領取券將在 2 天內到期，請盡快到保管點領取', link });
      }
    }
  } catch (e) {
    console.error('[sync]', e);
  } finally {
    running = false;
    if (again) {
      again = false;
      setTimeout(syncForCurrentUser, 0);
    }
  }
}

// 監聽物品與認領變更（模擬 Firestore 即時監聽）
export function startSync() {
  syncForCurrentUser();
  db.onChange(['items', 'claims'], () => setTimeout(syncForCurrentUser, 0));
  auth.onAuthStateChanged(() => setTimeout(syncForCurrentUser, 0));
}
