// store-theme.js — 스토어형 디자인의 배치 변경 (2026-12)
// · 하단 메뉴 가운데 '입출고 등록'을 노란 원 버튼으로
// · 메뉴(홈) 맨 위에 인사 + 오늘 요약(입출고 · 콘크리트 재고 · 방문) 파란 띠 · 방문자 수는 여기로 옮김(입출고 등록 화면의 방문자 줄은 숨김)
// · 끄려면 index.html 에서 store-theme.css / store-theme.js 두 줄 삭제
(function () {
  "use strict";
  function me() { try { return (window.currentUser || (typeof currentUser !== "undefined" ? currentUser : "") || "").trim(); } catch (e) { return ""; } }
  function nameOf(id) { try { return (typeof USER_ID_NAMES !== "undefined" && USER_ID_NAMES[String(id).toLowerCase()]) || id; } catch (e) { return id; } }
  function today() { return typeof window.getTodayDateString === "function" ? window.getTodayDateString() : new Date().toISOString().slice(0, 10); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function centerNav() {
    var btns = document.querySelectorAll(".bottom-nav .nav-item");
    Array.prototype.forEach.call(btns, function (b) { if (/switchTab\('register'/.test(b.getAttribute("onclick") || "")) b.classList.add("st-center"); });
  }

  function greet() {
    var h = new Date().getHours();
    return h < 11 ? "좋은 아침이에요" : h < 17 ? "안녕하세요" : "오늘도 수고했어요";
  }
  function stats() {
    var t = today(), io = 0;
    try { (historyLogs || []).forEach(function (l) { if (String(l.date || "").slice(0, 10) === t) io++; }); } catch (e) {}
    var concrete = concreteList().length;
    var v = (document.querySelector(".val-visitor-today") || {}).textContent || "-";
    var tot = (document.querySelector(".val-visitor-total") || {}).textContent || "-";
    return { io: io, concrete: concrete, visit: v, total: tot };
  }
  // 자주 접속하는 아이디 순위 (최근 30일 접속 횟수 · 방문 기록 visit_events 기준)
  var rank = null, rankAt = 0, rankOpen = false;
  function client() { try { return typeof supabaseClient !== "undefined" ? supabaseClient : null; } catch (e) { return null; } }
  async function loadRank() {
    var c = client(); if (!c || !me()) return;
    if (rank && Date.now() - rankAt < 300000) return;
    rankAt = Date.now();
    try {
      var since = new Date(Date.now() - 30 * 86400000).toISOString(), cnt = {}, from = 0;
      for (var page = 0; page < 10; page++) {
        var r = await c.from("visit_events").select("login_id").gte("visited_at", since).range(from, from + 999);
        if (r.error) throw r.error;
        (r.data || []).forEach(function (x) { var k = String(x.login_id || "").toLowerCase(); if (k && k !== "test" && k !== "guest1") cnt[k] = (cnt[k] || 0) + 1; });
        if (!r.data || r.data.length < 1000) break;
        from += 1000;
      }
      rank = Object.keys(cnt).map(function (k) { return { id: k, n: cnt[k] }; }).sort(function (a, b) { return b.n - a.n || (a.id < b.id ? -1 : 1); });
    } catch (e) { rank = rank || []; }
    renderHello();
  }
  function rankHtml() {
    if (!rank || !rank.length) return '<div class="st-rank"><div class="st-rank-title">자주 접속 TOP</div><div class="st-rank-empty">' + (rank ? '기록 없음' : '불러오는 중…') + '</div></div>';
    var list = rank.slice(0, rankOpen ? 10 : 3), mine = me().toLowerCase();
    var medal = ["🥇", "🥈", "🥉"];
    return '<div class="st-rank" id="st-rank"><div class="st-rank-title">자주 접속 TOP<small>30일</small></div>' +
      list.map(function (x, i) {
        return '<div class="st-rank-row' + (x.id === mine ? ' me' : '') + '"><span class="st-rank-no">' + (medal[i] || (i + 1)) + '</span><span class="st-rank-nm">' + esc(nameOf(x.id)) + '</span><b>' + x.n + '</b></div>';
      }).join("") +
      (rank.length > 3 ? '<button type="button" class="st-rank-more" id="st-rank-more">' + (rankOpen ? '접기' : 'TOP 10 보기') + '</button>' : '') + '</div>';
  }

  // ---------- 콘크리트 재고: 창고에 재고가 있는데 최근 7일 동안 입고·출고가 한 번도 없는 아티클 ----------
  var IDLE_DAYS = 7;
  function pad8(v) { var d = String(v || "").replace(/\D/g, ""); return d && d.length <= 8 ? d.padStart(8, "0") : d; }
  function addDays(ds, n) { var p = String(ds).split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  var cCache = null, cKey = "";
  function concreteList() {
    var logs = (typeof historyLogs !== "undefined" && Array.isArray(historyLogs)) ? historyLogs : [];
    var key = logs.length + "|" + today();
    if (cCache && cKey === key) return cCache;
    var last = {}, map;
    logs.forEach(function (l) { var k = pad8(l.artNo || l.artno), d = String(l.date || "").slice(0, 10); if (k && d && (!last[k] || d > last[k])) last[k] = d; });
    try { map = typeof buildStockMap === "function" ? buildStockMap() : new Map(); } catch (e) { map = new Map(); }
    var cut = addDays(today(), -IDLE_DAYS), byArt = {};
    map.forEach(function (e, key2) {
      var k = pad8(e.artNo || key2), st = Number(e.currentStock) || 0; if (!k || st <= 0) return;
      var b = byArt[k] || (byArt[k] = { art: k, name: e.artName || "", stock: 0, loc: e.location || "" }); b.stock += st; if (!b.name && e.artName) b.name = e.artName;
    });
    var t0 = new Date(today()).getTime();
    cCache = Object.keys(byArt).map(function (k) { var x = byArt[k]; x.last = last[k] || ""; x.days = x.last ? Math.round((t0 - new Date(x.last).getTime()) / 86400000) : 999; return x; })
      .filter(function (x) { return !x.last || x.last < cut; })
      .sort(function (a, b) { return b.days - a.days || b.stock - a.stock; });
    cKey = key;
    return cCache;
  }
  function zl(z) { return typeof window.zoneLabel === "function" ? window.zoneLabel(z) : z; }
  function openConcrete() {
    var list = concreteList();
    var el = document.getElementById("st-concrete-sheet");
    if (!el) {
      el = document.createElement("div"); el.id = "st-concrete-sheet"; el.className = "tb-sheet-backdrop";
      el.innerHTML = '<div class="tb-sheet" role="dialog" aria-modal="true"><div class="tb-sheet-top"><span class="tb-sheet-step st-cc-step" id="st-cc-step"></span><button type="button" class="tb-sheet-close" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div><div class="tb-sheet-scroll" id="st-cc-body"></div></div>';
      el.addEventListener("click", function (e) {
        if (e.target === el || e.target.closest(".tb-sheet-close")) { closeConcrete(); return; }
        var it = e.target.closest(".st-cc-item"); if (it) { closeConcrete(); goStock(it.dataset.art); }
      });
      document.body.appendChild(el);
    }
    document.getElementById("st-cc-step").innerHTML = '<i class="fa-solid fa-cubes-stacked"></i> 콘크리트 재고 · ' + list.length + '개';
    var totalQty = list.reduce(function (a, x) { return a + x.stock; }, 0);
    document.getElementById("st-cc-body").innerHTML =
      '<div class="st-cc-help">창고에 재고가 있는데 <b>최근 ' + IDLE_DAYS + '일 동안 입고·출고가 한 번도 없는</b> 아티클이에요. 오래 멈춘 순서예요. · 총 <b>' + totalQty.toLocaleString() + '</b>개</div>' +
      (list.length ? '<div class="st-cc-list">' + list.map(function (x) {
        var thumb = typeof getProductThumbHtml === "function" ? getProductThumbHtml(x.art, x.name, 44) : "";
        return '<button type="button" class="st-cc-item" data-art="' + esc(x.art) + '">' + thumb +
          '<div class="st-cc-info"><div class="st-cc-name">' + esc(x.name || "(품명 없음)") + '</div>' +
          '<div class="st-cc-meta"><span class="st-cc-no">' + esc(x.art) + '</span>' + (x.loc && x.loc !== "미지정" ? '<span>' + esc(zl(x.loc)) + '</span>' : '') +
          '<span>마지막 ' + (x.last ? esc(x.last.slice(5).replace("-", "/")) : '기록 없음') + '</span></div></div>' +
          '<div class="st-cc-right"><b>' + x.stock + '<small>개</small></b><span class="st-cc-days">' + (x.days >= 999 ? '-' : x.days + '일째') + '</span></div></button>';
      }).join("") + '</div>' : '<div class="tb-empty">콘크리트 재고가 없어요. 모두 잘 움직이고 있어요 👍</div>');
    el.classList.add("active"); document.body.classList.add("tb-sheet-open");
    if (typeof loadProductThumbnails === "function") { try { loadProductThumbnails(); } catch (e) {} }
  }
  function closeConcrete() { var el = document.getElementById("st-concrete-sheet"); if (el) el.classList.remove("active"); document.body.classList.remove("tb-sheet-open"); }
  function goStock(art) {
    try {
      if (typeof switchTab === "function") switchTab("stock", document.getElementById("nav-stock-btn"));
      setTimeout(function () { var s2 = document.getElementById("stock-search"); if (s2) { s2.value = art; s2.dispatchEvent(new Event("input", { bubbles: true })); } }, 150);
    } catch (e) {}
  }

  function renderHello() {
    var menu = document.getElementById("tab-menu"); if (!menu || !me()) return;
    var box = document.getElementById("st-hello");
    if (!box) {
      box = document.createElement("div"); box.id = "st-hello"; box.className = "st-hello";
      var inner = menu.firstElementChild || menu; inner.insertBefore(box, inner.firstChild);
    }
    var d = new Date(), w = "일월화수목금토"[d.getDay()], s = stats();
    box.innerHTML = '<div class="st-hello-top"><div class="st-hello-text"><h3>' + greet() + ',<br><span class="st-hello-name">' + esc(nameOf(me())) + '님</span></h3>' +
      '<p>' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + w + '요일 · 송도 스토어</p><p>누적 방문 ' + esc(s.total) + '명</p></div>' + rankHtml() + '</div>' +
      '<div class="st-hello-stats">' +
        '<div><b>' + s.io + '</b><small>오늘 입출고</small></div>' +
        '<button type="button" class="st-stat-btn' + (s.concrete ? ' hot' : '') + '" id="st-concrete-btn"><b>' + s.concrete + '</b><small>콘크리트 재고 ›</small></button>' +
        '<div><b>' + esc(s.visit) + '</b><small>오늘 방문</small></div>' +
      '</div>';
  }

  function start() {
    centerNav();
    renderHello();
    document.addEventListener("click", function (e) {
      if (e.target.closest("#st-rank-more")) { rankOpen = !rankOpen; renderHello(); }
      if (e.target.closest("#st-concrete-btn")) openConcrete();
    });
    var rt = 0, rtimer = setInterval(function () { rt++; if (me() && client()) { clearInterval(rtimer); loadRank(); } else if (rt > 60) clearInterval(rtimer); }, 1000);
    setInterval(function () { if (!document.hidden) loadRank(); }, 300000);
    setInterval(function () { if (!document.hidden) renderHello(); }, 30000);
    var menu = document.getElementById("tab-menu");
    if (menu) new MutationObserver(function () { if (menu.classList.contains("active")) renderHello(); }).observe(menu, { attributes: true, attributeFilter: ["class"] });
    var tries = 0, t = setInterval(function () { tries++; renderHello(); if (me() || tries > 60) clearInterval(t); }, 1000);
    // 방문자 수·입출고가 바뀌면 바로 반영
    Array.prototype.forEach.call(document.querySelectorAll(".val-visitor-today, .val-visitor-total"), function (el) {
      new MutationObserver(function () { renderHello(); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
