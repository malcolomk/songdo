// perms.js — 권한 관리 한 화면 (jipar5, sunggwan 전용)
// · 아이디별 [매장 입고] [매장 재고 체크] 권한을 끄기 / 3시간 / 항상 으로 설정
// · 3시간은 다시 누르면 3시간 연장 · 서버(permission_list, *_access 표)와 실시간 동기화
(function () {
  "use strict";

  var MANAGERS = ["jipar5", "sunggwan"];
  var KINDS = [
    { key: "si", table: "store_inbound_access", label: "매장 입고", icon: "fa-dolly" },
    { key: "sc", table: "store_check_access", label: "매장 재고 체크", icon: "fa-store" }
  ];
  var state = { list: [], loading: false, q: "" };

  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function me() { try { return (window.currentUser || (typeof currentUser !== "undefined" ? currentUser : "") || "").trim(); } catch (e) { return ""; } }
  function isManager() { return MANAGERS.indexOf(me().toLowerCase()) !== -1; }
  function client() { try { return typeof supabaseClient !== "undefined" ? supabaseClient : null; } catch (e) { return null; } }
  function toast(m, t) { if (typeof showToast === "function") showToast(m, t || "info"); }
  function nameOf(id) { try { var m = typeof USER_ID_NAMES !== "undefined" ? USER_ID_NAMES : null; return (m && m[String(id).toLowerCase()]) || ""; } catch (e) { return ""; } }
  function leftText(iso) {
    var ms = new Date(iso).getTime() - Date.now(); if (!(ms > 0)) return "";
    var m = Math.ceil(ms / 60000), h = Math.floor(m / 60); m = m % 60;
    return (h ? h + "시간 " : "") + m + "분 남음";
  }
  function modeOf(u, k) {
    if (u[k + "_always"]) return "always";
    if (u[k + "_expires"] && new Date(u[k + "_expires"]).getTime() > Date.now()) return "timed";
    return "off";
  }

  // ---------- 메뉴 바로가기 타일 (관리자만) ----------
  function ensureTile() {
    var grid = document.querySelector("#tab-menu .menu-tile-grid") || document.querySelector(".menu-tile-grid");
    if (!grid) return;
    var t = document.getElementById("menu-tile-perms");
    if (!isManager()) { if (t) t.style.display = "none"; return; }
    if (!t) {
      t = document.createElement("a"); t.id = "menu-tile-perms"; t.className = "menu-tile";
      t.innerHTML = '<div class="menu-tile-icon" style="background:#ecfeff; color:#0e7490;"><i class="fa-solid fa-user-shield"></i></div><span class="menu-tile-text">권한 관리</span>';
      t.addEventListener("click", open);
      grid.appendChild(t);
    }
    t.style.display = "";
  }

  // ---------- 창 ----------
  function ensureSheet() {
    var m = document.getElementById("perm-sheet"); if (m) return m;
    m = document.createElement("div"); m.id = "perm-sheet"; m.className = "tb-sheet-backdrop";
    m.innerHTML = '<div class="tb-sheet perm-sheet-box" role="dialog" aria-modal="true">' +
      '<div class="tb-sheet-top"><span class="tb-sheet-step perm-step"><i class="fa-solid fa-user-shield"></i> 권한 관리</span><button type="button" class="tb-sheet-close" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div>' +
      '<div class="tb-sheet-scroll"><div class="perm-help"><b>3시간</b>: 켜고 3시간 뒤 자동으로 꺼져요 (다시 누르면 3시간 연장). <b>항상</b>: 끌 때까지 계속 가능해요. jipar5, sunggwan는 항상 가능해요.</div>' +
      '<div class="perm-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="perm-q" placeholder="이름 또는 아이디 검색"></div>' +
      '<div id="perm-guest" class="perm-guest"></div><div id="perm-summary" class="perm-summary"></div><div id="perm-list"></div></div></div>';
    m.addEventListener("click", function (e) { if (e.target === m || e.target.closest(".tb-sheet-close")) close(); });
    document.body.appendChild(m);
    m.querySelector("#perm-q").addEventListener("input", function (e) { state.q = e.target.value.trim().toLowerCase(); render(); });
    m.querySelector("#perm-list").addEventListener("click", onClick);
    m.querySelector("#perm-summary").addEventListener("click", function (e) { var b = e.target.closest("[data-ps]"); if (!b) return; state.sortSeen = b.dataset.ps === "seen"; render(); });
    return m;
  }
  async function open() {
    if (!isManager()) { toast("권한 관리는 jipar5, sunggwan만 할 수 있어요.", "warning"); return; }
    ensureSheet().classList.add("active"); document.body.classList.add("tb-sheet-open");
    document.getElementById("perm-list").innerHTML = '<div class="tb-empty">불러오는 중…</div>';
    await load();
  }
  function close() { var m = document.getElementById("perm-sheet"); if (m) m.classList.remove("active"); document.body.classList.remove("tb-sheet-open"); }
  function isOpen() { var m = document.getElementById("perm-sheet"); return !!(m && m.classList.contains("active")); }

  // ---------- 게스트 계정(guest1) 켜고 끄기 ----------
  var guestOn = null;
  async function loadGuest() {
    var c = client(); if (!c) return;
    try { var r = await c.rpc("guest_login_visible"); guestOn = r.error ? null : !!r.data; } catch (e) { guestOn = null; }
    renderGuest();
  }
  function renderGuest() {
    var box = document.getElementById("perm-guest"); if (!box) return;
    if (guestOn === null) { box.innerHTML = '<div class="perm-guest-row off"><div><b><i class="fa-solid fa-user-group"></i> 게스트 계정 (guest1)</b><small>DB 설정(24_게스트계정_켜고끄기.sql)을 먼저 실행해 주세요.</small></div></div>'; return; }
    box.innerHTML = '<div class="perm-guest-row' + (guestOn ? ' on' : ' off') + '"><div><b><i class="fa-solid fa-user-group"></i> 게스트 계정 (guest1)</b>' +
      '<small>' + (guestOn ? '켜짐 · 로그인 화면에 안내가 보이고 로그인할 수 있어요' : '꺼짐 · 안내가 숨겨지고 로그인도 막혀 있어요') + '</small></div>' +
      '<label class="switch-toggle si-switch"><input type="checkbox" id="perm-guest-sw"' + (guestOn ? ' checked' : '') + '><span class="slider-toggle"></span></label></div>';
    document.getElementById("perm-guest-sw").addEventListener("change", async function (e) {
      var on = e.target.checked, c = client(); e.target.disabled = true;
      if (!on && !confirm("게스트 계정을 끌까요?\n지금 게스트로 로그인된 기기도 로그아웃돼요.")) { e.target.checked = true; e.target.disabled = false; return; }
      try {
        var r = await c.rpc("set_guest_login", { p_on: on });
        if (r.error) throw r.error;
        guestOn = on; toast("게스트 계정을 " + (on ? "켰어요. 로그인 화면에 안내가 보여요." : "껐어요."), on ? "success" : "info");
      } catch (err) {
        var msg = String((err && err.message) || err);
        toast(/set_guest_login|schema cache|404/i.test(msg) ? "DB 설정(24_게스트계정_켜고끄기.sql)을 먼저 실행해 주세요." : "변경 실패: " + msg, "danger");
      }
      renderGuest();
    });
  }

  async function load() {
    var c = client(); if (!c || state.loading) return;
    loadGuest();
    state.loading = true;
    try {
      var r = await c.rpc("permission_list");
      if (r.error) throw r.error;
      await Promise.all([loadSeen(), loadInactive()]);
      state.list = (r.data || []).filter(function (u) { return u.app_role !== "viewer" && String(u.login_id).toLowerCase() !== "test"; });
      // 정지된 아이디는 permission_list 에서 빠지므로, 정지 목록(inactive_status)에서 다시 넣어 줌 → 목록에서 사라지지 않게
      if (state.inactive) {
        var have = {}; state.list.forEach(function (u) { have[String(u.login_id).toLowerCase()] = true; });
        Object.keys(state.inactive).forEach(function (k) {
          var x = state.inactive[k]; if (!x.blocked || have[k] || k === "test" || k === "guest1") return;
          state.list.push({ login_id: x.login_id, app_role: "staff", si_always: false, sc_always: false, _blocked: true });
        });
        state.list.sort(function (a, b) { return String(a.login_id).toLowerCase() < String(b.login_id).toLowerCase() ? -1 : 1; });
      }
      render();
    } catch (e) {
      var msg = String((e && e.message) || e);
      document.getElementById("perm-list").innerHTML = '<div class="tb-empty">목록을 불러오지 못했어요.<br><small>' +
        (/permission_list|schema cache|does not exist|404/i.test(msg) ? "DB 설정(19_권한관리_한화면.sql)을 먼저 실행해 주세요." : esc(msg)) + '</small></div>';
    } finally { state.loading = false; }
  }

  // ---------- 아이디별 최근 접속 · 로그인 ----------
  state.seen = null; state.sortSeen = false;
  async function loadSeen() {
    var c = client(); if (!c) return;
    try {
      var r = await c.rpc("user_last_seen");
      if (r.error) { state.seen = { _err: String(r.error.message) }; return; }
      state.seen = {}; (r.data || []).forEach(function (x) { state.seen[String(x.login_id).toLowerCase()] = x; });
    } catch (e) { state.seen = { _err: String(e) }; }
  }
  function ago(iso) {
    if (!iso) return null;
    var d = new Date(iso), now = new Date(), two = function (n) { return String(n).padStart(2, "0"); };
    var day0 = function (x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()); };
    var days = Math.round((day0(now) - day0(d)) / 86400000), hm = two(d.getHours()) + ":" + two(d.getMinutes());
    var text = days === 0 ? "오늘 " + hm : days === 1 ? "어제 " + hm : (d.getMonth() + 1) + "/" + d.getDate() + " (" + days + "일 전)";
    return { text: text, days: days };
  }
  function seenHtml(id) {
    if (!state.seen) return "";
    if (state.seen._err) return /user_last_seen|schema cache|404/i.test(state.seen._err) ? '<div class="perm-seen none">최근 접속은 DB 설정(25_아이디별_최근접속.sql)을 실행하면 보여요.</div>' : "";
    var x = state.seen[String(id).toLowerCase()] || {};
    var v = ago(x.last_visit), l = ago(x.last_sign_in);
    var cls = !v ? " none" : v.days === 0 ? " today" : v.days >= 14 ? " old" : "";
    return '<div class="perm-seen' + cls + '"><i class="fa-regular fa-clock"></i> 최근 접속 <b>' + (v ? esc(v.text) : "기록 없음") + '</b>' +
      (x.visits_30d ? '<span>· 30일 ' + x.visits_30d + '회</span>' : '') +
      (l ? '<span>· 로그인 ' + esc(l.text) + '</span>' : '') + '</div>';
  }
  // ---------- 미접속 경고 · 차단 (27번 SQL) ----------
  state.inactive = null;
  async function loadInactive() {
    var c = client(); if (!c) return;
    try { var r = await c.rpc("inactive_status"); state.inactive = r.error ? null : {}; if (!r.error) (r.data || []).forEach(function (x) { state.inactive[String(x.login_id).toLowerCase()] = x; }); }
    catch (e) { state.inactive = null; }
  }
  function warnHtml(id) {
    var x = state.inactive && state.inactive[String(id).toLowerCase()];
    if (!x) return "";
    if (x.blocked) return '<span class="perm-warn blocked"><i class="fa-solid fa-ban"></i> 정지됨</span>' +
      '<button type="button" class="perm-unblock sm" data-unblock="' + esc(x.login_id) + '">정지 해제</button>';
    if (!x.warn_count) return "";
    return '<span class="perm-warn">미접속 경고 ' + x.warn_count + '회</span>';
  }
  function blockedHtml() {
    if (!state.inactive) return '<div class="perm-blocked none warn"><i class="fa-solid fa-triangle-exclamation"></i> 정지된 아이디를 확인할 수 없어요 <small>Supabase에서 DB설정/31번 SQL을 실행하면 정지된 아이디와 [정지 해제] 버튼이 여기 나와요</small></div>';
    var list = Object.keys(state.inactive).map(function (k) { return state.inactive[k]; }).filter(function (x) { return x.blocked; });
    if (!list.length) return '<div class="perm-blocked none"><i class="fa-solid fa-circle-check"></i> 정지된 아이디 없음 <small>정지되면 여기와 아이디 옆에 [정지 해제] 버튼이 나와요</small></div>';
    return '<div class="perm-blocked"><div class="perm-blocked-title"><i class="fa-solid fa-ban"></i> 정지된 아이디 ' + list.length + '명</div>' +
      list.map(function (x) {
        var d = x.blocked_at ? new Date(x.blocked_at) : null;
        return '<div class="perm-blocked-row"><div><b>' + esc(nameOf(x.login_id) || x.login_id) + '</b> <span class="perm-id">' + esc(x.login_id) + '</span>' +
          '<small>' + (d ? (d.getMonth() + 1) + '/' + d.getDate() + ' 정지 · ' : '') + '미접속 경고 ' + (x.warn_count || 0) + '회</small></div>' +
          '<button type="button" class="perm-unblock" data-unblock="' + esc(x.login_id) + '">정지 해제</button></div>';
      }).join("") + '</div>';
  }
  async function unblock(id) {
    var c = client(); if (!c || !isManager()) return;
    try {
      var r = await c.rpc("unblock_user", { p_login_id: id });
      if (r.error) throw r.error;
      toast((nameOf(id) || id) + " 정지를 해제했어요. 경고 횟수도 0으로 돌렸어요.", "success");
      await load();
    } catch (e) { toast("차단 해제 실패: " + ((e && e.message) || e), "danger"); }
  }
  function lastVisitMs(u) { var x = state.seen && !state.seen._err && state.seen[String(u.login_id).toLowerCase()]; return x && x.last_visit ? new Date(x.last_visit).getTime() : 0; }

  function render() {
    var box = document.getElementById("perm-list"); if (!box) return;
    var list = state.list.filter(function (u) {
      if (!state.q) return true;
      return String(u.login_id).toLowerCase().indexOf(state.q) !== -1 || nameOf(u.login_id).indexOf(state.q) !== -1;
    });
    if (state.sortSeen) list = list.slice().sort(function (a, b) { return lastVisitMs(b) - lastVisitMs(a); });
    var sum = KINDS.map(function (k) {
      var n = state.list.filter(function (u) { return MANAGERS.indexOf(String(u.login_id).toLowerCase()) !== -1 || modeOf(u, k.key) !== "off"; }).length;
      return '<span><i class="fa-solid ' + k.icon + '"></i> ' + k.label + ' <b>' + n + '</b>명</span>';
    }).join("");
    document.getElementById("perm-summary").innerHTML = sum + '<span class="perm-sort"><button type="button" data-ps="name" class="' + (state.sortSeen ? '' : 'on') + '">아이디순</button><button type="button" data-ps="seen" class="' + (state.sortSeen ? 'on' : '') + '">최근 접속순</button></span>';
    if (!list.length) { box.innerHTML = blockedHtml() + '<div class="tb-empty">검색 결과가 없어요.</div>'; return; }
    box.innerHTML = blockedHtml() + list.map(function (u) {
      var id = String(u.login_id), mgr = MANAGERS.indexOf(id.toLowerCase()) !== -1, nm = nameOf(id);
      var rows = KINDS.map(function (k) {
        if (mgr) return '<div class="perm-kind"><span class="perm-kind-label"><i class="fa-solid ' + k.icon + '"></i> ' + k.label + '</span><span class="perm-fixed">관리자 · 항상</span></div>';
        var mode = modeOf(u, k.key), left = mode === "timed" ? leftText(u[k.key + "_expires"]) : "";
        function seg(m, label) { return '<button type="button" class="perm-seg ' + m + (mode === m ? " on" : "") + '" data-id="' + esc(id) + '" data-k="' + k.key + '" data-m="' + m + '">' + label + '</button>'; }
        return '<div class="perm-kind"><span class="perm-kind-label"><i class="fa-solid ' + k.icon + '"></i> ' + k.label +
          (left ? '<small class="perm-left">' + esc(left) + '</small>' : '') + '</span>' +
          '<div class="perm-segs">' + seg("off", "끄기") + seg("timed", mode === "timed" ? "3시간 연장" : "3시간") + seg("always", "항상") + '</div></div>';
      }).join("");
      var any = mgr || KINDS.some(function (k) { return modeOf(u, k.key) !== "off"; });
      return '<div class="perm-row' + (any ? " on" : "") + '"><div class="perm-who"><b>' + esc(nm || id) + '</b>' + (nm ? '<span class="perm-id">' + esc(id) + '</span>' : '') +
        (mgr ? '<span class="si-tag">관리자</span>' : u.app_role === "admin" ? '<span class="si-tag gray">admin</span>' : '') + warnHtml(id) +
        (mgr ? '' : '<button type="button" class="perm-pw-btn" data-pw="' + esc(id) + '"><i class="fa-solid fa-key"></i> 비밀번호 초기화</button>') + '</div>' + seenHtml(id) + rows + '</div>';
    }).join("");
  }

  // ---------- 비밀번호 초기화 ----------
  var DEFAULT_PW = "songdo522";   // 초기화하면 이 기본 비밀번호로 바뀜
  function ensurePwDlg() {
    var d = document.getElementById("perm-pw-dlg"); if (d) return d;
    d = document.createElement("div"); d.id = "perm-pw-dlg"; d.className = "perm-pw-backdrop";
    d.innerHTML = '<div class="perm-pw-box" role="dialog" aria-modal="true"><div id="perm-pw-body"></div></div>';
    d.addEventListener("click", function (e) { if (e.target === d) closePw(); });
    document.body.appendChild(d); return d;
  }
  function closePw() { var d = document.getElementById("perm-pw-dlg"); if (d) d.classList.remove("active"); }
  function openPw(id) {
    var who = nameOf(id) ? nameOf(id) + " (" + id + ")" : id;
    ensurePwDlg().classList.add("active");
    document.getElementById("perm-pw-body").innerHTML =
      '<div class="perm-pw-title"><i class="fa-solid fa-key"></i> 비밀번호 초기화</div>' +
      '<div class="perm-pw-who"><b>' + esc(who) + '</b>의 비밀번호를 기본 비밀번호로 바꿀까요?</div>' +
      '<div class="perm-pw-show base">' + DEFAULT_PW + '</div>' +
      '<div class="perm-pw-note"><i class="fa-solid fa-circle-info"></i> 바꾸면 그 아이디로 로그인된 기기는 모두 로그아웃돼요.</div>' +
      '<div class="perm-pw-actions"><button type="button" class="perm-pw-cancel" id="perm-pw-cancel">취소</button><button type="button" class="perm-pw-ok" id="perm-pw-ok">초기화</button></div>';
    document.getElementById("perm-pw-cancel").onclick = closePw;
    document.getElementById("perm-pw-ok").onclick = function () { doReset(id, who); };
  }
  async function doReset(id, who) {
    var pw = DEFAULT_PW;
    var c = client(); if (!c || !isManager()) return;
    var ok = document.getElementById("perm-pw-ok"); ok.disabled = true; ok.textContent = "초기화 중…";
    try {
      var r = await c.rpc("admin_reset_password", { p_login_id: id, p_new_password: pw });
      if (r.error) throw r.error;
      document.getElementById("perm-pw-body").innerHTML =
        '<div class="perm-pw-title ok"><i class="fa-solid fa-circle-check"></i> 초기화 완료</div>' +
        '<div class="perm-pw-who"><b>' + esc(who) + '</b>의 비밀번호가 기본 비밀번호로 바뀌었어요.</div>' +
        '<div class="perm-pw-show">' + esc(pw) + '</div>' +
        '<div class="perm-pw-note"><i class="fa-solid fa-shield-halved"></i> 기본 비밀번호는 모두가 아는 번호라, 로그인한 뒤 바로 로그인 화면의 <b>비밀번호 재설정</b>에서 본인 비밀번호로 바꾸게 해 주세요.</div>' +
        '<div class="perm-pw-actions"><button type="button" class="perm-pw-ok" id="perm-pw-close">닫기</button></div>';
      document.getElementById("perm-pw-close").onclick = closePw;
    } catch (e) {
      var msg = String((e && e.message) || e);
      toast(/admin_reset_password|schema cache|404/i.test(msg) ? "DB 설정(21_비밀번호_초기화.sql)을 먼저 실행해 주세요." : "초기화 실패: " + msg, "danger");
      ok.disabled = false; ok.textContent = "초기화";
    }
  }

  async function onClick(e) {
    var ub = e.target.closest("[data-unblock]"); if (ub) { ub.disabled = true; unblock(ub.dataset.unblock); return; }
    var pwb = e.target.closest(".perm-pw-btn"); if (pwb) { if (isManager()) openPw(pwb.dataset.pw); return; }
    var b = e.target.closest(".perm-seg"); if (!b || b.disabled) return;
    var id = b.dataset.id, kind = KINDS.find(function (k) { return k.key === b.dataset.k; }), m = b.dataset.m;
    var u = state.list.find(function (x) { return x.login_id === id; }); if (!u || !kind) return;
    var cur = modeOf(u, kind.key);
    if (cur === m && m !== "timed") return;
    var c = client(); if (!c || !isManager()) return;
    b.closest(".perm-segs").querySelectorAll("button").forEach(function (x) { x.disabled = true; });
    var row = { login_id: id, updated_by: me(), enabled: m === "timed", always: m === "always" };
    var r = await c.from(kind.table).upsert([row], { onConflict: "login_id" });
    if (r.error) { toast("권한 변경 실패: " + r.error.message, "danger"); render(); return; }
    var who = (nameOf(id) || id);
    toast(who + " · " + kind.label + " " + (m === "off" ? "껐어요" : m === "always" ? "항상 가능으로 바꿨어요" : cur === "timed" ? "3시간 연장했어요" : "켰어요 (3시간)"), m === "off" ? "info" : "success");
    await load();
    try { if (window.StoreInboundAccess) window.StoreInboundAccess.check(); } catch (e2) {}
  }

  // ---------- 시작 ----------
  function init() {
    var tries = 0, boot = setInterval(function () {
      tries++;
      ensureTile();
      if (client() && me()) {
        clearInterval(boot); ensureTile();
        KINDS.forEach(function (k) {
          try { client().channel("perm:" + k.table).on("postgres_changes", { event: "*", schema: "public", table: k.table }, function () { if (isOpen()) load(); }).subscribe(); } catch (e) {}
        });
      } else if (tries > 120) clearInterval(boot);
    }, 1000);
    // 로그인 아이디가 바뀌면 타일 다시 판단 · 열려 있으면 남은 시간 갱신
    setInterval(function () { ensureTile(); if (isOpen() && !document.hidden) render(); }, 30000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) ensureTile(); });
  }
  window.PermAdmin = { open: open, close: close, reload: load };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
