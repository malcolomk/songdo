// prenote-inbound.js — 매장 입고 화면에 그날의 Songdo Prenote(입고 예정) 목록을 미리 불러옴 · 2026-12-29
// · 매장 입고 날짜 = 프리노트 입고일(target_date) 인 목록을 '입고 예정'으로 보여줌
// · 아직 안 찍은 아티클: 회색(비활성) · 담기만 함: 파랑 '담김' · 저장 완료 수량이 예정 수량 이상: 초록 '완료'
// · 완료 판단은 그날 '입고 완료 내역'(store_inbound_logs) 수량 합계 기준
// · 회색 줄을 누르면 남은 수량만큼 입고 대기 목록에 바로 담김
// · [파손] 버튼: 모든 아티클 · 파손 수량 입력 (prenote_inbound_damage)
// · [사유] 버튼: 오피킹 · 미입고 · 수량 이슈 · 기타(메모) → 주황으로 표시, 처리된 것으로 셈 (DB설정/36_프리노트_입고사유.sql)
(function () {
  "use strict";
  var cache = {}, loading = {}, open = true, reasons = {}, rLoading = {}, damage = {}, dLoading = {};
  var REASONS = [
    { k: "오피킹", icon: "fa-shuffle", desc: "다른 제품이 잘못 피킹되어 옴" },
    { k: "미입고", icon: "fa-ban", desc: "안 들어옴 · 도크 대기 / 미입고 중 선택", sub: true },
    { k: "수량 이슈", icon: "fa-arrow-down-up-across-line", desc: "예정보다 적거나 많이 들어옴" },
    { k: "기타", icon: "fa-pen", desc: "직접 적기" }
  ];
  var EDITORS = ["sunggwan", "jipar5", "hycho30"];   // 완료된 입고 수정 가능 (성관, 지인, 혜원)
  function isEditor() { return EDITORS.indexOf(me().toLowerCase()) !== -1; }
  function me() { try { return (window.currentUser || (typeof currentUser !== "undefined" ? currentUser : "") || "").trim(); } catch (e) { return ""; } }
  function toast(m, t) { if (typeof showToast === "function") showToast(m, t || "info"); }
  try { open = localStorage.getItem("pi_open") !== "0"; } catch (e) {}

  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function client() { try { return typeof supabaseClient !== "undefined" ? supabaseClient : null; } catch (e) { return null; } }
  function pad8(v) { var d = String(v == null ? "" : v).replace(/\D/g, ""); return d && d.length <= 8 ? d.padStart(8, "0") : d; }
  function addDays(ds, n) { var p = String(ds).split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return ymd(d); }
  function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function selDate() { var el = document.getElementById("store-inbound-date"); return (el && el.value) || (typeof window.getTodayDateString === "function" ? window.getTodayDateString() : ymd(new Date())); }
  function fmtDay(ds) { var p = String(ds).split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]); return (+p[1]) + "/" + (+p[2]) + "(" + "일월화수목금토"[d.getDay()] + ")"; }
  function fmtArt(a) { a = pad8(a); return a.length === 8 ? a.slice(0, 3) + "." + a.slice(3, 6) + "." + a.slice(6) : a; }
  function splitName(full, fallback) {
    var t = String(full || fallback || "").trim().split(/\s+/);
    if (!t[0]) return { title: "(품명 없음)", desc: "" };
    var n = (t[1] && /[가-힣]/.test(t[1])) ? 2 : 1;
    if (t[n] === "N" || t[n] === "NN") n++;
    return { title: t.slice(0, n).join(" "), desc: t.slice(n).join(" ") };
  }
  function catName(k) {
    try { if (typeof masterCatalogMap !== "undefined" && masterCatalogMap && masterCatalogMap.get(k)) return masterCatalogMap.get(k); } catch (e) {}
    var cat = (typeof masterCatalog !== "undefined" && Array.isArray(masterCatalog)) ? masterCatalog : [];
    var m = cat.find(function (x) { return pad8(x.artNo || x.artno) === k; }); return m ? (m.artName || m.artname || "") : "";
  }

  async function fetchFor(date) {
    var c = client(); if (!c || loading[date]) return;
    loading[date] = true;
    try {
      var r = await c.from("freenote_uploads").select("id,target_date,created_at,uploaded_by,items").eq("target_date", date).order("created_at", { ascending: false }).limit(1);
      if (r.error) throw r.error;
      var row = r.data && r.data[0];
      var items = {};
      ((row && row.items) || []).forEach(function (it) {
        var k = pad8(it.art); if (!k) return;
        if (!items[k]) items[k] = { art: k, name: it.item || "", image: it.image || "", qty: 0, pallets: 0, manual: "" };
        if (it.manual) items[k].manual = String(it.manual);
        items[k].qty += Number(it.pieces) || 0;
        items[k].pallets += Number(it.pallets) || 0;
      });
      // 전날 '도크 대기'로 남긴 제품 → 오늘 프리노트에 다시 담김 (남은 수량만큼)
      try {
        var prev = addDays(date, -1);
        var rd = await c.from("prenote_inbound_reasons").select("artno,carry_qty,created_by").eq("inbound_date", prev).eq("reason", "도크 대기");
        if (!rd.error) (rd.data || []).forEach(function (x) {
          var k = pad8(x.artno), q = Number(x.carry_qty) || 1; if (!k) return;
          if (!items[k]) items[k] = { art: k, name: catName(k) || "", image: "", qty: 0, pallets: 0, manual: "" };
          items[k].qty += q; items[k].dock = { from: prev, by: x.created_by || "", qty: q };
        });
      } catch (e) {}
      cache[date] = { at: Date.now(), by: row ? row.uploaded_by : "", items: Object.keys(items).map(function (k) { return items[k]; }) };
    } catch (e) { cache[date] = { at: Date.now(), items: [], err: true }; }
    loading[date] = false;
    render();
  }

  async function fetchReasons(date) {
    var c = client(); if (!c || rLoading[date]) return;
    rLoading[date] = true;
    try {
      var r = await c.from("prenote_inbound_reasons").select("*").eq("inbound_date", date);
      if (r.error) throw r.error;
      var m = {}; (r.data || []).forEach(function (x) { m[pad8(x.artno)] = x; }); reasons[date] = { at: Date.now(), map: m };
    } catch (e) { reasons[date] = { at: Date.now(), map: {}, err: String((e && e.message) || e) }; }
    rLoading[date] = false; render();
  }
  async function saveReason(date, art, reason, memo) {
    var c = client(); if (!c) return;
    try {
      var row = { inbound_date: date, artno: art, reason: reason, memo: memo || null, created_by: me().toLowerCase(), created_at: new Date().toISOString() };
      if (reason === "도크 대기") {
        var it = ((cache[date] && cache[date].items) || []).find(function (x) { return x.art === art; });
        row.carry_qty = Math.max(1, ((it && it.qty) || 1) - (savedQty(date)[art] || 0));
      } else row.carry_qty = null;
      var r = await c.from("prenote_inbound_reasons").upsert(row, { onConflict: "inbound_date,artno" });
      if (r.error && /carry_qty/i.test(String(r.error.message))) { toast("도크 대기는 DB 설정(39_도크대기.sql)을 먼저 실행해 주세요.", "warning"); closeSheet(); return; }
      if (r.error) throw r.error;
      (reasons[date] = reasons[date] || { map: {} }).map[art] = { artno: art, reason: reason, memo: memo, created_by: me(), carry_qty: row.carry_qty };
      toast(art + " · 특이사항 '" + reason + "'(으)로 남겼어요.", "success");
    } catch (e) {
      var msg = String((e && e.message) || e);
      toast(/prenote_inbound_reasons|does not exist|schema cache|404/i.test(msg) ? "DB 설정(36_프리노트_입고사유.sql)을 먼저 실행해 주세요." : "사유 저장 실패: " + msg, "danger");
    }
    closeSheet(); render();
  }
  async function clearReason(date, art) {
    var c = client(); if (!c) return;
    try {
      var r = await c.from("prenote_inbound_reasons").delete().eq("inbound_date", date).eq("artno", art);
      if (r.error) throw r.error;
      if (reasons[date]) delete reasons[date].map[art];
      toast("특이사항을 지웠어요.", "info");
    } catch (e) { toast("특이사항 지우기 실패: " + ((e && e.message) || e), "danger"); }
    closeSheet(); render();
  }
  async function fetchDamage(date) {
    var c = client(); if (!c || dLoading[date]) return;
    dLoading[date] = true;
    try {
      var r = await c.from("prenote_inbound_damage").select("artno,qty,created_by").eq("inbound_date", date);
      if (r.error) throw r.error;
      var m = {}; (r.data || []).forEach(function (x) { m[pad8(x.artno)] = x; }); damage[date] = { at: Date.now(), map: m };
    } catch (e) { damage[date] = { at: Date.now(), map: {}, err: true }; }
    dLoading[date] = false; render();
  }
  async function saveDamage(date, art, qty) {
    var c = client(); if (!c) return;
    try {
      var r = qty > 0
        ? await c.from("prenote_inbound_damage").upsert({ inbound_date: date, artno: art, qty: qty, created_by: me().toLowerCase(), created_at: new Date().toISOString() }, { onConflict: "inbound_date,artno" })
        : await c.from("prenote_inbound_damage").delete().eq("inbound_date", date).eq("artno", art);
      if (r.error) throw r.error;
      damage[date] = damage[date] || { map: {} };
      if (qty > 0) damage[date].map[art] = { artno: art, qty: qty, created_by: me() }; else delete damage[date].map[art];
      toast(qty > 0 ? art + " · 파손 " + qty + "개로 남겼어요." : "파손 기록을 지웠어요.", qty > 0 ? "success" : "info");
    } catch (e) {
      var msg = String((e && e.message) || e);
      toast(/prenote_inbound_damage|does not exist|schema cache|404/i.test(msg) ? "DB 설정(36_프리노트_입고사유.sql)을 다시 실행해 주세요." : "파손 저장 실패: " + msg, "danger");
    }
    closeDmg(); render();
  }
  function dmgSheet() {
    var el = document.getElementById("pi-dmg-sheet"); if (el) return el;
    el = document.createElement("div"); el.id = "pi-dmg-sheet"; el.className = "tb-sheet-backdrop";
    el.innerHTML = '<div class="tb-sheet pi-rs" role="dialog" aria-modal="true"><div class="tb-sheet-top"><span class="tb-sheet-step pi-dmg-step"><i class="fa-solid fa-heart-crack"></i> 파손 수량</span>' +
      '<button type="button" class="tb-sheet-close" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div><div class="tb-sheet-scroll" id="pi-dmg-body"></div></div>';
    el.addEventListener("click", function (e) {
      if (e.target === el || e.target.closest(".tb-sheet-close")) { closeDmg(); return; }
      var inp = el.querySelector("#pi-dmg-qty"), v = Math.max(0, parseInt(inp.value, 10) || 0);
      var st = e.target.closest(".pi-dmg-step-btn"); if (st) { inp.value = Math.max(0, v + Number(st.dataset.d)); return; }
      if (e.target.closest("#pi-dmg-save")) { if (!v) { toast("파손 수량을 1개 이상 적어 주세요.", "warning"); return; } saveDamage(el.dataset.date, el.dataset.art, v); return; }
      if (e.target.closest("#pi-dmg-clear")) { saveDamage(el.dataset.date, el.dataset.art, 0); return; }
    });
    el.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.id === "pi-dmg-qty") { e.preventDefault(); el.querySelector("#pi-dmg-save").click(); } });
    document.body.appendChild(el); return el;
  }
  function openDmg(date, art, name) {
    var el = dmgSheet(), cur = damage[date] && damage[date].map[art];
    el.dataset.date = date; el.dataset.art = art;
    el.querySelector("#pi-dmg-body").innerHTML =
      '<div class="pi-rs-prod"><b>' + esc(name) + '</b><span>' + esc(art) + ' · ' + esc(fmtDay(date)) + ' 입고</span></div>' +
      (cur ? '<div class="pi-dmg-cur">지금 파손 <b>' + cur.qty + '개</b> <small>(' + esc(cur.created_by || "") + ')</small></div>' : '') +
      '<label class="pi-dmg-label">파손된 수량</label>' +
      '<div class="pi-dmg-row"><button type="button" class="pi-dmg-step-btn" data-d="-1">−</button>' +
      '<input type="number" id="pi-dmg-qty" inputmode="numeric" min="0" value="' + (cur ? cur.qty : 1) + '"><button type="button" class="pi-dmg-step-btn" data-d="1">+</button></div>' +
      '<button type="button" class="pi-dmg-save" id="pi-dmg-save"><i class="fa-solid fa-check"></i> 파손 저장</button>' +
      (cur ? '<button type="button" class="pi-rs-clear" id="pi-dmg-clear"><i class="fa-solid fa-eraser"></i> 파손 기록 지우기</button>' : '');
    el.classList.add("active"); document.body.classList.add("tb-sheet-open");
    setTimeout(function () { var i = el.querySelector("#pi-dmg-qty"); if (i) { i.focus(); i.select(); } }, 60);
  }
  function closeDmg() { var el = document.getElementById("pi-dmg-sheet"); if (el) el.classList.remove("active"); document.body.classList.remove("tb-sheet-open"); }

  // 사유 고르기 창
  function sheet() {
    var el = document.getElementById("pi-reason-sheet"); if (el) return el;
    el = document.createElement("div"); el.id = "pi-reason-sheet"; el.className = "tb-sheet-backdrop";
    el.innerHTML = '<div class="tb-sheet pi-rs" role="dialog" aria-modal="true"><div class="tb-sheet-top"><span class="tb-sheet-step pi-rs-step"><i class="fa-solid fa-circle-exclamation"></i> 특이사항</span>' +
      '<button type="button" class="tb-sheet-close" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div><div class="tb-sheet-scroll" id="pi-rs-body"></div></div>';
    el.addEventListener("click", function (e) {
      if (e.target === el || e.target.closest(".tb-sheet-close")) { closeSheet(); return; }
      var d = el.dataset.date, a = el.dataset.art;
      var b = e.target.closest(".pi-rs-opt");
      if (b) {
        if (b.dataset.r === "기타") { el.querySelector(".pi-rs-memo").style.display = ""; el.querySelector("#pi-rs-memo").focus(); return; }
        if (b.dataset.r === "미입고") { el.querySelector(".pi-rs-sub").style.display = ""; return; }
        saveReason(d, a, b.dataset.r, ""); return;
      }
      var b2 = e.target.closest(".pi-rs-sopt"); if (b2) { saveReason(d, a, b2.dataset.r2, ""); return; }
      if (e.target.closest("#pi-rs-memo-ok")) { var v = el.querySelector("#pi-rs-memo").value.trim(); if (!v) { toast("내용을 적어 주세요.", "warning"); return; } saveReason(d, a, "기타", v); return; }
      if (e.target.closest("#pi-rs-clear")) { clearReason(d, a); return; }
    });
    document.body.appendChild(el); return el;
  }
  function openSheet(date, art, name) {
    var el = sheet(), cur = reasons[date] && reasons[date].map[art];
    el.dataset.date = date; el.dataset.art = art;
    el.querySelector("#pi-rs-body").innerHTML =
      '<div class="pi-rs-prod"><b>' + esc(name) + '</b><span>' + esc(art) + ' · ' + esc(fmtDay(date)) + ' 입고</span></div>' +
      (cur ? '<div class="pi-rs-cur">지금 특이사항: <b>' + esc(cur.reason) + '</b>' + (cur.memo ? ' · ' + esc(cur.memo) : '') + ' <small>(' + esc(cur.created_by || "") + ')</small></div>' : '') +
      '<div class="pi-rs-opts">' + REASONS.map(function (r) {
        return '<button type="button" class="pi-rs-opt' + ((cur && cur.reason === r.k) || (r.sub && cur && cur.reason === "도크 대기") ? ' on' : '') + '" data-r="' + r.k + '"><i class="fa-solid ' + r.icon + '"></i><span><b>' + r.k + '</b><small>' + r.desc + '</small></span></button>';
      }).join("") + '</div>' +
      '<div class="pi-rs-sub" style="display:' + (cur && (cur.reason === "미입고" || cur.reason === "도크 대기") ? "" : "none") + '">' +
        '<button type="button" class="pi-rs-sopt dock' + (cur && cur.reason === "도크 대기" ? ' on' : '') + '" data-r2="도크 대기"><i class="fa-solid fa-truck-ramp-box"></i><span><b>도크 대기</b><small>도크에 있음 · 내일 프리노트에 다시 담겨요</small></span></button>' +
        '<button type="button" class="pi-rs-sopt' + (cur && cur.reason === "미입고" ? ' on' : '') + '" data-r2="미입고"><i class="fa-solid fa-ban"></i><span><b>미입고</b><small>아예 안 들어옴</small></span></button></div>' +
      '<div class="pi-rs-memo" style="display:' + (cur && cur.reason === "기타" ? "" : "none") + '"><input type="text" id="pi-rs-memo" maxlength="80" placeholder="특이사항을 적어 주세요" value="' + esc(cur && cur.reason === "기타" ? cur.memo || "" : "") + '"><button type="button" id="pi-rs-memo-ok">저장</button></div>' +
      (cur ? '<button type="button" class="pi-rs-clear" id="pi-rs-clear"><i class="fa-solid fa-eraser"></i> 특이사항 지우기</button>' : '');
    el.classList.add("active"); document.body.classList.add("tb-sheet-open");
  }
  function closeSheet() { var el = document.getElementById("pi-reason-sheet"); if (el) el.classList.remove("active"); document.body.classList.remove("tb-sheet-open"); }

  // ---------- 완료된 입고 수정 (성관 · 지인 · 혜원): 그날 그 제품의 입고 기록 수량 바꾸기 / 지우기 ----------
  function logsOf(date, art) {
    var logs = []; try { logs = (typeof storeInboundLogs !== "undefined" && Array.isArray(storeInboundLogs)) ? storeInboundLogs : []; } catch (e) {}
    return logs.filter(function (l) { return String(l.date || "").slice(0, 10) === date && (!l.type || l.type === "매장입고") && pad8(l.artNo || l.artno) === art; });
  }
  var edit = null;
  function openEdit(date, art, name) {
    if (!isEditor()) { toast("완료된 입고 수정은 성관, 지인, 혜원만 할 수 있어요.", "warning"); return; }
    var it = ((cache[date] && cache[date].items) || []).find(function (x) { return x.art === art; });
    edit = { date: date, art: art, name: name, need: it ? it.qty : 0, rows: logsOf(date, art).map(function (l) { return { id: l.id, user: l.user || "", at: l.created_at || "", qty: Number(l.qty) || 0, q0: Number(l.qty) || 0, del: false }; }) };
    var el = document.getElementById("pi-edit-sheet");
    if (!el) {
      el = document.createElement("div"); el.id = "pi-edit-sheet"; el.className = "tb-sheet-backdrop";
      el.innerHTML = '<div class="tb-sheet pi-rs" role="dialog" aria-modal="true"><div class="tb-sheet-top"><span class="tb-sheet-step"><i class="fa-solid fa-pen"></i> 완료된 입고 수정</span>' +
        '<button type="button" class="tb-sheet-close" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div><div class="tb-sheet-scroll" id="pi-edit-body"></div></div>';
      el.addEventListener("click", function (e) {
        if (e.target === el || e.target.closest(".tb-sheet-close") || e.target.closest(".pe-cancel")) { closeEdit(); return; }
        var st = e.target.closest(".pe-step"); if (st) { var r = edit.rows[+st.dataset.i]; r.qty = Math.max(0, r.qty + Number(st.dataset.d)); r.del = r.qty === 0; renderEdit(); return; }
        var dl = e.target.closest(".pe-del"); if (dl) { var r2 = edit.rows[+dl.dataset.i]; r2.del = !r2.del; if (!r2.del && r2.qty === 0) r2.qty = r2.q0; renderEdit(); return; }
        if (e.target.closest(".pe-save")) { saveEdit(); }
      });
      el.addEventListener("input", function (e) { var q = e.target.closest(".pe-qty"); if (q) { var r = edit.rows[+q.dataset.i]; r.qty = Math.max(0, Math.round(Number(q.value) || 0)); r.del = r.qty === 0; var t = document.getElementById("pe-total"); if (t) t.textContent = total(); } });
      document.body.appendChild(el);
    }
    renderEdit(); el.classList.add("active"); document.body.classList.add("tb-sheet-open");
  }
  function closeEdit() { var el = document.getElementById("pi-edit-sheet"); if (el) el.classList.remove("active"); document.body.classList.remove("tb-sheet-open"); }
  function total() { return edit.rows.reduce(function (a, r) { return a + (r.del ? 0 : r.qty); }, 0); }
  function renderEdit() {
    var body = document.getElementById("pi-edit-body"); if (!body || !edit) return;
    var hm = function (iso) { if (!iso) return ""; var d = new Date(iso); return isNaN(d) ? "" : String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
    var changed = edit.rows.some(function (r) { return r.del || r.qty !== r.q0; });
    body.innerHTML = '<div class="pi-rs-prod"><b>' + esc(edit.name) + '</b><span>' + esc(fmtArt(edit.art)) + ' · ' + esc(fmtDay(edit.date)) + ' 입고 · 예정 ' + edit.need + '개</span></div>' +
      '<div class="pe-list">' + (edit.rows.length ? edit.rows.map(function (r, i) {
        return '<div class="pe-row' + (r.del ? ' del' : '') + '"><div class="pe-who"><b>' + esc(r.user || "-") + '</b><span>' + esc(hm(r.at)) + (r.qty !== r.q0 && !r.del ? ' · 원래 ' + r.q0 + '개' : '') + '</span></div>' +
          '<div class="pe-stepper"><button type="button" class="pe-step" data-i="' + i + '" data-d="-1">−</button><input type="number" class="pe-qty" data-i="' + i + '" value="' + (r.del ? 0 : r.qty) + '" inputmode="numeric" min="0"' + (r.del ? ' disabled' : '') + '><button type="button" class="pe-step" data-i="' + i + '" data-d="1">+</button></div>' +
          '<button type="button" class="pe-del' + (r.del ? ' on' : '') + '" data-i="' + i + '">' + (r.del ? '되살리기' : '삭제') + '</button></div>';
      }).join("") : '<div class="fm-empty">입고 기록이 없어요</div>') + '</div>' +
      '<div class="pe-sum">입고 합계 <b id="pe-total">' + total() + '</b> / 예정 ' + edit.need + '개</div>' +
      '<div class="fm-btns"><button type="button" class="fm-cancel pe-cancel">취소</button><button type="button" class="fm-save pe-save"' + (changed ? '' : ' disabled') + '>수정 저장</button></div>';
    var sv = body.querySelector(".pe-save"); body.oninput = function () { if (sv) sv.disabled = !edit.rows.some(function (r) { return r.del || r.qty !== r.q0; }); };
  }
  async function saveEdit() {
    var c = client(); if (!c || !edit) return;
    var btn = document.querySelector("#pi-edit-body .pe-save"); if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중…'; }
    var nUp = 0, nDel = 0;
    try {
      for (var i = 0; i < edit.rows.length; i++) {
        var r = edit.rows[i]; if (String(r.id).indexOf("local") === 0) continue;
        if (r.del || r.qty === 0) {
          var d = await c.from("store_inbound_logs").delete().eq("id", r.id).select("id");
          if (d.error) throw d.error; if (!d.data || !d.data.length) throw new Error("권한이 없어 지우지 못했어요 (DB설정 40 실행 필요)");
          nDel++;
        } else if (r.qty !== r.q0) {
          var u = await c.from("store_inbound_logs").update({ qty: r.qty }).eq("id", r.id).select("id");
          if (u.error) throw u.error; if (!u.data || !u.data.length) throw new Error("권한이 없어 바꾸지 못했어요 (DB설정 40 실행 필요)");
          nUp++;
        }
      }
      // 화면 데이터도 바로 반영
      try {
        edit.rows.forEach(function (r) {
          var idx = storeInboundLogs.findIndex(function (l) { return String(l.id) === String(r.id); }); if (idx < 0) return;
          if (r.del || r.qty === 0) storeInboundLogs.splice(idx, 1); else storeInboundLogs[idx].qty = r.qty;
        });
        localStorage.setItem("warehouse_store_inbound_logs", JSON.stringify(storeInboundLogs));
      } catch (e) {}
      if (typeof invalidateStockCache === "function") invalidateStockCache();
      if (typeof window.renderStoreInboundSavedList === "function") { try { window.renderStoreInboundSavedList(); } catch (e) {} }
      toast("✅ " + fmtArt(edit.art) + " 입고를 수정했어요" + (nUp ? " · 수량 변경 " + nUp : "") + (nDel ? " · 삭제 " + nDel : ""), "success");
      closeEdit(); render();
    } catch (e) {
      toast("수정 실패: " + ((e && e.message) || e), "danger");
      if (btn) { btn.disabled = false; btn.textContent = "수정 저장"; }
    }
  }

  function savedQty(date) {
    var m = {}, logs = [];
    try { logs = (typeof storeInboundLogs !== "undefined" && Array.isArray(storeInboundLogs)) ? storeInboundLogs : []; } catch (e) {}
    logs.forEach(function (l) {
      if (String(l.date || "").slice(0, 10) !== date) return;
      if (l.type && l.type !== "매장입고") return;
      var k = pad8(l.artNo || l.artno); m[k] = (m[k] || 0) + (Number(l.qty) || 0);
    });
    return m;
  }
  function savedUsers(date) {
    var m = {}, logs = [];
    try { logs = (typeof storeInboundLogs !== "undefined" && Array.isArray(storeInboundLogs)) ? storeInboundLogs : []; } catch (e) {}
    logs.forEach(function (l) {
      if (String(l.date || "").slice(0, 10) !== date) return;
      if (l.type && l.type !== "매장입고") return;
      var k = pad8(l.artNo || l.artno), u = String(l.user || "").trim(); if (!u) return;
      (m[k] = m[k] || []); if (m[k].indexOf(u) < 0) m[k].push(u);
    });
    return m;
  }
  function cartQty() {
    var m = {}; (window.storeInboundCart || []).forEach(function (c) { var k = pad8(c.artNo); m[k] = (m[k] || 0) + (Number(c.qty) || 0); });
    return m;
  }

  function anchorCard() { var el = document.getElementById("store-inbound-cart-items"); return el ? el.parentElement : null; }
  function panel() {
    var p = document.getElementById("pi-panel"); if (p) return p;
    var a = anchorCard(); if (!a || !a.parentNode) return null;
    p = document.createElement("div"); p.id = "pi-panel"; p.className = "pi-panel";
    a.parentNode.insertBefore(p, a.nextSibling);   // 입고 대기 목록(방금 찍은 것) 아래
    p.addEventListener("click", function (e) {
      var xb = e.target.closest(".pi-xls"); if (xb) { e.stopPropagation(); exportXls(xb.dataset.all === "1"); return; }
      if (e.target.closest(".pi-head")) { open = !open; try { localStorage.setItem("pi_open", open ? "1" : "0"); } catch (x) {} render(); return; }
      var eb = e.target.closest(".pi-edit"); if (eb) { e.stopPropagation(); openEdit(selDate(), eb.dataset.art, eb.dataset.name || eb.dataset.art); return; }
      var db = e.target.closest(".pi-dbtn"); if (db) { e.stopPropagation(); openDmg(selDate(), db.dataset.art, db.dataset.name || db.dataset.art); return; }
      var rb = e.target.closest(".pi-rbtn"); if (rb) { e.stopPropagation(); openSheet(selDate(), rb.dataset.art, rb.dataset.name || rb.dataset.art); return; }
      var it = e.target.closest(".pi-row"); if (it && !it.classList.contains("done")) pick(it.dataset.art, Number(it.dataset.left) || 1);
    });
    return p;
  }
  // 회색 줄을 누르면 남은 수량만큼 입고 대기 목록에 바로 담음 (수량은 대기 목록에서 조절)
  function pick(art, left) {
    var nm = catName(art) || art;
    if (typeof addStoreInboundCartItem === "function") {
      addStoreInboundCartItem(art, nm, left);
      if (typeof showToast === "function") showToast(art + " · " + left + "개를 입고 대기 목록에 담았어요.", "success");
      var list = document.getElementById("store-inbound-cart-items"); if (list) { try { list.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {} }
    }
  }


  function render() {
    var tab = document.getElementById("tab-store-inbound");
    var p = panel(); if (!p) return;
    var date = selDate(), data = cache[date];
    if (!data || Date.now() - data.at > 120000) fetchFor(date);
    if (!reasons[date] || Date.now() - reasons[date].at > 60000) fetchReasons(date);
    var rmap = (reasons[date] && reasons[date].map) || {};
    if (!damage[date] || Date.now() - damage[date].at > 60000) fetchDamage(date);
    var dmap = (damage[date] && damage[date].map) || {};
    if (!data) { p.innerHTML = '<div class="pi-head"><span><i class="fa-solid fa-note-sticky"></i> 프리노트 입고 예정 · ' + esc(fmtDay(date)) + '</span><small>불러오는 중…</small></div>'; return; }
    if (!data.items.length) { p.innerHTML = '<div class="pi-head none"><span><i class="fa-solid fa-note-sticky"></i> 프리노트 입고 예정 · ' + esc(fmtDay(date)) + '</span><small>' + (data.err ? '불러오지 못했어요' : '이 날짜 프리노트 없음') + '</small></div>'; return; }
    var saved = savedQty(date), cart = cartQty(), done = 0, flagged = 0, whoMap = savedUsers(date);
    var rows = data.items.map(function (it) {
      var s = saved[it.art] || 0, c = cart[it.art] || 0, need = it.qty || 0;
      var st = need > 0 && s >= need ? "done" : s > 0 ? "part" : c > 0 ? "cart" : "todo";
      var rs = rmap[it.art] || null;
      if (st === "done" || (need === 0 && s > 0)) { st = "done"; done++; }
      else if (rs) { st = "reason"; flagged++; }
      return { it: it, s: s, c: c, need: need, st: st, rs: rs, left: Math.max(1, need - s - c) };
    });
    var order = { todo: 0, part: 1, cart: 2, reason: 3, done: 4 };
    rows.sort(function (a, b) { return order[a.st] - order[b.st] || b.need - a.need; });
    var total = rows.length, handled = done + flagged, pct = Math.round(handled / total * 100);
    var oldList = p.querySelector(".pi-list"), keepTop = oldList ? oldList.scrollTop : 0;
    p.innerHTML = '<div class="pi-head"><span><i class="fa-solid fa-note-sticky"></i> 프리노트 입고 예정 · ' + esc(fmtDay(date)) + '</span>' +
      '<span class="x-xls-wrap"><button type="button" class="pi-xls x-xls" data-all="0"><i class="fa-solid fa-file-excel"></i> 선택일 엑셀</button>' +
      '<button type="button" class="pi-xls x-xls" data-all="1"><i class="fa-solid fa-download"></i> 전체 엑셀</button></span>' +
      '<i class="fa-solid fa-chevron-' + (open ? 'up' : 'down') + ' pi-tog"></i></div>' +
      '<div class="pi-prog"><b>' + done + ' / ' + total + '</b> 완료' + (flagged ? ' · 특이사항 ' + flagged : '') + '<div class="pi-bar"><i style="width:' + pct + '%"></i></div></div>' +
      (open ? '<div class="pi-list">' + rows.map(function (r) {
          var full = catName(r.it.art) || r.it.name || "", nm = splitName(full, r.it.name);
          var dm = dmap[r.it.art] || null;
          var img = r.it.image ? '<img src="' + esc(r.it.image) + '" alt="" loading="lazy" onerror="this.remove()">' : '';
          var who = r.s > 0 && whoMap[r.it.art] ? '<span class="pi-chip who"><i class="fa-solid fa-user-check"></i> ' + esc(whoMap[r.it.art].join(", ")) + '</span>' : '';
          if (r.s > 0 && isEditor()) who += '<button type="button" class="pi-edit" data-art="' + esc(r.it.art) + '" data-name="' + esc(full || r.it.art) + '"><i class="fa-solid fa-pen"></i> 수정</button>';
          var dockChip = r.it.dock ? '<span class="pi-chip dockc"><i class="fa-solid fa-truck-ramp-box"></i> ' + esc(fmtDay(r.it.dock.from)) + ' 도크 대기 +' + r.it.dock.qty + '</span>' : '';
          var manChip = r.it.manual ? '<span class="pi-chip man"><i class="fa-solid fa-pen"></i> 수기 · ' + esc(r.it.manual) + '</span>' : '';
          var palChip = r.it.pallets ? '<span class="pi-chip pal"><i class="fa-solid fa-pallet"></i> ' + r.it.pallets + '팔렛</span>' : '';
          var stTxt = r.st === "cart" ? '<span class="pi-chip cart">담김 ' + r.c + '</span>' : '';
          var rsChip = r.rs ? '<span class="pi-chip reason" title="' + esc((r.rs.memo || "") + (r.rs.created_by ? ' · ' + r.rs.created_by : '')) + '">' + esc(r.rs.reason) + (r.rs.memo ? ' · ' + esc(r.rs.memo) : '') + '</span>' : '';
          var dmChip = dm ? '<span class="pi-chip dmg">파손 ' + dm.qty + '</span>' : '';
          return '<div class="fn-item pi-row ' + r.st + '" role="button" data-art="' + esc(r.it.art) + '" data-left="' + r.left + '">' +
            '<div class="fn-thumb"><i class="fa-solid fa-couch"></i>' + img + (r.st === "done" ? '<span class="fn-check"><i class="fa-solid fa-check"></i></span>' : '') + '</div>' +
            '<div class="fn-info"><div class="fn-title">' + esc(nm.title) + '</div>' + (nm.desc ? '<div class="fn-desc">' + esc(nm.desc) + '</div>' : '') +
              '<div class="fn-chips"><span class="fn-art">' + esc(fmtArt(r.it.art)) + '</span>' + dockChip + palChip + manChip + stTxt + rsChip + '</div>' + (who ? '<div class="pi-who-row">' + who + '</div>' : '') + '</div>' +
            '<div class="fn-right"><div class="fn-qty' + (r.s > 0 ? (r.s < r.need ? ' short' : r.s > r.need ? ' over' : ' ok') : '') + '"><small>수량</small>' +
                (r.s > 0 ? '<b>' + r.s + '<span class="pi-of">/' + (r.need || 0) + '</span></b>' : '<b>' + (r.need || 0) + '</b>') + '</div>' +
              '<div class="fn-icons">' + ((r.rs && r.rs.reason === "도크 대기") || r.it.dock ? '<span class="fn-ico pi-dock" title="' + esc(r.it.dock ? fmtDay(r.it.dock.from) + ' 도크 대기에서 넘어옴 · ' + (r.it.dock.by || '') : '도크 대기 · 내일 프리노트에 다시 담겨요') + '"><i class="fa-solid fa-truck-ramp-box"></i> 도크 대기</span>' : '') + '<span class="fn-ico pi-dbtn' + (dm ? ' on' : '') + '" role="button" data-art="' + esc(r.it.art) + '" data-name="' + esc(full || r.it.art) + '" title="파손 수량">파손' + (dm ? ' ' + dm.qty : '') + '</span>' +
              '<span class="fn-ico pi-rbtn' + (r.rs ? ' on' : '') + '" role="button" data-art="' + esc(r.it.art) + '" data-name="' + esc(full || r.it.art) + '" title="특이사항 남기기">특이사항</span></div></div></div>';
        }).join("") + '</div>' : '');
    var nl = p.querySelector(".pi-list"); if (nl && keepTop) nl.scrollTop = keepTop;
    if (open && typeof loadProductThumbnails === "function") { try { loadProductThumbnails(); } catch (e) {} }
  }

  // 매장 입고 화면이 다시 그려질 때 같이 갱신
  function hook(name) {
    var f = window[name]; if (typeof f !== "function" || f.__pi) return;
    var w = function () { var r = f.apply(this, arguments); try { render(); } catch (e) {} return r; };
    w.__pi = true; window[name] = w;
  }
  function init() {
    var t = 0, timer = setInterval(function () {
      t++; hook("renderStoreInboundCart"); hook("renderStoreInboundSavedList");
      if (anchorCard()) render();
      setupSavedToggle();
      if (t > 60) clearInterval(timer);
    }, 1000);
    var tab = document.getElementById("tab-store-inbound");
    if (tab) new MutationObserver(function () { if (tab.classList.contains("active")) { cache = {}; reasons = {}; damage = {}; render(); } }).observe(tab, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("change", function (e) { if (e.target && e.target.id === "store-inbound-date") setTimeout(render, 50); });
    setInterval(function () { var tb = document.getElementById("tab-store-inbound"); if (tb && tb.classList.contains("active") && !document.hidden) render(); }, 30000);
  }
  // 입고 완료 내역: 제목 줄을 누르면 열고 닫기 (기기별 기억)
  var savedOpen = true; try { savedOpen = localStorage.getItem("si_saved_open") !== "0"; } catch (e) {}
  function setupSavedToggle() {
    var list = document.getElementById("store-inbound-saved-items"); if (!list) return;
    var card = list.parentElement, head = card && card.firstElementChild; if (!head || head === list) return;
    if (!head.__siTog) {
      head.__siTog = true; head.classList.add("si-saved-head");
      var title = head.querySelector("h3");
      var btn = document.createElement("button"); btn.type = "button"; btn.className = "si-saved-tog"; btn.setAttribute("aria-label", "열고 닫기");
      head.appendChild(btn);   // 제목 줄 맨 오른쪽 (엑셀 버튼 다음)
      Array.prototype.forEach.call(head.querySelectorAll("button[onclick*='exportStoreInboundToExcel']"), function (b) {
        b.classList.add("x-xls"); b.removeAttribute("style");
        b.innerHTML = /true/.test(b.getAttribute("onclick")) ? '<i class="fa-solid fa-file-excel"></i> 선택일 엑셀' : '<i class="fa-solid fa-download"></i> 전체 엑셀';
        if (b.parentElement && b.parentElement !== head) { b.parentElement.removeAttribute("style"); b.parentElement.classList.add("x-xls-wrap"); }
      });
      head.addEventListener("click", function (e) {
        if (e.target.closest("button") && !e.target.closest(".si-saved-tog")) return;   // 엑셀 버튼은 그대로
        savedOpen = !savedOpen; try { localStorage.setItem("si_saved_open", savedOpen ? "1" : "0"); } catch (x) {}
        applySaved();
      });
    }
    applySaved();
  }
  function applySaved() {
    var list = document.getElementById("store-inbound-saved-items"); if (!list) return;
    list.style.display = savedOpen ? "flex" : "none";
    var b = document.querySelector(".si-saved-tog"); if (b) b.innerHTML = '<i class="fa-solid fa-chevron-' + (savedOpen ? 'up' : 'down') + '"></i>';
  }

  // ---------- 엑셀: 선택일 / 전체 (예정 · 입고 · 차이 · 상태 · 특이사항 · 파손) ----------
  // 프리노트 예정에 없는데 매장 입고로 저장된 제품
  function extrasFor(date, items) {
    var saved = savedQty(date), who = savedUsers(date), inList = {}, out = [];
    (items || []).forEach(function (it) { inList[pad8(it.art)] = 1; });
    var names = {};
    try { (typeof storeInboundLogs !== "undefined" && Array.isArray(storeInboundLogs) ? storeInboundLogs : []).forEach(function (l) { var k = pad8(l.artNo || l.artno); if (!names[k]) names[k] = l.artName || l.artname || ""; }); } catch (e) {}
    Object.keys(saved).forEach(function (k) {
      if (inList[k] || !(saved[k] > 0)) return;
      out.push({ art: k, name: catName(k) || names[k] || "", s: saved[k], users: who[k] || [] });
    });
    return out.sort(function (a, b) { return b.s - a.s; });
  }
  function rowsFor(date, items, rmap, dmap) {
    var saved = savedQty(date), who = savedUsers(date);
    return items.map(function (it) {
      var s = saved[it.art] || 0, need = it.qty || 0, rs = rmap[it.art], dm = dmap[it.art];
      var full = catName(it.art) || it.name || "";
      var st = need > 0 && s >= need ? (s > need ? "완료(초과)" : "완료") : s > 0 ? "일부 입고" : rs ? "특이사항" : "미입고";
      return { "입고일": date, "품번": fmtArt(it.art), "품명": full, "예정 수량": need, "팔렛": it.pallets || "", "수기 입력": it.manual || "", "입고 수량": s, "차이": s - need, "상태": st, "입고한 사람": (who[it.art] || []).join(", "),
               "특이사항": rs ? rs.reason : (it.dock ? "전날 도크 대기" : ""), "특이사항 메모": rs && rs.memo ? rs.memo : (it.dock ? fmtDay(it.dock.from) + " 도크 대기 " + it.dock.qty + "개 넘어옴" : ""), "특이사항 남긴 사람": rs ? (rs.created_by || "") : "",
               "파손 수량": dm ? dm.qty : 0, "파손 남긴 사람": dm ? (dm.created_by || "") : "" };
    }).concat(extrasFor(date, items).map(function (x) {
      return { "입고일": date, "품번": fmtArt(x.art), "품명": x.name, "예정 수량": 0, "팔렛": "", "수기 입력": "", "입고 수량": x.s, "차이": x.s, "상태": "예정 외",
               "입고한 사람": x.users.join(", "), "특이사항": "", "특이사항 메모": "", "특이사항 남긴 사람": "", "파손 수량": 0, "파손 남긴 사람": "" };
    }));
  }
  async function exportXls(all) {
    if (typeof XLSX === "undefined") { toast("엑셀 기능을 불러오는 중이에요. 잠시 후 다시 해 주세요.", "warning"); return; }
    var c = client(); if (!c) return;
    toast("엑셀 만드는 중…", "info");
    try {
      var out = [], date = selDate();
      if (!all) {
        var d = cache[date]; if (!d || !d.items.length) { toast("이 날짜 프리노트가 없어요.", "warning"); return; }
        out = rowsFor(date, d.items, (reasons[date] && reasons[date].map) || {}, (damage[date] && damage[date].map) || {});
      } else {
        var r = await c.from("freenote_uploads").select("id,target_date,created_at,items").not("target_date", "is", null).order("created_at", { ascending: false }).limit(200);
        if (r.error) throw r.error;
        var byDate = {};
        (r.data || []).forEach(function (u) { var dd = String(u.target_date).slice(0, 10); if (!byDate[dd]) byDate[dd] = u; });   // 날짜마다 가장 최근 목록
        var rr = await c.from("prenote_inbound_reasons").select("inbound_date,artno,reason,memo,created_by").limit(10000);
        var dr = await c.from("prenote_inbound_damage").select("inbound_date,artno,qty,created_by").limit(10000);
        var R = {}, D = {};
        ((rr && rr.data) || []).forEach(function (x) { var k = String(x.inbound_date).slice(0, 10); (R[k] = R[k] || {})[pad8(x.artno)] = x; });
        ((dr && dr.data) || []).forEach(function (x) { var k = String(x.inbound_date).slice(0, 10); (D[k] = D[k] || {})[pad8(x.artno)] = x; });
        Object.keys(byDate).sort().forEach(function (dd) {
          var m = {}; (byDate[dd].items || []).forEach(function (it) { var k = pad8(it.art); if (!k) return; if (!m[k]) m[k] = { art: k, name: it.item || "", qty: 0, pallets: 0, manual: "" }; m[k].qty += Number(it.pieces) || 0; m[k].pallets += Number(it.pallets) || 0; if (it.manual) m[k].manual = String(it.manual); });
          out = out.concat(rowsFor(dd, Object.keys(m).map(function (k) { return m[k]; }), R[dd] || {}, D[dd] || {}));
        });
        if (!out.length) { toast("내보낼 프리노트가 없어요.", "warning"); return; }
      }
      var ws = XLSX.utils.json_to_sheet(out);
      ws["!cols"] = [{ wch: 11 }, { wch: 12 }, { wch: 40 }, { wch: 9 }, { wch: 6 }, { wch: 10 }, { wch: 9 }, { wch: 7 }, { wch: 10 }, { wch: 14 }, { wch: 10 }, { wch: 18 }, { wch: 12 }, { wch: 9 }, { wch: 12 }];
      var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "프리노트 입고");
      XLSX.writeFile(wb, all ? "프리노트_입고_전체_" + selDate() + ".xlsx" : "프리노트_입고_" + date + ".xlsx");
    } catch (e) { toast("엑셀 만들기 실패: " + ((e && e.message) || e), "danger"); }
  }

  // 매장 입고 [입고 시작] 카드에 보여 줄 요약 (선택한 날짜 기준)
  function summary() {
    var date = selDate(), data = cache[date];
    if (!data) { try { fetchFor(date); } catch (e) {} return { date: date, label: fmtDay(date), loading: true }; }
    var saved = savedQty(date), n = data.items.length, qty = 0, done = 0, flagged = 0, rmap = (reasons[date] && reasons[date].map) || {};
    data.items.forEach(function (it) {
      qty += it.qty || 0;
      var s = saved[it.art] || 0;
      if (((it.qty || 0) > 0 && s >= it.qty) || ((it.qty || 0) === 0 && s > 0)) done++;
      else if (rmap[it.art]) flagged++;
    });
    var cart = cartQty(), cartN = 0; Object.keys(cart).forEach(function (k) { cartN += cart[k]; });
    return { date: date, label: fmtDay(date), loading: false, err: !!data.err, n: n, qty: qty, done: done, flagged: flagged, handled: done + flagged, cartQty: cartN };
  }
  // [입고 끝내기] 더블 체크용: 수량 차이 · 미입고 · 특이사항 · 파손 제품
  function review() {
    var date = selDate(), data = cache[date];
    if (!data) return { date: date, label: fmtDay(date), loading: true, items: [] };
    var saved = savedQty(date), cart = cartQty(), who = savedUsers(date);
    var rmap = (reasons[date] && reasons[date].map) || {}, dmap = (damage[date] && damage[date].map) || {};
    var out = [];
    data.items.forEach(function (it) {
      var s = saved[it.art] || 0, need = it.qty || 0, rs = rmap[it.art], dm = dmap[it.art], tags = [];
      if (need > 0 && s === 0) { if (!(rs && (rs.reason === "미입고" || rs.reason === "도크 대기"))) tags.push({ k: "none", t: "미입고" }); }
      else if (s !== need) tags.push({ k: s < need ? "short" : "over", t: "수량 차이 " + s + "/" + need });
      if (rs) tags.push(rs.reason === "도크 대기" ? { k: "dock", t: "도크 대기 → 내일 프리노트 +" + (rs.carry_qty || Math.max(1, need - s)) } : { k: rs.reason === "미입고" ? "none" : "reason", t: "특이사항 · " + rs.reason + (rs.memo ? " · " + rs.memo : "") });
      if (it.dock) tags.push({ k: "dock", t: fmtDay(it.dock.from) + " 도크 대기에서 넘어옴" });
      if (dm && dm.qty > 0) tags.push({ k: "dmg", t: "파손 " + dm.qty });
      if (!tags.length) return;
      var full = catName(it.art) || it.name || "";
      out.push({ art: it.art, artFmt: fmtArt(it.art), name: splitName(full, it.name), image: it.image || "", s: s, need: need, users: who[it.art] || [], tags: tags });
    });
    extrasFor(date, data.items).forEach(function (x) {
      var dm = dmap[x.art], tags = [{ k: "extra", t: "예정 외 입고 +" + x.s }];
      if (dm && dm.qty > 0) tags.push({ k: "dmg", t: "파손 " + dm.qty });
      out.push({ art: x.art, artFmt: fmtArt(x.art), name: splitName(x.name, ""), image: "", s: x.s, need: 0, users: x.users, tags: tags });
    });
    var cartN = 0; Object.keys(cart).forEach(function (k) { cartN += cart[k]; });
    return { date: date, label: fmtDay(date), loading: false, total: data.items.length, items: out, cartQty: cartN };
  }
  window.PrenoteInbound = { render: render, summary: summary, review: review };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
