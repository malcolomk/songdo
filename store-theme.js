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
  // 순위 박스 (매월 1일 리셋 · 한국 시간)
  //  [입출고]   이번 달 입고·출고 등록 건수 (historyLogs · 등록한 사람 기준)
  //  [Test Buy] 이번 달 완료한 Test Buy 횟수 (test_buy_sessions · 완료한 사람 기준)
  //  [MFAQ]     이번 달 MFAQ 등록 건수 (mfaq_events · 새 질문 등록 + 이미 있던 질문 +1 모두 포함)
  var tbRank = null, mfRank = null, rankAt = 0, rankOpen = false, rankMode = "io";
  try { var sm = localStorage.getItem("st_rank_mode"); if (sm === "tb" || sm === "mfaq") rankMode = sm; } catch (e) {}
  var ioCache = null, ioKey = "";
  function ioRank() {
    var logs = (typeof historyLogs !== "undefined" && Array.isArray(historyLogs)) ? historyLogs : [];
    var m0 = monthStartDay(), key = logs.length + "|" + m0 + "|" + (logs[0] && (logs[0].id || logs[0].date) || "");
    if (ioCache && ioKey === key) return ioCache;
    if (!logs.length) return null;
    var cnt = {};
    logs.forEach(function (l) {
      if (l.type !== "입고" && l.type !== "출고") return;
      var d = String(l.date || "").slice(0, 10); if (d < m0) return;
      var k = String(l.user || "").trim().toLowerCase(); if (!k || k === "test" || k === "guest1" || k === "system" || k === "-") return;
      cnt[k] = (cnt[k] || 0) + 1;
    });
    ioKey = key; ioCache = toList(cnt);
    return ioCache;
  }
  function client() { try { return typeof supabaseClient !== "undefined" ? supabaseClient : null; } catch (e) { return null; } }
  function toList(cnt) { return Object.keys(cnt).map(function (k) { return { id: k, n: cnt[k] }; }).sort(function (a, b) { return b.n - a.n || (a.id < b.id ? -1 : 1); }); }
  async function countPaged(c, table, col, apply, keyFn) {
    var cnt = {}, from = 0;
    for (var page = 0; page < 10; page++) {
      var r = await apply(c.from(table).select(col)).range(from, from + 999);
      if (r.error) throw r.error;
      (r.data || []).forEach(function (x) { var k = String((keyFn ? keyFn(x) : x[col]) || "").toLowerCase(); if (k && k !== "test" && k !== "guest1" && k !== "system" && k !== "-") cnt[k] = (cnt[k] || 0) + 1; });
      if (!r.data || r.data.length < 1000) break;
      from += 1000;
    }
    return toList(cnt);
  }
  function kstNow() { return new Date(Date.now() + 9 * 3600000); }
  function monthStartIso() { var k = kstNow(); return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), 1) - 9 * 3600000).toISOString(); }
  function monthStartDay() { var k = kstNow(); return k.getUTCFullYear() + "-" + String(k.getUTCMonth() + 1).padStart(2, "0") + "-01"; }
  // 관리자(앱의 관리자 아이디)만 전체 순위를 봄
  function isRankAdmin() {
    try { if (window.isAdminUser === true) return true; } catch (e) {}
    try { var u = me().toLowerCase(); return typeof ADMIN_USERS !== "undefined" && ADMIN_USERS.some(function (x) { return String(x).toLowerCase() === u; }); } catch (e) { return false; }
  }
  var rankMonth = "";
  async function loadRank(force) {
    var curM = monthStartIso(); if (rankMonth && rankMonth !== curM) { rankAt = 0; tbRank = null; mfRank = null; } rankMonth = curM;
    var c = client(); if (!c || !me()) return;
    if (!force && tbRank && mfRank && Date.now() - rankAt < 300000) return;
    rankAt = Date.now();
    try { tbRank = await countPaged(c, "test_buy_sessions", "completed_by,created_by", function (q) { return q.eq("status", "done").gte("completed_at", curM); }, function (x) { return x.completed_by || x.created_by; }); } catch (e) { tbRank = tbRank || []; }
    try { mfRank = await countPaged(c, "mfaq_events", "user", function (q) { return q.gte("event_date", monthStartDay()); }); } catch (e) { mfRank = mfRank || []; }
    renderHello();
  }
  function rankHtml() {
    var mode = rankMode, mf = mode === "mfaq";
    var data = mode === "io" ? ioRank() : mf ? mfRank : tbRank, unit = mode === "tb" ? "회" : "건";
    function tab(k, label) { return '<button type="button" class="st-rank-tab' + (mode === k ? ' on' : '') + '" data-rank="' + k + '">' + label + '</button>'; }
    var tabs = '<div class="st-rank-tabs">' + tab("io", "입출고") + tab("tb", "Test Buy") + tab("mfaq", "MFAQ") + '</div>';
    var head = tabs + '<div class="st-rank-title">' + (mode === "io" ? '입출고 TOP' : mf ? 'MFAQ TOP' : 'Test Buy TOP') + '<small>' + (kstNow().getUTCMonth() + 1) + '월</small></div>';
    if (!data || !data.length) return '<div class="st-rank" id="st-rank">' + head + '<div class="st-rank-empty">' + (data ? '이번 달 ' + (mode === "io" ? '입출고' : mf ? 'MFAQ' : 'Test Buy') + ' 기록 없음' : '불러오는 중…') + '</div></div>';
    var mine = me().toLowerCase(), medal = ["🥇", "🥈", "🥉"];
    if (!isRankAdmin()) {
      // 일반 사용자: 1등만 보이고, [내 순위 보기]를 누르면 내 순위만 보여 줌 (다른 사람 순위는 안 보임)
      var top = data[0], myIdx = -1;
      for (var i = 0; i < data.length; i++) if (data[i].id === mine) { myIdx = i; break; }
      var myRow = '';
      if (rankOpen) {
        myRow = myIdx === 0 ? '<div class="st-rank-mine">내가 1등이에요! 🎉</div>'
          : myIdx > 0 ? '<div class="st-rank-mine"><span>내 순위</span><b class="st-rank-mine-no">' + (myIdx + 1) + '위</b><b class="st-rank-mine-n" data-u="' + unit + '">' + data[myIdx].n + '</b></div>' +
                        '<div class="st-rank-gap">1등까지 ' + (top.n - data[myIdx].n) + unit + '</div>'
          : '<div class="st-rank-mine none">이번 달 기록이 아직 없어요</div>';
      }
      return '<div class="st-rank ' + rankMode + ' locked" id="st-rank">' + head +
        '<div class="st-rank-row' + (top.id === mine ? ' me' : '') + '"><span class="st-rank-no">🥇</span><span class="st-rank-nm">' + esc(nameOf(top.id)) + '</span><b data-u="' + unit + '">' + top.n + '</b></div>' +
        myRow +
        '<button type="button" class="st-rank-more" id="st-rank-more">' + (rankOpen ? '접기' : '내 순위 보기') + '</button></div>';
    }
    var list = data.slice(0, rankOpen ? 10 : 3);
    return '<div class="st-rank ' + rankMode + '" id="st-rank">' + head +
      list.map(function (x, i) {
        return '<div class="st-rank-row' + (x.id === mine ? ' me' : '') + '"><span class="st-rank-no">' + (medal[i] || (i + 1)) + '</span><span class="st-rank-nm">' + esc(nameOf(x.id)) + '</span><b data-u="' + unit + '">' + x.n + '</b></div>';
      }).join("") +
      (data.length > 3 ? '<button type="button" class="st-rank-more" id="st-rank-more">' + (rankOpen ? '접기' : 'TOP 10 보기') + '</button>' : '') + '</div>';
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

  // 겨울 눈사람 (11~2월) · 인사말과 순위 박스 사이
  function snowmanHtml() {
    var m = new Date().getMonth(); if (m > 1 && m < 10) return "";
    // 슬픈데 킹받는 눈사람: 폭포 눈물 + 콧물 풍선 + 삐죽 떨리는 입 + 머리 위 먹구름 + 흐느끼며 들썩
    return '<div class="st-snowman sd" aria-hidden="true">' +
      '<i class="st-sf f1"></i><i class="st-sf f2"></i><i class="st-sf f4"></i>' +
      '<div class="st-sm-cloud"><span></span><i class="r1"></i><i class="r2"></i><i class="r3"></i></div>' +
      '<div class="st-sm-bubble">성희,선미<br>보고 싶따 ㅜㅜ</div>' +
      '<svg viewBox="0 0 80 100" class="st-sm-body">' +
        '<defs><radialGradient id="stSmShade" cx="35%" cy="30%" r="75%"><stop offset="60%" stop-color="#fff" stop-opacity="0"/><stop offset="100%" stop-color="#93c5fd" stop-opacity=".55"/></radialGradient></defs>' +
        '<ellipse cx="40" cy="95" rx="24" ry="4" fill="rgba(0,0,0,.2)"/>' +
        '<ellipse class="st-sm-puddle" cx="40" cy="95" rx="10" ry="2.2" fill="#7dd3fc" opacity=".75"/>' +
        '<g class="st-sm-sob">' +
          '<g class="st-sm-arm-l"><line x1="22" y1="64" x2="9" y2="78" stroke="#7a4a21" stroke-width="2.6" stroke-linecap="round"/><line x1="12" y1="75" x2="7" y2="73" stroke="#7a4a21" stroke-width="2" stroke-linecap="round"/></g>' +
          '<g class="st-sm-arm-r"><line x1="57" y1="62" x2="52" y2="46" stroke="#7a4a21" stroke-width="2.6" stroke-linecap="round"/><line x1="53" y1="49" x2="57" y2="45" stroke="#7a4a21" stroke-width="2" stroke-linecap="round"/></g>' +
          '<circle cx="40" cy="76" r="19" fill="#fff"/><circle cx="40" cy="76" r="19" fill="url(#stSmShade)"/>' +
          '<circle cx="40" cy="70" r="1.9" fill="#1f2937"/><circle cx="40" cy="78" r="1.9" fill="#1f2937"/><circle cx="40" cy="86" r="1.9" fill="#1f2937"/>' +
          '<path d="M25 57 Q40 64 55 57 L55 61 Q40 68 25 61 Z" fill="#64748b"/>' +
          '<g class="st-sm-head">' +
            '<circle cx="40" cy="46" r="15" fill="#fff"/><circle cx="40" cy="46" r="15" fill="url(#stSmShade)"/>' +
            // 축 처진 눈썹
            '<path d="M29 37 L36 35" stroke="#1f2937" stroke-width="1.8" stroke-linecap="round"/><path d="M44 35 L51 37" stroke="#1f2937" stroke-width="1.8" stroke-linecap="round"/>' +
            // 글썽글썽 큰 눈 (반짝이 2개)
            '<circle cx="33.5" cy="42" r="3.6" fill="#1f2937"/><circle cx="46.5" cy="42" r="3.6" fill="#1f2937"/>' +
            '<circle cx="34.8" cy="40.6" r="1.4" fill="#fff"/><circle cx="32.4" cy="43.3" r=".7" fill="#fff"/>' +
            '<circle cx="47.8" cy="40.6" r="1.4" fill="#fff"/><circle cx="45.4" cy="43.3" r=".7" fill="#fff"/>' +
            '<path d="M29.8 44.5 Q33.5 46.6 37.2 44.5" stroke="#7dd3fc" stroke-width="1.4" fill="none"/><path d="M42.8 44.5 Q46.5 46.6 50.2 44.5" stroke="#7dd3fc" stroke-width="1.4" fill="none"/>' +
            // 폭포 눈물
            '<path class="st-sm-tear tl" d="M31 45 Q28 52 23 58" stroke="#7dd3fc" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-dasharray="3 3"/>' +
            '<path class="st-sm-tear tr" d="M49 45 Q52 52 57 58" stroke="#7dd3fc" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-dasharray="3 3"/>' +
            // 당근 코 (축 처짐) + 콧물 풍선
            '<path d="M40 47 L48 52 L40 50 Z" fill="#f97316"/>' +
            '<circle class="st-sm-snot" cx="38" cy="50.5" r="3.2" fill="#bae6fd" fill-opacity=".6" stroke="#7dd3fc" stroke-width=".6"/>' +
            // 삐죽 떨리는 입
            '<path class="st-sm-mouth" d="M34 56 Q36 53.5 38 55.5 Q40 53 42 55.5 Q44 53.5 46 56" stroke="#1f2937" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
            // 비뚤어진 모자
            '<g class="st-sm-hat"><rect x="26" y="28" width="28" height="4" rx="1.5" fill="#1f2937"/><rect x="31" y="11" width="18" height="18" rx="2" fill="#1f2937"/><rect x="31" y="24" width="18" height="3.5" fill="#475569"/></g>' +
          '</g>' +
        '</g>' +
      '</svg></div>';
  }



  function renderHello() {
    var menu = document.getElementById("tab-menu"); if (!menu || !me()) return;
    var box = document.getElementById("st-hello");
    if (!box) {
      box = document.createElement("div"); box.id = "st-hello"; box.className = "st-hello";
      var inner = menu.firstElementChild || menu; inner.insertBefore(box, inner.firstChild);
    }
    var d = new Date(), w = "일월화수목금토"[d.getDay()], s = stats();
    var html = '<div class="st-hello-top">' + snowmanHtml() + '<div class="st-hello-text"><h3>' + greet() + ',<br><span class="st-hello-name">' + esc(nameOf(me())) + '님</span></h3>' +
      '<p>' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + w + '요일 · 송도 스토어</p><p>누적 방문 ' + esc(s.total) + '명</p></div>' + rankHtml() + '</div>' +
      '<div class="st-hello-stats">' +
        '<div><b>' + s.io + '</b><small>오늘 입출고</small></div>' +
        '<button type="button" class="st-stat-btn' + (s.concrete ? ' hot' : '') + '" id="st-concrete-btn"><b>' + s.concrete + '</b><small>콘크리트 재고 ›</small></button>' +
        '<div><b>' + esc(s.visit) + '</b><small>오늘 방문</small></div>' +
      '</div>';
    if (box._html !== html) { box._html = html; box.innerHTML = html; }   // 내용이 같으면 다시 그리지 않음 (눈사람 움직임 끊기지 않게)
  }

  function start() {
    centerNav();
    renderHello();
    document.addEventListener("click", function (e) {
      if (e.target.closest("#st-rank-more")) { rankOpen = !rankOpen; renderHello(); }
      var rt = e.target.closest(".st-rank-tab");
      if (rt) { var rk = rt.getAttribute("data-rank"); rankMode = (rk === "tb" || rk === "mfaq") ? rk : "io"; rankOpen = false; try { localStorage.setItem("st_rank_mode", rankMode); } catch (x) {} renderHello(); }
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
