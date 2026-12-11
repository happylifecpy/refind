// 模擬資料（示範帳號、保管點、物品、認領單）。日期以「現在」為基準，示範資料永遠是新的。
import { store } from './mockStore.js';
import { CATEGORY_TINT, categorySvg } from '../../ui/icons.js';
import { loadImage, compressPhoto, blurredThumb } from '../../core/image.js';
import { CONFIG, DEFAULT_CLAIM_QUESTION, DOCUMENT_CATEGORY } from '../../config.js';

export const DEMO_ACCOUNTS = [
  { uid: 'u_chen', email: 'chen@example.edu', displayName: '陳同學', role: 'user', roleLabel: '一般使用者' },
  { uid: 'u_lin', email: 'lin@example.edu', displayName: '林同學', role: 'user', roleLabel: '一般使用者' },
  { uid: 'u_wang', email: 'wang@example.edu', displayName: '王同學', role: 'user', roleLabel: '一般使用者' },
  { uid: 's_eng', email: 'eng-office@example.edu', displayName: '工程館系辦 張助理', role: 'staff', locationId: 'loc_eng', roleLabel: '保管點人員（工程館系辦）' },
  { uid: 's_lib', email: 'library@example.edu', displayName: '圖書館 李館員', role: 'staff', locationId: 'loc_lib', roleLabel: '保管點人員（圖書館櫃台）' },
  { uid: 'a_admin', email: 'admin@example.edu', displayName: '學務處 系統管理員', role: 'admin', roleLabel: '系統管理員' },
];

export const LOCATIONS = [
  { id: 'loc_eng', name: '工程館系辦', building: '工程館', openHours: '平日 9:00–17:00', mapX: 68, mapY: 32 },
  { id: 'loc_lib', name: '圖書館櫃台', building: '圖書館', openHours: '每日 8:00–22:00', mapX: 42, mapY: 46 },
  { id: 'loc_sac', name: '學生活動中心服務台', building: '學生活動中心', openHours: '平日 10:00–20:00', mapX: 24, mapY: 62 },
  { id: 'loc_sport', name: '體育館管理室', building: '體育館', openHours: '每日 7:00–21:00', mapX: 78, mapY: 70 },
  { id: 'loc_dorm', name: '宿舍服務中心', building: '宿舍區', openHours: '每日 8:00–23:00', mapX: 16, mapY: 24 },
  { id: 'loc_gate', name: '大門警衛室', building: '大門', openHours: '24 小時', mapX: 50, mapY: 88 },
];

const COLOR_HEX = { 黑: '#1E2725', 白: '#9AA5A1', 灰: '#5E6866', 紅: '#B42318', 橘: '#C2410C', 黃: '#A16207', 綠: '#2F6B45', 藍: '#2F5D7C', 紫: '#5B3F8C', 其他: '#36504A' };

const DAY = 86400000;
const now = () => Date.now();

const ITEMS = [
  { id: 'it_bottle', category: '水壺', color: '黑', brand: '', publicDesc: '黑色保溫瓶，約 500 ml', keywords: ['保溫瓶', '不鏽鋼', '貼紙'], hidden: ['瓶身有橘色貓咪貼紙'], foundPlace: '工程館 E2-104 教室', loc: 'loc_eng', status: 'stored', ago: 0.1, by: 'u_wang' },
  { id: 'it_umbrella', category: '雨傘', color: '藍', brand: '', publicDesc: '藍色摺疊傘', keywords: ['摺疊傘', '吊飾'], hidden: ['傘柄有小熊吊飾'], foundPlace: '圖書館 2F 自習區', loc: 'loc_lib', status: 'stored', ago: 0.5, by: 'u_chen' },
  { id: 'it_card', category: '證件', color: '其他', brand: '', publicDesc: '學生證一張', keywords: ['學生證'], hidden: ['姓名首字為「黃」'], foundPlace: '學生活動中心一樓', loc: 'loc_sac', status: 'stored', ago: 1, by: 'u_wang' },
  { id: 'it_earbuds', category: '3C 配件', color: '白', brand: '', publicDesc: '白色無線耳機（含充電盒）', keywords: ['耳機', '充電盒', '無線'], hidden: ['充電盒背面有刮痕'], foundPlace: '工程館 E2-104 教室', loc: 'loc_eng', status: 'pending', ago: 0.2, by: 'u_wang' },
  { id: 'it_keys', category: '鑰匙', color: '黃', brand: '', publicDesc: '鑰匙一串，附黃色鑰匙圈', keywords: ['鑰匙圈', '鑰匙'], hidden: ['共有 3 把鑰匙'], foundPlace: '學餐門口', loc: 'loc_gate', status: 'stored', ago: 2, by: 'u_chen' },
  { id: 'it_jacket', category: '衣物', color: '綠', brand: '', publicDesc: '綠色運動外套', keywords: ['外套', '運動'], hidden: ['口袋裡有一張發票'], foundPlace: '體育館看台', loc: 'loc_sport', status: 'stored', ago: 3, by: 'u_lin' },
  { id: 'it_hoodie', category: '衣物', color: '灰', brand: '', publicDesc: '灰色帽 T，M 號', keywords: ['帽T', '連帽'], hidden: ['袖口有藍色墨水痕'], foundPlace: '工程館一樓走廊', loc: 'loc_eng', status: 'stored', ago: 25, by: 'u_chen' },
  { id: 'it_calc', category: '文具書籍', color: '黑', brand: '', publicDesc: '黑色工程計算機', keywords: ['計算機', '工程'], hidden: ['背面貼著名字貼紙'], foundPlace: '工程館 E2-201', loc: 'loc_eng', status: 'stored', ago: 28, by: 'u_wang' },
  { id: 'it_oldumb', category: '雨傘', color: '黑', brand: '', publicDesc: '黑色長柄傘', keywords: ['長柄傘'], hidden: ['傘骨有一根歪掉'], foundPlace: '工程館門口', loc: 'loc_eng', status: 'returned', ago: 6, by: 'u_lin' },
];

