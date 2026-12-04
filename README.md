# 拾回 ReFind — 前端（模擬服務版）

依「拾回 ReFind 最終系統規格書 v2.0」完成的前端：純 HTML、CSS、JavaScript（ES Modules），不使用框架。
本階段**不串接 Firebase 與外部 AI**，登入、資料庫與 AI 都以模擬服務運作，但介面與流程完整可操作。

## 執行方式

ES Modules 不能用 `file://` 直接開啟，請用本機伺服器：

```bash
cd refind
python -m http.server 8765        # 或 VS Code 的 Live Server
# 瀏覽器開啟 http://localhost:8765
```

部署到 GitHub Pages 時直接推上 `main` 分支根目錄即可。

## 示範帳號（模擬 Google 登入）

| 帳號 | 角色 | 用途 |
| --- | --- | --- |
| 陳同學 chen@example.edu | 一般使用者 | 協尋、認領 |
| 林同學 lin@example.edu | 一般使用者 | 已有一張協尋單與待審核認領 |
| 王同學 wang@example.edu | 一般使用者 | 拍照登記 |
| 工程館系辦 張助理 eng-office@example.edu | 保管點人員（工程館系辦） | 收件、審核、掃碼 |
| 圖書館 李館員 library@example.edu | 保管點人員（圖書館櫃台） | 收件、審核、掃碼 |
| 學務處 系統管理員 admin@example.edu | 系統管理員 | 保管點與角色管理 |

也可以在登入視窗輸入任何 Email，系統會建立新的一般使用者。

- 登入狀態每個分頁各自獨立：可以開兩個分頁，一邊用「王同學」登記、一邊用「陳同學」等通知。
- 資料存在瀏覽器 localStorage，所有分頁共用。登入視窗下方的「重設示範資料」可恢復初始狀態。

## 頁面（規格書 §5）

| 編號 | 頁面 | 檔案 |
| --- | --- | --- |
| P1 | 首頁 | index.html |
| P2／P3 | 拍照登記／登記完成 | register.html（#done） |
| P4 | 失物牆（含 F10 保管點地圖） | wall.html |
| P5 | 建立協尋單 | report.html |
| P6 | 配對結果 | matches.html |
| P7 | 認領與領取券（含我的認領） | claim.html |
| P8 | 通知中心 | 各頁右上角鈴鐺 |
| P9／P10 | 保管點後台／系統管理 | admin.html（#roles） |

## 程式結構：介面、邏輯、資料存取分離

```text
js/
├─ config.js              設定與業務規則（門檻、天數、類別、顏色）
├─ services/
│  ├─ index.js            服務入口：頁面只從這裡取得 auth、db、ai
│  └─ mock/               模擬實作（之後換成 Firebase 實作）
│     ├─ mockAuth.js      ⇢ Firebase Authentication（Google 登入）
│     ├─ mockDb.js        ⇢ Cloud Firestore（含安全規則檢查）
│     ├─ mockAi.js        ⇢ Firebase AI Logic（Gemini）
│     ├─ mockStore.js     模擬 Firestore 的 localStorage 儲存
│     └─ seed.js          示範資料
├─ core/                  與資料來源無關的邏輯，串接後照樣使用
│  ├─ match.js            配對計分（§8）
│  ├─ image.js            照片壓縮、模糊縮圖（§9）
│  └─ sync.js             新物品配對、站內通知、協尋單結案
├─ ui/                    共用介面：外框、導覽、通知中心、圖示
└─ pages/                 各頁面邏輯（只呼叫 services 與 core）
```

### 串接 Firebase 的步驟

1. 在 `js/services/` 新增 `firebaseAuth.js`、`firebaseDb.js`、`firebaseAi.js`，**函式名稱與參數和 mock 版相同**。
2. 在 `js/services/index.js` 依 `CONFIG.USE_MOCK` 切換實作，並在 `config.js` 填入 `FIREBASE_CONFIG`。
3. 把 `mockDb.js` 裡每個函式開頭的權限檢查，搬成 `firestore.rules`（規格書 §6）。
4. `onChange()` 改用 Firestore 的 `onSnapshot` 即時監聽。

需要實作的介面：

- **auth**：`currentUser()`、`onAuthStateChanged(cb)`、`signInWithGoogle()`、`signOut()`
- **ai**：`analyzePhoto(photo, fileName)`、`parseText(text)`；回傳格式同規格書 §8 的 JSON
- **db**：`ensureUser`、`getMyProfile`、`updateUser`、`findUserByEmail`、`listStaff`、`listLocations`、`getLocation`、`saveLocation`、`listItems`、`getItem`、`createItem`、`setItemStatus`、`getItemSecret`、`getClaimQuestion`、`createReport`、`listMyReports`、`getReport`、`closeReport`、`saveMatch`、`listMatchesForReport`、`listMyMatches`、`submitClaim`、`getMyClaimForItem`、`getClaim`、`listMyClaims`、`listClaimsForLocation`、`reviewClaim`、`lookupQr`、`redeemQr`、`createNotification`、`listMyNotifications`、`markNotificationRead`、`markAllNotificationsRead`、`onChange`

## 模擬服務說明

- **模擬 AI**：照片的顏色由畫面主色判斷，類別由檔名判斷（例如 `bottle.jpg` → 水壺），判斷不出來時為「其他」，使用者可以修改。協尋文字用詞庫解析類別、顏色與關鍵字。
- **AI 失敗**：瀏覽器離線，或在 `config.js` 把 `MOCK_AI_FAIL` 設為 `true`，就能測試「改手動填寫」（T4）。
- **QR code**：使用 `qrcode-generator` 產生、`html5-qrcode` 掃描。兩個套件放在 `js/vendor/`，離線也能用。後台另有「上傳 QR 圖片」，以及測試用的「貼上 QR 內容」。

## 實作補充（不改變需求）

- `claims` 多存了 `claimantName` 與 `locationId`：保管點人員依安全規則讀不到 `users`，也無法跨集合查詢，所以把這兩個欄位冗餘存在認領單上。
- 物品狀態在**核准認領時**才改成 `claiming`，因為一般使用者依規則不能修改 `items`。
- 新物品登記後的配對，在協尋單擁有者的瀏覽器裡執行（監聽 items 變更）。這樣每個人只寫自己的 `matches` 與 `notifications`，符合安全規則，也不需要 Cloud Functions。

## 測試

`tests/acceptance.py` 依規格書 §10 自動執行 T1–T16，需要 Python Playwright：

```bash
pip install playwright && playwright install chromium
python -m http.server 8765 &      # 在專案根目錄
python tests/acceptance.py
```

最近一次結果：**16／16 通過，無 JavaScript 錯誤。**
