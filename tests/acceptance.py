"""拾回 ReFind 自動驗收測試：依最終系統規格書 §10 T1–T16 逐條執行。
使用模擬服務（localStorage 設 refind-force-mock=1），不會寫入真的 Firebase。"""
import json, os, sys, time
from playwright.sync_api import sync_playwright, expect

B = 'http://localhost:8765/'
IMG = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'black-bottle.png')
results = []
errors = []


def record(tid, ok, note=''):
    results.append((tid, ok, note))
    print(('PASS ' if ok else 'FAIL ') + tid + (' — ' + note if note else ''), flush=True)


def watch(page):
    page.on('pageerror', lambda e: errors.append(f'{page.url}: {e}'))
    page.on('console', lambda m: m.type == 'error' and errors.append(f'{page.url}: {m.text}'))


def login(page, email):
    page.locator('dialog.mock-login').wait_for()
    page.locator(f'dialog .account[data-email="{email}"]').click()


def login_from_header(page, email, url):
    page.goto(B + url)
    page.locator('#signin-btn').click()
    login(page, email)
    page.wait_for_load_state('load')
    page.wait_for_timeout(500)


def db_get(page, col):
    return page.evaluate(f"JSON.parse(localStorage.getItem('refind-mock-db-v2:{col}'))")