async function renderPhoto(category, color) {
  const [bg] = CATEGORY_TINT[category] || CATEGORY_TINT['其他'];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><rect width="600" height="600" fill="${bg}"/><g transform="translate(150 150) scale(12.5)">${categorySvg(category, 24, COLOR_HEX[color] || '#36504A', 1.6).replace(/<svg[^>]*>|<\/svg>/g, '')}</g></svg>`;
  const img = await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  return { photo: compressPhoto(img), thumb: blurredThumb(img) };
}

export async function buildSeedDb() {
  const db = { users: {}, locations: {}, items: {}, itemSecrets: {}, reports: {}, matches: {}, claims: {}, notifications: {} };
  const t = now();
  DEMO_ACCOUNTS.forEach((a) => {
    db.users[a.uid] = { id: a.uid, email: a.email, displayName: a.displayName, role: a.role, locationId: a.locationId || null, createdAt: t - 40 * DAY };
  });
  LOCATIONS.forEach((l) => (db.locations[l.id] = { ...l, active: true }));
  for (const it of ITEMS) {
    const foundAt = t - it.ago * DAY;
    const isDocument = it.category === DOCUMENT_CATEGORY;
    const { photo, thumb } = await renderPhoto(it.category, it.color);
    db.items[it.id] = {
      id: it.id,
      category: it.category,
      color: it.color,
      brand: it.brand,
      publicDesc: it.publicDesc,
      keywords: it.keywords,
      foundPlace: it.foundPlace,
      foundAt,
      locationId: it.loc,
      isDocument,
      thumb: isDocument ? '' : thumb,
      status: it.status,
      expireAt: foundAt + (isDocument ? CONFIG.KEEP_DAYS_DOCUMENT : CONFIG.KEEP_DAYS_NORMAL) * DAY,
      createdBy: it.by,
      createdAt: foundAt,
    };
    db.itemSecrets[it.id] = { id: it.id, photo, hiddenFeatures: it.hidden, claimQuestion: DEFAULT_CLAIM_QUESTION };
  }
  db.reports.rp_lin = {
    id: 'rp_lin', ownerUid: 'u_lin', text: '藍色摺疊傘，傘柄掛了一個小熊吊飾', category: '雨傘', color: '藍', brand: '',
    keywords: ['摺疊傘', '吊飾'], lostDate: t - 1 * DAY, lostPlace: '圖書館', status: 'open', createdAt: t - 0.4 * DAY,
  };
  db.matches.rp_lin_it_umbrella = { id: 'rp_lin_it_umbrella', reportId: 'rp_lin', itemId: 'it_umbrella', ownerUid: 'u_lin', score: 95, reasons: ['類別相符', '顏色相符', '關鍵字相符', '時間吻合'], createdAt: t - 0.4 * DAY };
  db.claims.it_umbrella_u_lin = {
    id: 'it_umbrella_u_lin', itemId: 'it_umbrella', reportId: 'rp_lin', claimantUid: 'u_lin', claimantName: '林同學', locationId: 'loc_lib',
    answer: '傘柄掛了一個小熊吊飾', status: 'pending', rejectCount: 0, qrToken: null, qrExpireAt: null,
    reviewedBy: null, redeemedBy: null, redeemedAt: null, createdAt: t - 0.3 * DAY, updatedAt: t - 0.3 * DAY,
  };
  db.claims.it_oldumb_u_chen = {
    id: 'it_oldumb_u_chen', itemId: 'it_oldumb', reportId: null, claimantUid: 'u_chen', claimantName: '陳同學', locationId: 'loc_eng',
    answer: '有一根傘骨歪掉', status: 'redeemed', rejectCount: 0, qrToken: 'used', qrExpireAt: t - 1 * DAY,
    reviewedBy: 's_eng', redeemedBy: 's_eng', redeemedAt: t - 4 * DAY, createdAt: t - 5 * DAY, updatedAt: t - 4 * DAY,
  };
  return db;
}

export async function resetDemoData() {
  store.reset(await buildSeedDb());
}

export async function ensureSeeded() {
  if (store.isEmpty()) await resetDemoData();
}
