// storesales.js — 매장 재고 (판매 엑셀 반영) · 2026-12-22
// · 매장 재고 = 매장 입고 수량(store_inbound_logs) − 판매 수량(store_sales) · 기준 시작일(비우면 전체 기간)부터 계산
// · jipar5 / sunggwan 이 'Songdo_sales trend' 엑셀(Article Number · HFB · Article Name · 12월 6일 … 날짜별 판매)을 올림
//   → 파일에 있는 날짜의 판매를 통째로 새 내용으로 바꿔 넣음 (같은 날짜를 다시 올려도 두 번 빠지지 않음)
// · 창고 재고(B1/B2/B3)는 건드리지 않음
// · 서버: DB설정/35_매장재고_판매반영.sql (store_sales · store_stock_settings · replace_store_sales)
(function () {
  "use strict";
  var MANAGERS = ["jipar5", "sunggwan"];
  var state = { sales: null, start: null, startBy: "", q: "", sort: "low", onlyNeg: false, loading: false, preview: null, err: "" };

  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function me() { try { return (window.currentUser || (typeof currentUser !== "undefined" ? currentUser : "") || "").trim(); } catch (e) { return ""; } }
  function isManager() { return MANAGERS.indexOf(me().toLowerCase()) !== -1; }
  function client() { try { return typeof supabaseClient !== "undefined" ? supabaseClient : null; } catch (e) { return null; } }
  function toast(m, t) { if (typeof showToast === "function") showToast(m, t || "info"); }
  function pad8(v) { var d = String(v == null ? "" : v).replace(/\D/g, ""); return d && d.length <= 8 ? d.padStart(8, "0") : d; }
  function num(v) { if (v == null || v === "") return 0; var n = Number(String(v).replace(/[^\d.\-]/g, "")); return isNaN(n) ? 0 : Math.round(n); }
  function fmt(n) { return Number(n || 0).toLocaleString("ko-KR"); }
  function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function today() { return typeof window.getTodayDateString === "function" ? window.getTodayDateString() : ymd(new Date()); }
  function fmtDay(ds) { if (!ds) return "-"; var p = String(ds).slice(0, 10).split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]); return (+p[1]) + "/" + (+p[2]) + "(" + "일월화수목금토"[d.getDay()] + ")"; }
  function catalogMap() {
    var m = {}, cat = (typeof masterCatalog !== "undefined" && Array.isArray(masterCatalog)) ? masterCatalog : [];
    cat.forEach(function (x) { var k = pad8(x.artNo || x.artno); if (k && !m[k]) m[k] = x; });
    return m;
  }
  function inboundLogs() { try { return (typeof storeInboundLogs !== "undefined" && Array.isArray(storeInboundLogs)) ? storeInboundLogs : []; } catch (e) { return []; } }

  // ---------- 엑셀 읽기 ----------
  // 제목 줄: Article Number | HFB | Article Name | 12월 6일 | 12월 7일 | … | 12월 총 판매(무시)
  function yearFor(month) {
    var t = today().split("-"), y = +t[0], m = +t[1];
    return month > m + 1 ? y - 1 : (month < m - 10 ? y + 1 : y);   // 12월 파일을 1월에 올려도 작년으로
  }
  function dateOfHeader(h) {
    var s = String(h == null ? "" : h).trim();
    if (/총|합계|total|sum/i.test(s)) return null;
    var m = s.match(/^(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (m) return yearFor(+m[1]) + "-" + String(+m[1]).padStart(2, "0") + "-" + String(+m[2]).padStart(2, "0");
    m = s.match(/^(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})/);
    if (m) return m[1] + "-" + String(+m[2]).padStart(2, "0") + "-" + String(+m[3]).padStart(2, "0");
    m = s.match(/^(\d{1,2})[\/.](\d{1,2})$/);
    if (m) return yearFor(+m[1]) + "-" + String(+m[1]).padStart(2, "0") + "-" + String(+m[2]).padStart(2, "0");
    if (typeof h === "number" && h > 40000 && h < 60000) { var d = new Date(Math.round((h - 25569) * 86400000)); return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0"); }
    return null;
  }
  function parse(rows) {
    var hi = -1, artCol = -1;
    for (var r = 0; r < Math.min(rows.length, 15); r++) {
      var row = rows[r] || [];
      for (var c = 0; c < row.length; c++) { if (/article\s*(number|no)|^art\.?\s*no|아티클\s*번호|품번/i.test(String(row[c] || ""))) { hi = r; artCol = c; break; } }
      if (hi !== -1) break;
    }
    if (hi === -1) throw new Error("'Article Number' 제목 칸을 찾지 못했어요.");
    var header = rows[hi], dateCols = [];
    header.forEach(function (h, i) { var d = dateOfHeader(h); if (d) dateCols.push({ i: i, d: d }); });
    if (!dateCols.length) throw new Error("'12월 6일' 같은 날짜 칸을 찾지 못했어요.");
    var byDate = {}, arts = {};
    dateCols.forEach(function (dc) { byDate[dc.d] = {}; });
    for (var k = hi + 1; k < rows.length; k++) {
      var row2 = rows[k] || [], art = pad8(row2[artCol]);
      if (!art || art.length !== 8) continue;
      arts[art] = 1;
      dateCols.forEach(function (dc) {
        var q = num(row2[dc.i]); if (!q) return;
        byDate[dc.d][art] = (byDate[dc.d][art] || 0) + q;
      });
    }
    var dates = Object.keys(byDate).sort();
    return { dates: dates, byDate: byDate, artCount: Object.keys(arts).length,
             totals: dates.map(function (d) { var t = 0, n = 0; Object.keys(byDate[d]).forEach(function (a) { t += byDate[d][a]; n++; }); return { d: d, qty: t, n: n }; }) };
  }
  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (typeof XLSX === "undefined") { reject(new Error("엑셀 기능을 불러오는 중이에요. 잠시 후 다시 해 주세요.")); return; }
      var fr = new FileReader();
      fr.onload = function (e) {
        try {
          var wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
          var best = null;
          wb.SheetNames.forEach(function (n) {   // 'Article Number' 가 있는 시트를 고름
            if (best) return;
            var rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" });
            try { var p = parse(rows); p.sheet = n; best = p; } catch (err) {}
          });
          if (!best) parse(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" }));   // 오류 메시지용
          resolve(best);
        } catch (err) { reject(err); }
      };
      fr.onerror = function () { reject(new Error("파일을 읽지 못했어요.")); };
      fr.readAsArrayBuffer(file);
    });
  }

  // ---------- 서버 ----------
  async function load() {
    var c = client(); if (!c || state.loading) return;
    state.loading = true; state.err = "";
    try {
      var all = [], from = 0;
      for (var p = 0; p < 60; p++) {
        var r = await c.from("store_sales").select("sale_date,artno,qty,uploaded_by,uploaded_at").order("id", { ascending: true }).range(from, from + 999);
        if (r.error) throw r.error;
        all = all.concat(r.data || []);
        if (!r.data || r.data.length < 1000) break;
        from += 1000;
      }
      state.sales = all;
      var s = await c.from("store_stock_settings").select("start_date,updated_by").eq("id", 1).maybeSingle();
      if (!s.error && s.data) { state.start = s.data.start_date ? String(s.data.start_date).slice(0, 10) : null; state.startBy = s.data.updated_by || ""; }
    } catch (e) {
      var msg = String((e && e.message) || e);
      state.err = /store_sales|store_stock_settings|does not exist|schema cache|404/i.test(msg) ? "DB 설정(35_매장재고_판매반영.sql)을 먼저 실행해 주세요." : msg;
      state.sales = state.sales || [];
    } finally { state.loading = false; }
    renderCard(); if (isOpen()) render();
  }
  async function apply() {
    var pv = state.preview; if (!pv || !isManager()) return;
    var sel = pv.totals.filter(function (t) { return pv.pick[t.d]; }).map(function (t) { return t.d; });
    if (!sel.length) { toast("반영할 날짜를 골라 주세요.", "warning"); return; }
    var rows = [];
    sel.forEach(function (d) { Object.keys(pv.byDate[d]).forEach(function (a) { rows.push({ sale_date: d, artno: a, qty: pv.byDate[d][a] }); }); });
    var btn = document.getElementById("ss-apply"); if (btn) { btn.disabled = true; btn.textContent = "반영 중…"; }
    try {
      var r = await client().rpc("replace_store_sales", { p_dates: sel, p_rows: rows });
      if (r.error) throw r.error;
      toast(sel.length + "일치 판매(" + fmt(rows.reduce(function (a, x) { return a + x.qty; }, 0)) + "개)를 매장 재고에 반영했어요.", "success");
      state.preview = null;
      await load();
    } catch (e) {
      var msg = String((e && e.message) || e);
      toast(/replace_store_sales|404|schema cache/i.test(msg) ? "DB 설정(35_매장재고_판매반영.sql)을 먼저 실행해 주세요." : "반영 실패: " + msg, "danger");
      if (btn) { btn.disabled = false; btn.textContent = "매장 재고에 반영"; }
    }
  }
  async function saveStart(v) {
    if (!isManager()) return;
    try {
      var r = await client().from("store_stock_settings").upsert({ id: 1, start_date: v || null, updated_by: me(), updated_at: new Date().toISOString() });
      if (r.error) throw r.error;
      state.start = v || null; state.startBy = me(); toast("기준 시작일을 " + (v ? fmtDay(v) : "처음부터") + "로 바꿨어요.", "success"); render(); renderCard();
    } catch (e) { toast("저장 실패: " + ((e && e.message) || e), "danger"); }
  }

  // ---------- 계산 ----------
  function startDate() { return state.start || null; }   // 비어 있으면 처음부터 (매장 입고·판매 전체)
  function compute() {
    var st = startDate(), cat = catalogMap(), m = {};
    function row(k) { return m[k] || (m[k] = { art: k, inb: 0, sold: 0, lastSale: "", c: cat[k] || null }); }
    inboundLogs().forEach(function (l) {
      if (l.type && l.type !== "매장입고") return;
      var d = String(l.date || "").slice(0, 10); if (st && d < st) return;
      var k = pad8(l.artNo || l.artno); if (!k) return; row(k).inb += Number(l.qty) || 0;
    });
    (state.sales || []).forEach(function (s) {
      var d = String(s.sale_date).slice(0, 10); if (st && d < st) return;
      var k = pad8(s.artno); if (!k) return; var x = row(k); x.sold += Number(s.qty) || 0; if (d > x.lastSale) x.lastSale = d;
    });
    return Object.keys(m).map(function (k) { var x = m[k]; x.stock = x.inb - x.sold; return x; });
  }
  function lastSaleDay() { var mx = ""; (state.sales || []).forEach(function (s) { var d = String(s.sale_date).slice(0, 10); if (d > mx) mx = d; }); return mx; }
  function lastUpload() { var mx = null; (state.sales || []).forEach(function (s) { if (!mx || s.uploaded_at > mx.uploaded_at) mx = s; }); return mx; }

  // ---------- 메뉴 카드 ----------
  function ensureCard() {
    var a = document.getElementById("menu-item-storesales"); if (a) return a;
    var anchor = document.getElementById("menu-item-store-inbound"); if (!anchor || !anchor.parentNode) return null;
    a = document.createElement("a"); a.className = "menu-task"; a.id = "menu-item-storesales";
    a.addEventListener("click", open);
    var after = anchor; while (after.nextElementSibling && after.nextElementSibling.id === "menu-urgent-check") after = after.nextElementSibling;
    after.parentNode.insertBefore(a, after.nextSibling);
    return a;
  }
  function renderCard() {
    var a = ensureCard(); if (!a) return;
    var last = lastSaleDay(), neg = state.sales ? compute().filter(function (x) { return x.stock < 0; }).length : 0;
    a.innerHTML = '<div class="menu-task-icon" style="background:#fdf2f8; color:#be185d;"><i class="fa-solid fa-cash-register"></i></div>' +
      '<div class="menu-task-body"><div class="menu-task-title">매장 재고 <span class="role-badge menu-task-chip ss-chip">판매 반영</span></div>' +
      '<div class="menu-task-sub">' + (state.err ? esc(state.err) : !state.sales ? '불러오는 중…' : last ? '판매 ' + esc(fmtDay(last)) + '까지 반영' + (neg ? ' · <b class="ss-neg-t">마이너스 ' + neg + '개</b>' : '') : (isManager() ? '판매 엑셀을 올려 주세요' : '아직 반영된 판매가 없어요')) + '</div></div>' +
      '<i class="fa-solid fa-chevron-right menu-task-arrow"></i>';
  }

  // ---------- 창 ----------
  function isOpen() { var el = document.getElementById("ss-sheet"); return !!el && el.classList.contains("active"); }
  function ensureSheet() {
    var el = document.getElementById("ss-sheet"); if (el) return el;
    el = document.createElement("div"); el.id = "ss-sheet"; el.className = "tb-sheet-backdrop";
    el.innerHTML = '<div class="tb-sheet ss-sheet" role="dialog" aria-modal="true"><div class="tb-sheet-top"><span class="tb-sheet-step ss-step"><i class="fa-solid fa-cash-register"></i> 매장 재고 · 판매 반영</span>' +
      '<button type="button" class="tb-sheet-close" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div><div class="tb-sheet-scroll" id="ss-body"></div></div>' +
      '<input type="file" id="ss-file" accept=".xlsx,.xls,.csv" hidden>';
    el.addEventListener("click", function (e) {
      if (e.target === el || e.target.closest(".tb-sheet-close")) { close(); return; }
      if (e.target.closest("#ss-upload")) { document.getElementById("ss-file").click(); return; }
      if (e.target.closest("#ss-apply")) { apply(); return; }
      if (e.target.closest("#ss-cancel")) { state.preview = null; render(); return; }
      if (e.target.closest("#ss-xls")) { exportXls(); return; }
      if (e.target.closest("#ss-start-btn")) { var v = document.getElementById("ss-start").value; saveStart(v); return; }
      var sb = e.target.closest(".ss-sort button"); if (sb) { state.sort = sb.dataset.sort; renderList(); syncSort(); return; }
      if (e.target.closest("#ss-neg")) { state.onlyNeg = !state.onlyNeg; renderList(); syncSort(); return; }
    });
    el.addEventListener("change", function (e) {
      if (e.target.id === "ss-file") { var f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) onFile(f); return; }
      if (e.target.classList.contains("ss-pick")) { state.preview.pick[e.target.value] = e.target.checked; renderPreviewSum(); return; }
      if (e.target.id === "ss-pick-all") { var on = e.target.checked; state.preview.totals.forEach(function (t) { state.preview.pick[t.d] = on; }); render(); }
    });
    el.addEventListener("input", function (e) { if (e.target.id === "ss-q") { state.q = e.target.value.trim().toLowerCase(); renderList(); } });
    document.body.appendChild(el);
    return el;
  }
  function open() {
    var el = ensureSheet(); render(); el.classList.add("active"); document.body.classList.add("tb-sheet-open");
    load();
  }
  function close() { var el = document.getElementById("ss-sheet"); if (el) el.classList.remove("active"); document.body.classList.remove("tb-sheet-open"); }
  async function onFile(f) {
    try {
      var p = await readFile(f);
      p.name = f.name; p.pick = {};
      p.totals.forEach(function (t) { p.pick[t.d] = true; });
      state.preview = p; render();
    } catch (e) { toast("엑셀 읽기 실패: " + ((e && e.message) || e), "danger"); }
  }

  function render() {
    var body = document.getElementById("ss-body"); if (!body) return;
    if (state.preview) { body.innerHTML = previewHtml(); renderPreviewSum(); return; }
    var mgr = isManager(), up = lastUpload(), st = startDate();
    body.innerHTML =
      '<div class="ss-help"><b>매장 재고 = 매장 입고 − 판매</b> · ' + (st ? esc(fmtDay(st)) + '부터 계산' : '전체 기간') +
        '<br><small>판매 엑셀은 jipar5, sunggwan 이 올려요. 창고 재고(B1·B2·B3)는 바뀌지 않아요.</small></div>' +
      (state.err ? '<div class="ss-err"><i class="fa-solid fa-triangle-exclamation"></i> ' + esc(state.err) + '</div>' : '') +
      (mgr ? '<div class="ss-mgr">' +
        '<button type="button" class="ss-up" id="ss-upload"><i class="fa-solid fa-file-arrow-up"></i> 판매 엑셀 올리기 <small>Songdo_sales trend.xlsx</small></button>' +
        '<div class="ss-start"><label>기준 시작일</label><input type="date" id="ss-start" value="' + esc(state.start || "") + '"><button type="button" id="ss-start-btn">저장</button>' +
        '<small>' + (state.start ? '지정됨' + (state.startBy ? ' · ' + esc(state.startBy) : '') : '비우면 전체 기간 · 매장 재고 체크한 날로 맞추면 정확해요') + '</small></div></div>' : '') +
      '<div class="ss-meta">' + (up ? '판매 반영: <b>' + esc(fmtDay(lastSaleDay())) + '</b>까지 · 마지막 올림 ' + esc(up.uploaded_by || "") : '아직 반영된 판매가 없어요') + '</div>' +
      '<div class="ss-tools"><div class="ss-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="ss-q" placeholder="품번 또는 품명" value="' + esc(state.q) + '"></div>' +
        '<button type="button" class="ss-xls" id="ss-xls" title="엑셀로 받기"><i class="fa-solid fa-file-excel"></i></button></div>' +
      '<div class="ss-sort"><button type="button" data-sort="low">재고 적은 순</button><button type="button" data-sort="sold">많이 팔린 순</button><button type="button" data-sort="art">품번순</button>' +
        '<button type="button" id="ss-neg" class="ss-negbtn">마이너스만</button></div>' +
      '<div id="ss-sum" class="ss-sum"></div><div id="ss-list" class="ss-list"></div>';
    syncSort(); renderList();
  }
  function syncSort() {
    Array.prototype.forEach.call(document.querySelectorAll(".ss-sort button[data-sort]"), function (b) { b.classList.toggle("on", b.dataset.sort === state.sort); });
    var nb = document.getElementById("ss-neg"); if (nb) nb.classList.toggle("on", state.onlyNeg);
  }
  function filtered() {
    var list = compute(), q = state.q;
    if (q) list = list.filter(function (x) { var nm = x.c ? String(x.c.artName || x.c.artname || "") : ""; return x.art.indexOf(q.replace(/\D/g, "") || "~") !== -1 || nm.toLowerCase().indexOf(q) !== -1; });
    if (state.onlyNeg) list = list.filter(function (x) { return x.stock < 0; });
    list.sort(state.sort === "sold" ? function (a, b) { return b.sold - a.sold || a.stock - b.stock; }
            : state.sort === "art" ? function (a, b) { return a.art < b.art ? -1 : 1; }
            : function (a, b) { return a.stock - b.stock || b.sold - a.sold; });
    return list;
  }
  function renderList() {
    var box = document.getElementById("ss-list"), sum = document.getElementById("ss-sum"); if (!box) return;
    if (!state.sales) { box.innerHTML = '<div class="tb-empty">불러오는 중…</div>'; return; }
    var all = compute(), list = filtered();
    var tIn = 0, tSold = 0, neg = 0; all.forEach(function (x) { tIn += x.inb; tSold += x.sold; if (x.stock < 0) neg++; });
    if (sum) sum.innerHTML = '<div><b>' + fmt(tIn) + '</b><small>매장 입고</small></div><div><b>' + fmt(tSold) + '</b><small>판매</small></div><div><b>' + fmt(tIn - tSold) + '</b><small>매장 재고</small></div><div class="' + (neg ? 'neg' : '') + '"><b>' + neg + '</b><small>마이너스</small></div>';
    if (!list.length) { box.innerHTML = '<div class="tb-empty">' + (state.q || state.onlyNeg ? '조건에 맞는 아티클이 없어요.' : '매장 입고나 판매 기록이 아직 없어요.') + '</div>'; return; }
    var shown = list.slice(0, 300);
    box.innerHTML = shown.map(function (x) {
      var nm = x.c ? (x.c.artName || x.c.artname || "") : "", thumb = typeof getProductThumbHtml === "function" ? getProductThumbHtml(x.art, nm, 40) : "";
      return '<div class="ss-row' + (x.stock < 0 ? ' neg' : x.stock === 0 ? ' zero' : '') + '">' + thumb +
        '<div class="ss-info"><div class="ss-name">' + esc(nm || "(품명 없음)") + '</div><div class="ss-sub"><span class="ss-no">' + esc(x.art) + '</span>' +
        '<span>입고 ' + fmt(x.inb) + '</span><span>판매 ' + fmt(x.sold) + '</span>' + (x.lastSale ? '<span>최근 판매 ' + esc(fmtDay(x.lastSale)) + '</span>' : '') + '</div></div>' +
        '<div class="ss-stock"><b>' + fmt(x.stock) + '</b><small>매장 재고</small></div></div>';
    }).join("") + (list.length > shown.length ? '<div class="tb-empty">위 300개만 보여요 · 검색으로 좁혀 보세요 (전체 ' + list.length + '개)</div>' : '');
    if (typeof loadProductThumbnails === "function") { try { loadProductThumbnails(); } catch (e) {} }
  }
  function previewHtml() {
    var p = state.preview, existing = {};
    (state.sales || []).forEach(function (s) { var d = String(s.sale_date).slice(0, 10); existing[d] = (existing[d] || 0) + (Number(s.qty) || 0); });
    return '<div class="ss-help"><b>' + esc(p.name) + '</b>' + (p.sheet ? ' · 시트 ' + esc(p.sheet) : '') + '<br><small>아티클 ' + fmt(p.artCount) + '개 · 날짜 ' + p.dates.length + '일 · 고른 날짜의 판매를 이 파일 내용으로 바꿔 넣어요</small></div>' +
      '<label class="ss-pick-all"><input type="checkbox" id="ss-pick-all"' + (p.totals.every(function (t) { return p.pick[t.d]; }) ? ' checked' : '') + '> 전체 선택</label>' +
      '<div class="ss-days">' + p.totals.map(function (t) {
        var ex = existing[t.d];
        return '<label class="ss-day"><input type="checkbox" class="ss-pick" value="' + t.d + '"' + (p.pick[t.d] ? ' checked' : '') + '>' +
          '<span class="ss-day-d">' + esc(fmtDay(t.d)) + '</span><span class="ss-day-q">' + fmt(t.qty) + '개 · ' + t.n + '종</span>' +
          (ex != null ? '<span class="ss-day-ex' + (ex === t.qty ? ' same' : '') + '">' + (ex === t.qty ? '반영됨 · 같음' : '반영됨 ' + fmt(ex) + '개 → 바뀜') + '</span>' : '<span class="ss-day-ex new">새로 반영</span>') + '</label>';
      }).join("") + '</div>' +
      '<div class="ss-pv-sum" id="ss-pv-sum"></div>' +
      '<div class="ss-pv-actions"><button type="button" id="ss-cancel" class="ss-btn2">취소</button><button type="button" id="ss-apply" class="ss-btn1">매장 재고에 반영</button></div>';
  }
  function renderPreviewSum() {
    var p = state.preview, el = document.getElementById("ss-pv-sum"); if (!p || !el) return;
    var n = 0, q = 0; p.totals.forEach(function (t) { if (p.pick[t.d]) { n++; q += t.qty; } });
    el.innerHTML = '고른 날짜 <b>' + n + '일</b> · 판매 <b>' + fmt(q) + '개</b>가 매장 재고에서 빠져요';
    var all = document.getElementById("ss-pick-all"); if (all) all.checked = p.totals.every(function (t) { return p.pick[t.d]; });
  }
  function exportXls() {
    if (typeof XLSX === "undefined") return;
    var rows = filtered().map(function (x) { return { "품번": x.art, "품명": x.c ? (x.c.artName || x.c.artname || "") : "", "HFB": x.c ? (x.c.hfb || "") : "", "매장 입고": x.inb, "판매": x.sold, "매장 재고": x.stock, "최근 판매일": x.lastSale }; });
    var ws = XLSX.utils.json_to_sheet(rows), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "매장재고");
    XLSX.writeFile(wb, "매장재고_" + today() + ".xlsx");
  }

  window.StoreSales = { open: open, load: load };
  function init() {
    var t = 0, timer = setInterval(function () {
      t++;
      if (ensureCard()) renderCard();
      if (me() && client()) { clearInterval(timer); load(); } else if (t > 90) clearInterval(timer);
    }, 1000);
    var menu = document.getElementById("tab-menu");
    if (menu) new MutationObserver(function () { if (menu.classList.contains("active")) { renderCard(); } }).observe(menu, { attributes: true, attributeFilter: ["class"] });
    setInterval(function () { if (!document.hidden && me()) load(); }, 300000);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && isOpen()) close(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