def svc(page, js):
    """在頁面中呼叫服務層，回傳結果或錯誤代碼"""
    return page.evaluate(
        """async (code) => { const m = await import('/js/services/index.js');
           try { const fn = new Function('db', 'return (' + code + ')'); const r = fn(m.db); return {ok: true, r: JSON.parse(JSON.stringify(r ?? null))}; }
           catch (e) { return {ok: false, code: e.code || null, msg: e.message}; } }""",
        js,
    )


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={'width': 390, 'height': 844})
    a = ctx.new_page()
    watch(a)
    a.goto(B + 'index.html')
    a.evaluate("localStorage.clear(); sessionStorage.clear(); localStorage.setItem('refind-force-mock', '1')")
    a.goto(B + 'index.html')
    a.wait_for_timeout(1200)

    # T1 未登入點「我撿到東西」→ 登入 → 回到登記頁，users 建立 role=user
    a.get_by_role('link', name='我撿到東西').click()
    a.locator('dialog.mock-login').wait_for()
    a.fill('#mock-other-email', 'newbie@example.edu')
    a.locator('dialog form button[type=submit]').click()
    a.wait_for_url('**/register.html')
    a.wait_for_timeout(600)
    users = db_get(a, 'users')
    nb = [u for u in users.values() if u['email'] == 'newbie@example.edu']
    record('T1', a.url.endswith('register.html') and nb and nb[0]['role'] == 'user', f"url={a.url.split('/')[-1]}, role={nb[0]['role'] if nb else None}")

    # T2 一般使用者把自己的 role 改成 admin → 被拒
    r = svc(a, "db.updateUser('u_newbie_example_edu', {role: 'admin'})")
    record('T2', (not r['ok']) and r['code'] == 'permission-denied', str(r))

    # T7 一般使用者讀 itemSecrets → 被拒
    r = svc(a, "db.getItemSecret('it_bottle')")
    record('T7', (not r['ok']) and r['code'] == 'permission-denied', str(r))

    # 換成陳同學（遺失者）
    a.evaluate("sessionStorage.clear()")
    login_from_header(a, 'chen@example.edu', 'index.html')

    # T9 建立協尋單 → 配對結果出現黑色保溫瓶 ≥ 60 分並顯示理由
    a.goto(B + 'report.html')
    a.fill('#r-text', '黑色保溫瓶，瓶身有貓咪貼紙')
    a.fill('#r-place', '工程館')
    a.wait_for_timeout(1800)
    a.locator('#r-submit').click()
    a.wait_for_url('**/matches.html?report=*')
    a.wait_for_timeout(600)
    top = a.locator('.match-top')
    ok = top.count() == 1 and '黑色保溫瓶' in top.inner_text()
    score = int(a.locator('.score-ring b').inner_text().rstrip('%')) if ok else 0
    reasons = a.locator('.match-top .reasons').inner_text() if ok else ''
    record('T9', ok and score >= 60 and '顏色相符' in reasons, f'score={score}, reasons={reasons.replace(chr(10), " ")}')
    a.goto(B + 'index.html')
    a.wait_for_timeout(500)
    unread_before = sum(1 for n in db_get(a, 'notifications').values() if n['uid'] == 'u_chen' and not n['read'])

    # T3 / T5 另一分頁：王同學拍照登記黑色水壺
    b = ctx.new_page()
    watch(b)
    b.goto(B + 'index.html')
    b.evaluate("sessionStorage.clear()")
    login_from_header(b, 'wang@example.edu', 'register.html')
    t0 = time.time()
    b.set_input_files('#photo-input', IMG)
    b.locator('#f-category').wait_for(timeout=12000)
    b.wait_for_function("document.querySelector('#f-category') && !document.querySelector('.analyzing')", timeout=12000)
    elapsed = time.time() - t0
    cat, col = b.input_value('#f-category'), b.input_value('#f-color')
    record('T3', cat == '水壺' and col == '黑' and elapsed < 10, f'category={cat}, color={col}, {elapsed:.1f}s')
    # 第 2 步：填地點、選保管點；第 3 步：送出
    b.fill('#f-place', '工程館 E2-104 教室')
    b.select_option('#f-loc', 'loc_eng')
    n_items_before = len(db_get(b, 'items'))
    b.locator('#submit-btn').click()
    b.wait_for_url('**/register.html#done')
    items = db_get(b, 'items')
    secrets = db_get(b, 'itemSecrets')
    new = [i for i in items.values() if i['createdBy'] == 'u_wang' and i['createdAt'] > (time.time() - 60) * 1000]
    record('T5', len(items) == n_items_before + 1 and new and new[0]['status'] == 'pending' and new[0]['id'] in secrets and b.locator('.done').count() == 1,
           f"3 步：拍照 → 填地點與保管點 → 送出；status={new[0]['status'] if new else None}")
    new_item_id = new[0]['id'] if new else None

    # T10 遺失者分頁 1 分鐘內鈴鐺出現未讀，點擊可到配對結果
    a.bring_to_front()
    try:
        a.wait_for_function(f"(() => {{ const d = document.querySelector('#bell-dot'); return d && !d.hidden && Number(d.textContent) > {unread_before}; }})()", timeout=60000)
        a.locator('#bell-btn').click()
        a.locator('#notif-list a.is-unread').first.click()
        a.wait_for_url('**/matches.html?report=*')
        record('T10', True, f'鈴鐺未讀 {unread_before} → {a.evaluate("1")} 則以上，點擊進入配對結果')
    except Exception as e:
        record('T10', False, str(e)[:120])

    # T4 AI 失敗（離線）→ 改手動填寫仍可送出
    b.goto(B + 'register.html')
    ctx.set_offline(True)
    b.set_input_files('#photo-input', IMG)
    b.locator('.notice--warn').wait_for(timeout=12000)
    b.select_option('#f-category', '水壺')
    b.select_option('#f-color', '藍')
    b.fill('#f-place', '圖書館')
    b.select_option('#f-loc', 'loc_lib')
    b.locator('#submit-btn').click()
    b.wait_for_url('**/register.html#done')
    ctx.set_offline(False)
    record('T4', True, '離線時顯示「AI 暫時無法使用」，手動填寫後成功送出')

    # T6 學生證不顯示照片
    b.goto(B + 'wall.html')
    b.wait_for_timeout(600)
    card = b.locator('.item-card', has_text='學生證')
    record('T6', card.count() == 1 and card.locator('img').count() == 0 and '證件不顯示照片' in card.inner_text(), '')

    # T8 篩選水壺
    b.locator('[data-cat="水壺"]').click()
    b.wait_for_timeout(300)
    metas = b.locator('.item-card__meta').all_inner_texts()
    cats = [m.split(' · ')[0] for m in metas if ' · ' in m]
    imgs = b.locator('.item-card img').count()
    record('T8', len(cats) > 0 and all(c == '水壺' for c in cats) and imgs == len(cats), f'{len(cats)} 件皆為水壺，縮圖 {imgs} 張（模糊版）')

    # T12 陳同學認領 → 工程館 staff 核准 → 看到 QR 與 7 天期限
    a.goto(B + 'matches.html')
    a.wait_for_timeout(500)
    a.get_by_role('link', name='這是我的，開始認領').click()
    a.wait_for_url('**/claim.html?item=*')
    claimed_item = a.url.split('item=')[1].split('&')[0]
    a.fill('#c-answer', '瓶身有一張橘色貓咪貼紙')
    a.get_by_role('button', name='送出認領').click()
    a.wait_for_url('**/claim.html?id=*')
    claim_id = a.url.split('id=')[1]

    s = ctx.new_page()
    watch(s)
    s.goto(B + 'index.html')
    s.evaluate("sessionStorage.clear()")
    login_from_header(s, 'eng-office@example.edu', 'admin.html#review')
    s.goto(B + 'admin.html#review')
    s.wait_for_timeout(600)
    review = s.locator(f'[data-claim="{claim_id}"]')
    compare_ok = '橘色貓咪貼紙' in review.inner_text()
    review.get_by_role('button', name='核准，發送領取券').click()
    s.wait_for_timeout(400)
    a.bring_to_front()
    a.wait_for_timeout(800)
    a.reload()
    a.wait_for_timeout(600)
    has_qr = a.locator('#qr svg').count() == 1
    exp_text = a.locator('.kv').inner_text() if a.locator('.kv').count() else ''
    record('T12', compare_ok and has_qr and '剩 7 天' in exp_text, f'審核畫面並列回答與隱藏特徵；QR={has_qr}；{exp_text.split(chr(10))[5] if exp_text else ""}')

    # T13 staff 掃碼 → 顯示物品與申請人 → 核銷
    claim = db_get(s, 'claims')[claim_id]
    payload = json.dumps({'c': claim_id, 't': claim['qrToken']})
    s.bring_to_front()
    s.goto(B + 'admin.html#scan')
    s.wait_for_timeout(500)
    s.locator('details summary').click()
    s.fill('#qr-text', payload)
    s.locator('#qr-manual button').click()
    s.wait_for_timeout(300)
    shown = s.locator('#scan-result').inner_text()
    s.get_by_role('button', name='確認發還（核銷）').click()
    s.wait_for_timeout(300)
    c2 = db_get(s, 'claims')[claim_id]
    it2 = db_get(s, 'items')[claimed_item]
    record('T13', '陳同學' in shown and c2['status'] == 'redeemed' and it2['status'] == 'returned', f"claim={c2['status']}, item={it2['status']}")

    # T14 同一張再掃一次
    s.locator('[data-scan-reset]').click()
    s.locator('details summary').click()
    s.fill('#qr-text', payload)
    s.locator('#qr-manual button').click()
    s.wait_for_timeout(300)
    txt = s.locator('#scan-result').inner_text()
    c3 = db_get(s, 'claims')[claim_id]
    record('T14', '此領取券已使用' in txt and c3['redeemedAt'] == c2['redeemedAt'], '顯示「此領取券已使用」，資料不變')

    # T11 staff 確認收件，看不到其他保管點的物品
    s.goto(B + 'admin.html#pending')
    s.wait_for_timeout(500)
    pending_names = s.locator('.review b').all_inner_texts()
    s.locator('[data-receive]').first.click()
    s.wait_for_timeout(300)
    st = {i['id']: i['status'] for i in db_get(s, 'items').values()}
    s.goto(B + 'admin.html#stock')
    s.wait_for_timeout(400)
    stock_txt = s.locator('#view').inner_text()
    other = any(x in stock_txt for x in ['藍色摺疊傘', '綠色運動外套', '鑰匙一串'])
    r = svc(s, "db.setItemStatus('it_umbrella', 'stored')")
    record('T11', st.get('it_earbuds') == 'stored' and not other and not r['ok'], f'確認收件後 status={st.get("it_earbuds")}；他館物品不可見、不可改')

    # T15 同一物品被退回 3 次 → 停用
    l = ctx.new_page()
    watch(l)
    l.goto(B + 'index.html')
    l.evaluate("sessionStorage.clear()")
    login_from_header(l, 'lin@example.edu', 'index.html')
    adm = ctx.new_page()
    watch(adm)
    adm.goto(B + 'index.html')
    adm.evaluate("sessionStorage.clear()")
    login_from_header(adm, 'admin@example.edu', 'index.html')
    for i in range(3):
        r1 = svc(l, f"db.submitClaim({{itemId: 'it_keys', answer: '猜測答案 {i}'}})")
        r2 = svc(adm, "db.reviewClaim('it_keys_u_lin', false)")
    r4 = svc(l, "db.submitClaim({itemId: 'it_keys', answer: '再試一次'})")
    l.goto(B + 'claim.html?id=it_keys_u_lin')
    l.wait_for_timeout(500)
    locked_btn = l.get_by_role('button', name='認領已鎖定，請洽 大門警衛室')
    record('T15', (not r4['ok']) and locked_btn.count() == 1 and locked_btn.is_disabled(), r4.get('msg', ''))

    # T16 admin 指派王同學為工程館系辦 staff
    adm.goto(B + 'admin.html#roles')
    adm.wait_for_timeout(500)
    adm.fill('#find-email', 'wang@example.edu')
    adm.locator('#find-user button').click()
    adm.select_option('#role-select', 'staff')
    adm.select_option('#role-loc', 'loc_eng')
    adm.locator('#role-form button').click()
    adm.wait_for_timeout(300)
    b.bring_to_front()
    b.goto(B + 'admin.html#stock')
    b.wait_for_timeout(600)
    side = b.locator('.sidebar').inner_text()
    stock_b = b.locator('#view').inner_text()
    record('T16', '工程館系辦' in side and '黑色工程計算機' in stock_b and '藍色摺疊傘' not in stock_b, '重新整理後可進入後台，只看到工程館系辦物品')

    browser.close()

print('\n==== 結果 ====')
passed = sum(1 for r in results if r[1])
print(f'{passed}/{len(results)} 通過')
print('JS 錯誤：', errors or '無')
sys.exit(0 if passed == len(results) and not errors else 1)
