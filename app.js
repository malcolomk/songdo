const supabaseUrl = "https://zblzdqwqxagqnkrojyda.supabase.co";

const supabaseKey = "sb_publishable_rV-ZqhhA4pxsIN_9NhPEcg_EoiM_xo1";

// 앱 버전 (YYYYMMDD). 저장 방식이 크게 바뀌어 예전 화면을 막아야 할 때 올리고, 서버 min_client_version 도 같이 올림
const APP_VERSION = "20261014";

let supabaseClient = null;
try {
  if (typeof supabase !== "undefined" && supabase.createClient) {
    supabaseClient = supabase.createClient(
      supabaseUrl,
      supabaseKey,
      // 서버가 예전 버전 화면의 저장을 막을 수 있도록 앱 버전을 함께 보냄 (DB설정/15_예전버전_저장차단.sql)
      { global: { headers: { "x-app-version": APP_VERSION } } }
    );
  }
} catch (err) {
  console.warn("Supabase initialization skipped or failed:", err);
}

// Mobile Warehouse Inventory App Logic (Optimized + Top 10 Dashboard + Order Requests + Role Permissions)

// --- Allowed User IDs List ---
const ALLOWED_USER_IDS = [
  "amseo",
  "sulee21", "jocho16", "jipar5", "hycho30", "julee33", 
  "tabae3", "goyoo", "suahn2", "yehan1", "secho12",
  "junkoo", "minjong", "micho51", "sekim63", "szpar19", 
  "sukim68", "yonoh", "yocho36",
  "guest1", // 게스트 (공용 · 일반 직원과 같은 권한 · 비밀번호 songdo522)
  "test"   // 기능 시험용 (기록은 DB설정/8_test계정_기록정리.sql 로 한 번에 지울 수 있음)
];

// --- Designated Admin Users List ---
const ADMIN_USERS = ["jipar5", "hycho30", "junkoo", "minjong", "julee33"];

// --- Supabase Auth: 로그인 아이디 → 내부용 이메일 주소 ---
// 실제로 메일이 오가지 않는 내부용 주소입니다. SQL(1_계정생성.sql)의 도메인과 같아야 합니다.
const AUTH_EMAIL_DOMAIN = "songdo-inventory.app";
function loginIdToEmail(id) {
  return String(id || "").trim().toLowerCase() + "@" + AUTH_EMAIL_DOMAIN;
}
// --- 아이디 찾기: 이름 → 아이디 (로그인 화면) ---
const USER_ID_NAMES = {
  amseo: "은주", sulee21: "선미", jocho16: "종선", jipar5: "지인", hycho30: "혜원",
  julee33: "준영", tabae3: "태선", goyoo: "고운", suahn2: "성희", yehan1: "연지",
  secho12: "석", junkoo: "준성", minjong: "민종", micho51: "민우",
  sekim63: "서우", szpar19: "소휘", sukim68: "선희", yonoh: "영배", yocho36: "영진",
  guest1: "게스트",
  test: "기능 시험용"
};
function openFindIdModal() {
  let m = document.getElementById("find-id-modal");
  if (!m) {
    m = document.createElement("div");
    m.id = "find-id-modal"; m.className = "find-id-backdrop";
    m.innerHTML = '<div class="find-id-box" role="dialog" aria-modal="true">' +
      '<div class="find-id-head"><b><i class="fa-solid fa-magnifying-glass"></i> 아이디 찾기</b><button type="button" class="find-id-close" aria-label="닫기"><i class="fa-solid fa-xmark"></i></button></div>' +
      '<label class="find-id-label" for="find-id-name">이름을 입력해 주세요 <span class="find-id-note">(성은 빼고)</span></label>' +
      '<input type="text" id="find-id-name" class="input-control" placeholder="예) 지인" autocomplete="off">' +
      '<div id="find-id-result" class="find-id-result"></div></div>';
    document.body.appendChild(m);
    m.addEventListener("click", (e) => { if (e.target === m || e.target.closest(".find-id-close")) closeFindIdModal(); });
    m.querySelector("#find-id-name").addEventListener("input", renderFindIdResult);
    m.querySelector("#find-id-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); const f = m.querySelector(".find-id-item"); if (f) f.click(); } });
  }
  m.classList.add("show");
  const inp = m.querySelector("#find-id-name"); inp.value = ""; renderFindIdResult();
  setTimeout(() => inp.focus(), 50);
}
function closeFindIdModal() { const m = document.getElementById("find-id-modal"); if (m) m.classList.remove("show"); }
function renderFindIdResult() {
  const box = document.getElementById("find-id-result"); if (!box) return;
  const q = (document.getElementById("find-id-name").value || "").replace(/\s/g, "");
  if (!q) { box.innerHTML = '<div class="find-id-hint">이름을 입력하면 맞는 아이디가 나와요</div>'; return; }
  const hits = Object.keys(USER_ID_NAMES).filter((id) => USER_ID_NAMES[id].replace(/\s/g, "").indexOf(q) !== -1);
  if (!hits.length) { box.innerHTML = '<div class="find-id-hint">\'' + q.replace(/[<>&"']/g, "") + '\' 이름의 아이디가 없어요. 관리자에게 문의해 주세요.</div>'; return; }
  box.innerHTML = hits.map((id) => '<button type="button" class="find-id-item" data-id="' + id + '"><span class="find-id-name">' + USER_ID_NAMES[id] + '</span><span class="find-id-id">' + id + '</span><span class="find-id-use">이 아이디로 로그인 <i class="fa-solid fa-arrow-right"></i></span></button>').join("");
  box.querySelectorAll(".find-id-item").forEach((b) => b.addEventListener("click", () => {
    const idEl = document.getElementById("login-id"); if (idEl) idEl.value = b.dataset.id;
    closeFindIdModal();
    const pw = document.getElementById("login-pw"); if (pw) pw.focus();
  }));
}
// "아이디 기억하기" 체크 상태 (기본: 켜짐)
function isRememberLoginIdOn() {
  try { return localStorage.getItem("warehouse_remember_id") !== "0"; } catch (e) { return true; }
}
// 로그인 화면: 비밀번호 보기/숨기기, 임시 비밀번호 채우기
function toggleLoginPwVisible(btn) {
  const pw = document.getElementById("login-pw");
  if (!pw) return;
  const show = pw.type === "password";
  pw.type = show ? "text" : "password";
  if (btn) btn.innerHTML = show ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
}
// 로그인 화면 "게스트 계정" 누르면 아이디·비밀번호 채우기
function fillGuestLogin() {
  const idEl = document.getElementById("login-id"), pw = document.getElementById("login-pw");
  if (idEl) { idEl.value = "guest1"; idEl.dispatchEvent(new Event("input", { bubbles: true })); }
  if (pw) pw.value = "songdo522";
  const btn = document.querySelector("#login-form .btn-login");
  if (btn) btn.focus();
}
function fillTempLoginPw() {
  const pw = document.getElementById("login-pw");
  if (!pw) return;
  pw.value = "songdo522";
  const idEl = document.getElementById("login-id");
  if (idEl && !idEl.value) idEl.focus(); else pw.focus();
}
// 비밀번호 변경이 막힌 공용 계정 (여러 명이 함께 쓰므로 한 사람이 바꾸면 다른 사람이 못 들어옴)
const SHARED_ACCOUNT_IDS = ["test", "guest1"];   // 여러 명이 함께 쓰는 공용 계정 (비밀번호 변경 불가)

// --- Sample Initial Master Data ---
const defaultMasterCatalog = [
  { hfb: "HFB 01 Living", artNo: "70582028", artName: "EKET 에케트 멀티미디어선반 70x35x35 화이트 AP" },
  { hfb: "HFB 01 Living", artNo: "90513393", artName: "KUGGIS 쿠기스 수납상자 18x26x8 화이트" },
  { hfb: "HFB 02 Bedding", artNo: "20351884", artName: "KALLAX 캘락스 선반유닛 77x147 화이트 AP" },
  { hfb: "HFB 03 Children", artNo: "30279944", artName: "ANTILOP 유아용식탁의자 시트 AP Sales" },
  { hfb: "HFB 01 Living", artNo: "10501548", artName: "LACK 렉세 선반유닛 92x76 그레이 실외용" },
  { hfb: "HFB 02 Bedding", artNo: "70483882", artName: "BAGGEBO 바게보 도어수납장 50x30x80" },
  { hfb: "HFB 04 Workspace", artNo: "40354283", artName: "MICKE 이동식서랍유 35x75 화이트 AP" },
  { hfb: "HFB 05 Clothes", artNo: "30231631", artName: "RIGGA 행거 화이트 AP CN" },
  { hfb: "HFB 01 Living", artNo: "40308700", artName: "TROFAST N 선반 30 라이트화이트스데인" }
];

// --- Cleaned Transaction History & Order Requests for Actual Usage ---
const defaultHistoryLogs = [];
const defaultOrderLogs = [];

// App State
let masterCatalog = [];
let historyLogs = [];
let orderLogs = [];
let mfaqLogs = [];
let storeInboundLogs = [];
let userPasswords = {};
let currentUser = null;
let isAdminUser = false;
let isViewerUser = false;
let currentDashboardTab = "high"; // "high", "low", "hfb"
let modalSelectTarget = "register"; // "register" or "order"

// Stock Dashboard Filter & Sort State
let currentStockStatusFilter = "all"; // "all", "good", "low", "out"
let currentStockHFBFilter = "ALL";
let currentStockSort = "stock-desc"; // "stock-desc", "stock-asc", "name-asc", "artno-asc"

// Optimization Caches & Indices
let masterCatalogMap = new Map();
let cachedStockMap = null;

const RENDER_LIMIT = 50;
let stockDisplayLimit = RENDER_LIMIT;
let historyDisplayLimit = RENDER_LIMIT;
let masterDisplayLimit = RENDER_LIMIT;

// Utility: Debounce function
function debounce(func, delay = 150) {
  let timeoutId;
  return function (...args) {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => {
      func.apply(this, args);
    }, delay);
  };
}

// Initialize App
document.addEventListener("DOMContentLoaded", async () => {

  initAuthDB();
  const hasSession = await restoreAuthSession();
  if (hasSession) {
    // 로그인 세션이 있으면 데이터를 불러오는 동안 로그인 화면이 다시 보이지 않도록 먼저 숨김
    const loginOverlayEarly = document.getElementById("login-overlay");
    if (loginOverlayEarly) {
      loginOverlayEarly.classList.remove("active");
      loginOverlayEarly.style.display = "none";
      loginOverlayEarly.style.visibility = "hidden";
      loginOverlayEarly.style.opacity = "0";
      loginOverlayEarly.style.pointerEvents = "none";
    }
    await loadAppDataAfterAuth();
  }

  checkLoginSession();
  // 로그인 직후 새로고침된 경우에만 사용 안내 팝업 표시
  try {
    if (hasSession && sessionStorage.getItem("warehouse_show_login_prompt") === "1") {
      sessionStorage.removeItem("warehouse_show_login_prompt");
      setTimeout(() => {
        if (typeof showManualLoginPrompt === "function") showManualLoginPrompt();
      }, 350);
    }
  } catch (e) {}
  initFormDate();
  setupDebouncedInputs();
  initRegLocation();
  initManualModalEvents();
});

function setupDebouncedInputs() {
  const stockSearch = document.getElementById("stock-search");
  if (stockSearch) {
    stockSearch.addEventListener("input", debounce(() => {
      stockDisplayLimit = RENDER_LIMIT;
      renderStockLookup();
    }, 150));
  }

  const masterSearch = document.getElementById("master-search");
  if (masterSearch) {
    masterSearch.addEventListener("input", debounce(() => {
      masterDisplayLimit = RENDER_LIMIT;
      renderMasterCatalog();
    }, 150));
  }

  const modalSearch = document.getElementById("modal-search");
  if (modalSearch) {
    modalSearch.addEventListener("input", debounce(() => {
      renderModalMasterList();
    }, 150));
  }

  const regArtNo = document.getElementById("reg-artno");
  if (regArtNo) {
    regArtNo.addEventListener("input", debounce((e) => {
      onArtNoInput(e.target.value);
    }, 150));
  }

  const orderArtNo = document.getElementById("order-artno");
  if (orderArtNo) {
    orderArtNo.addEventListener("input", debounce((e) => {
      onOrderArtNoInput(e.target.value);
    }, 150));
  }
}

function rebuildMasterCatalogMap() {
  masterCatalogMap.clear();
  for (let i = 0; i < masterCatalog.length; i++) {
    const item = masterCatalog[i];
    if (item && item.artNo) {
      masterCatalogMap.set(item.artNo, item.artName);
      const rawNo = item.artNo.replace(/^0+/, '');
      if (rawNo && rawNo !== item.artNo) {
        masterCatalogMap.set(rawNo, item.artName);
      }
    }
  }
}

function invalidateStockCache() {
  cachedStockMap = null;
}

// --- Auth (Supabase 로그인) ---
// 예전에는 비밀번호를 각 휴대폰의 브라우저에 저장했지만, 이제 Supabase 로그인으로 확인합니다.
function initAuthDB() {
  try { localStorage.removeItem("warehouse_user_passwords"); } catch (e) {}
}

function getLoginIdFromSession(session) {
  const meta = (session && session.user && session.user.app_metadata) || {};
  if (meta.login_id) return meta.login_id;
  const email = (session && session.user && session.user.email) || "";
  const local = email.split("@")[0];
  return ALLOWED_USER_IDS.find(id => id.toLowerCase() === local) || local || null;
}

// 데이터 불러오는 동안 상단에 진행 표시
function showAppLoading(on) {
  let el = document.getElementById("app-loading-indicator");
  if (!el) {
    el = document.createElement("div");
    el.id = "app-loading-indicator";
    el.innerHTML = '<div class="app-loading-bar"></div><div class="app-loading-pill"><i class="fa-solid fa-rotate fa-spin"></i> 최신 재고 불러오는 중…</div>';
    document.body.appendChild(el);
  }
  el.classList.toggle("active", !!on);
}

// 로그인 직후 / 자동 로그인 시: 데이터를 불러오고 실시간 연결 시작 (새로고침 없이)
async function loadAppDataAfterAuth() {
  showAppLoading(true);
  try {
    await loadDataFromSupabase();
    if (!window.__realtimeStarted && typeof initRealtimeSubscriptions === "function") {
      window.__realtimeStarted = true;
      initRealtimeSubscriptions();
    }
  } catch (err) {
    console.warn("Data load error:", err);
  } finally {
    showAppLoading(false);
  }
}

// 저장된 Supabase 로그인 세션이 있으면 화면 로그인 상태와 맞춥니다.
async function restoreAuthSession() {
  if (!supabaseClient || !supabaseClient.auth) return false;
  try {
    const { data } = await supabaseClient.auth.getSession();
    const session = data && data.session;
    if (session) {
      const loginId = getLoginIdFromSession(session);
      if (loginId) {
        try { sessionStorage.setItem("warehouse_current_user", loginId); } catch (e) {}
        return true;
      }
    }
  } catch (err) {
    console.warn("Auth session restore error:", err);
  }
  // 세션이 없으면 화면상 로그인 정보도 지워서 로그인 화면이 나오게 함
  try { sessionStorage.removeItem("warehouse_current_user"); } catch (e) {}
  currentUser = null;
  window.currentUser = null;
  return false;
}

function checkLoginSession() {
  // Purge any lingering localStorage user to completely eliminate auto-login bypass
  try {
    localStorage.removeItem("warehouse_current_user");
  } catch(e) {}

  const sessionUser = currentUser || sessionStorage.getItem("warehouse_current_user");
  const loginOverlay = document.getElementById("login-overlay");
  const userBadge = document.getElementById("user-profile-badge");
  const userNameElem = document.getElementById("current-user-name");
  const adminRoleBadge = document.getElementById("admin-role-badge");

  const btnExcelExport = document.getElementById("btn-excel-export");
  const btnOrderExcelExport = document.getElementById("btn-order-excel-export");
  const btnStockExcelExport = document.getElementById("btn-stock-excel-export");
  const excelExportLocked = document.getElementById("excel-export-locked");
  const navHistoryBtn = document.getElementById("nav-history-btn");
  const viewerRoleBadge = document.getElementById("viewer-role-badge");

  if (sessionUser && ALLOWED_USER_IDS.some(id => id.toLowerCase() === sessionUser.toLowerCase())) {
    currentUser = sessionUser;
    window.currentUser = sessionUser;
    try {
      sessionStorage.setItem("warehouse_current_user", sessionUser);
      if (isRememberLoginIdOn()) localStorage.setItem("warehouse_saved_login_id", sessionUser);
    } catch(e) {}
    isAdminUser = ADMIN_USERS.some(id => id.toLowerCase() === sessionUser.toLowerCase());
    window.isAdminUser = isAdminUser;
    isViewerUser = (sessionUser.toLowerCase() === "viewer");

    if (loginOverlay) {
      loginOverlay.classList.remove("active");
      loginOverlay.style.display = "none";
      loginOverlay.style.visibility = "hidden";
      loginOverlay.style.opacity = "0";
      loginOverlay.style.pointerEvents = "none";
    }
    if (userBadge) userBadge.style.display = "flex";
    if (userNameElem) userNameElem.textContent = sessionUser;
    if (typeof window.renderNoticeBoard === "function") {
      window.renderNoticeBoard();
    }

    const storeInboundLockBadge = document.getElementById("badge-store-inbound-lock");
    if (storeInboundLockBadge) {
      storeInboundLockBadge.style.display = "inline-block";
      storeInboundLockBadge.innerHTML = "🚚 매장 직송";
      storeInboundLockBadge.style.background = "#eff6ff";
      storeInboundLockBadge.style.color = "#0058a3";
      storeInboundLockBadge.style.borderColor = "#bfdbfe";
    }

    if (isViewerUser) {
      document.body.classList.add("is-viewer-mode");
      if (viewerRoleBadge) viewerRoleBadge.style.display = "inline-block";
      if (adminRoleBadge) adminRoleBadge.style.display = "none";
      if (btnExcelExport) btnExcelExport.style.display = "none";
      if (btnOrderExcelExport) btnOrderExcelExport.style.display = "none";
      if (btnStockExcelExport) btnStockExcelExport.style.display = "none";
      if (excelExportLocked) excelExportLocked.style.display = "none";
      if (navHistoryBtn) navHistoryBtn.style.display = "flex";
    } else if (isAdminUser) {
      document.body.classList.remove("is-viewer-mode");
      if (viewerRoleBadge) viewerRoleBadge.style.display = "none";
      if (adminRoleBadge) adminRoleBadge.style.display = "inline-block";
      if (btnExcelExport) btnExcelExport.style.display = "flex";
      if (btnOrderExcelExport) btnOrderExcelExport.style.display = "flex";
      if (btnStockExcelExport) btnStockExcelExport.style.display = "flex";
      if (excelExportLocked) excelExportLocked.style.display = "none";
      if (navHistoryBtn) navHistoryBtn.style.display = "flex";
    } else {
      document.body.classList.remove("is-viewer-mode");
      if (viewerRoleBadge) viewerRoleBadge.style.display = "none";
      if (adminRoleBadge) adminRoleBadge.style.display = "none";
      if (btnExcelExport) btnExcelExport.style.display = "none";
      if (btnOrderExcelExport) btnOrderExcelExport.style.display = "none";
      if (btnStockExcelExport) btnStockExcelExport.style.display = "none";
      if (excelExportLocked) excelExportLocked.style.display = "inline-block";
      if (navHistoryBtn) navHistoryBtn.style.display = "flex";
    }

    try { renderStockLookup(); } catch (e) { console.error(e); }
    try { renderHistoryLogs(); } catch (e) { console.error(e); }
    try { renderOrderLogs(); } catch (e) { console.error(e); }
    try { populateArticleFilterDropdown(); } catch (e) { console.error(e); }
    try {
      if (typeof checkUserNotificationsOnLogin === 'function') {
        checkUserNotificationsOnLogin();
      } else if (typeof updateNotificationBadge === 'function') {
        updateNotificationBadge();
      }
    } catch (e) { console.error(e); }
    try {
      if (typeof window.updateResetButtonPermission === 'function') {
        window.updateResetButtonPermission();
      }
    } catch (e) { console.error(e); }
  } else {
    currentUser = null;
    window.currentUser = null;
    isAdminUser = false;
    isViewerUser = false;
    document.body.classList.remove("is-viewer-mode");
    if (viewerRoleBadge) viewerRoleBadge.style.display = "none";
    const notifBadge = document.getElementById("notif-badge");
    if (notifBadge) notifBadge.style.display = "none";
    if (loginOverlay) {
      loginOverlay.classList.add("active");
      loginOverlay.style.display = "flex";
      loginOverlay.style.visibility = "visible";
      loginOverlay.style.opacity = "1";
      loginOverlay.style.pointerEvents = "auto";
    }
    if (userBadge) userBadge.style.display = "none";

    const rememberOn = isRememberLoginIdOn();
    const savedId = rememberOn ? localStorage.getItem("warehouse_saved_login_id") : null;
    const loginIdElem = document.getElementById("login-id");
    const loginPwElem = document.getElementById("login-pw");
    const rememberElem = document.getElementById("login-remember");
    if (rememberElem) rememberElem.checked = rememberOn;
    if (savedId && loginIdElem && !loginIdElem.value) {
      loginIdElem.value = savedId;
    }
    if (loginPwElem) {
      loginPwElem.value = "";
      setTimeout(() => {
        try { (loginIdElem && !loginIdElem.value ? loginIdElem : loginPwElem).focus(); } catch(e) {}
      }, 150);
    }
    try {
      if (typeof window.updateResetButtonPermission === 'function') {
        window.updateResetButtonPermission();
      }
    } catch (e) { console.error(e); }
  }
}

async function handleLoginSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();

  const loginIdElem = document.getElementById("login-id");
  const loginPwElem = document.getElementById("login-pw");
  
  if (!loginIdElem || !loginPwElem) return;

  const rawInputId = loginIdElem.value.trim().toLowerCase();
  const inputPw = loginPwElem.value.trim();

  if (!rawInputId) {
    showToast("아이디를 입력해 주세요.", "danger");
    loginIdElem.focus();
    return;
  }

  if (!inputPw) {
    showToast("비밀번호를 입력해 주세요.", "danger");
    loginPwElem.focus();
    return;
  }

  const matchedId = ALLOWED_USER_IDS.find(id => id.toLowerCase() === rawInputId);

  if (!matchedId) {
    showToast(`'${rawInputId}'은(는) 허용되지 않은 아이디입니다. (예: jipar5 또는 Viewer)`, "danger");
    return;
  }

  if (!supabaseClient || !supabaseClient.auth) {
    showToast("서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.", "danger");
    return;
  }

  const submitBtn = e && e.target && e.target.querySelector ? e.target.querySelector('button[type="submit"]') : null;
  if (submitBtn) submitBtn.disabled = true;
  let authError = null;
  try {
    const { error } = await supabaseClient.auth.signInWithPassword({
      email: loginIdToEmail(matchedId),
      password: inputPw
    });
    authError = error;
  } catch (err) {
    authError = err;
  }
  if (submitBtn) submitBtn.disabled = false;

  if (authError) {
    const msg = String(authError.message || "");
    if (/invalid login credentials/i.test(msg)) {
      showToast("아이디 또는 비밀번호가 올바르지 않습니다.", "danger");
    } else if (/banned/i.test(msg)) {
      showToast("이 아이디는 20일 이상 접속하지 않아 정지되었어요. 관리자(jipar5, junkoo)에게 정지 해제를 요청해 주세요.", "danger");
    } else {
      showToast("로그인 중 오류가 발생했습니다: " + msg, "danger");
    }
    loginPwElem.focus();
    return;
  }

  currentUser = matchedId;
  window.currentUser = matchedId;
  try {
    sessionStorage.setItem("warehouse_current_user", matchedId);
    const rememberElem = document.getElementById("login-remember");
    const remember = rememberElem ? rememberElem.checked : true;
    localStorage.setItem("warehouse_remember_id", remember ? "1" : "0");
    if (remember) localStorage.setItem("warehouse_saved_login_id", matchedId);
    else localStorage.removeItem("warehouse_saved_login_id");
    localStorage.removeItem("warehouse_current_user");
  } catch(e) {}
  isAdminUser = ADMIN_USERS.some(id => id.toLowerCase() === matchedId.toLowerCase());
  window.isAdminUser = isAdminUser;
  isViewerUser = (matchedId.toLowerCase() === "viewer");

  if (isViewerUser) {
    document.body.classList.add("is-viewer-mode");
    showToast("Viewer(읽기 전용) 모드로 로그인되었습니다.", "info");
  } else {
    document.body.classList.remove("is-viewer-mode");
    const roleTitle = isAdminUser ? "👑 관리자" : "일반 사용자";
    showToast(`송도 CMP! 맹리!<br>재고 정확도는 우리 모두 함께!`, "success");
  }

  const loginOverlay = document.getElementById("login-overlay");
  if (loginOverlay) {
    loginOverlay.classList.remove("active");
    loginOverlay.style.display = "none";
    loginOverlay.style.visibility = "hidden";
    loginOverlay.style.opacity = "0";
    loginOverlay.style.pointerEvents = "none";
  }

  // --- 브라우저 알림(Push) 권한 요청 ---
  if ("Notification" in window && Notification.permission !== "granted" && Notification.permission !== "denied") {
    Notification.requestPermission();
  }

  // 로그인한 계정 권한으로 데이터를 불러와 화면을 채움 (새로고침 없이 바로)
  await loadAppDataAfterAuth();
  checkLoginSession();
  setTimeout(() => {
    if (typeof showManualLoginPrompt === "function") showManualLoginPrompt();
  }, 350);
}

async function handleLogout() {
  try {
    window.__appLoggingOut = true;
    // 이 기기만 로그아웃 (기본값 global 은 같은 아이디로 로그인한 다른 기기·탭까지 모두 끊어 버림)
    if (supabaseClient && supabaseClient.auth) await supabaseClient.auth.signOut({ scope: "local" });
  } catch (e) {}
  currentUser = null;
  window.currentUser = null;
  try {
    sessionStorage.removeItem("warehouse_current_user");
    sessionStorage.removeItem("warehouse_test_sandbox_start");   // 시험 계정 5분 타이머 초기화
    localStorage.removeItem("warehouse_current_user");
  } catch(e) {}
  isAdminUser = false;
  isViewerUser = false;
  document.body.classList.remove("is-viewer-mode");
  showToast("로그아웃 되었습니다.", "success");
  // 화면에 남은 데이터를 지우기 위해 새로고침
  setTimeout(() => { location.reload(); }, 500);
}

// Reset Password
function openResetPasswordModal() {
  // 로그인 화면에 입력해 둔 아이디가 있으면 미리 선택
  const sel = document.getElementById("reset-id");
  const loginIdEl = document.getElementById("login-id");
  const typed = loginIdEl ? loginIdEl.value.trim().toLowerCase() : "";
  if (sel && typed) {
    const opt = Array.from(sel.options).find(o => o.value && o.value.toLowerCase() === typed);
    if (opt) sel.value = opt.value;
  }
  ["reset-old-pw", "reset-new-pw"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  document.getElementById("reset-pw-modal").classList.add("active");
}

function closeResetPasswordModal() {
  document.getElementById("reset-pw-modal").classList.remove("active");
}

async function handleResetPasswordSubmit(e) {
  e.preventDefault();
  const selectId = document.getElementById("reset-id").value;
  const oldPw = document.getElementById("reset-old-pw").value.trim();
  const newPw = document.getElementById("reset-new-pw").value.trim();

  if (!selectId) {
    showToast("아이디를 선택해 주세요.", "danger");
    return;
  }
  if (SHARED_ACCOUNT_IDS.includes(selectId.toLowerCase())) {
    showToast("여러 명이 함께 쓰는 공용 계정은 비밀번호를 바꿀 수 없습니다.", "danger");
    return;
  }
  if (!newPw) {
    showToast("새 비밀번호를 입력해 주세요.", "danger");
    return;
  }
  if (newPw.length < 6) {
    showToast("새 비밀번호는 6자 이상이어야 합니다.", "danger");
    return;
  }
  if (!supabaseClient || !supabaseClient.auth) {
    showToast("서버에 연결할 수 없습니다.", "danger");
    return;
  }

  // 1) 현재 비밀번호 확인 (해당 아이디로 로그인)
  const { error: signErr } = await supabaseClient.auth.signInWithPassword({
    email: loginIdToEmail(selectId),
    password: oldPw
  });
  if (signErr) {
    showToast("현재 비밀번호가 일치하지 않습니다.", "danger");
    return;
  }
  // 2) 새 비밀번호로 변경
  const { error: updErr } = await supabaseClient.auth.updateUser({ password: newPw });
  if (updErr) {
    const msg = String(updErr.message || "");
    showToast(/same/i.test(msg) ? "현재와 다른 비밀번호를 입력해 주세요." : "비밀번호 변경 실패: " + msg, "danger");
    return;
  }

  // 비밀번호 확인 과정에서 로그인된 상태를 정리하고, 로그인 화면에 새 비밀번호를 바로 채워 줌
  window.__appLoggingOut = true;
  try { await supabaseClient.auth.signOut({ scope: "local" }); } catch (err) {}
  try { sessionStorage.removeItem("warehouse_current_user"); } catch (err) {}
  ["reset-old-pw", "reset-new-pw"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  closeResetPasswordModal();
  const idEl = document.getElementById("login-id");
  if (idEl) idEl.value = selectId;
  const pwEl = document.getElementById("login-pw");
  if (pwEl) pwEl.value = newPw;
  showToast(`'${selectId}' 비밀번호가 변경되었습니다. 새 비밀번호가 입력되어 있으니 로그인을 눌러 주세요.`, "success");
  const loginBtn = document.querySelector("#login-form .btn-login");
  if (loginBtn) setTimeout(() => { try { loginBtn.focus(); } catch (e) {} }, 100);
}

// ==========================================
// USER MANUAL MODAL & CAROUSEL SLIDER LOGIC
// ==========================================
let currentManualSlide = 0;
const TOTAL_MANUAL_SLIDES = 6;

function showManualLoginPrompt() {
  if (!currentUser) return;

  const isGuest = currentUser.toLowerCase().startsWith("guest");
  const userKey = `warehouse_manual_hide_until_${currentUser.toLowerCase()}`;
  const hideUntilStr = localStorage.getItem(userKey);

  if (hideUntilStr) {
    const hideUntil = new Date(hideUntilStr);
    if (new Date() < hideUntil) {
      return; // Still within hide duration
    }
  }

  // Update label text dynamically based on account type
  const labelElem = document.getElementById("manual-hide-label-text");
  if (labelElem) {
    labelElem.textContent = isGuest ? "오늘 하루 동안 보지 않기" : "일주일 동안 보지 않기";
  }

  const checkbox = document.getElementById("manual-hide-today");
  if (checkbox) checkbox.checked = false;

  const promptModal = document.getElementById("manual-login-prompt-modal");
  if (promptModal) {
    promptModal.classList.add("active");
  }
}
window.showManualLoginPrompt = showManualLoginPrompt;

function closeManualLoginPrompt() {
  const checkbox = document.getElementById("manual-hide-today");
  if (checkbox && checkbox.checked && currentUser) {
    const isGuest = currentUser.toLowerCase().startsWith("guest");
    const now = new Date();
    let hideUntil;

    if (isGuest) {
      // 1 day for guests (오늘 하루 동안)
      hideUntil = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    } else {
      // 7 days for admin and regular accounts (일주일 동안)
      hideUntil = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    }

    const userKey = `warehouse_manual_hide_until_${currentUser.toLowerCase()}`;
    localStorage.setItem(userKey, hideUntil.toISOString());
  }

  const promptModal = document.getElementById("manual-login-prompt-modal");
  if (promptModal) {
    promptModal.classList.remove("active");
  }
}
window.closeManualLoginPrompt = closeManualLoginPrompt;

function confirmOpenManualFromPrompt() {
  closeManualLoginPrompt();
  openManualModal(0);
}
window.confirmOpenManualFromPrompt = confirmOpenManualFromPrompt;

function openManualModal(startSlide = 0) {
  const modal = document.getElementById("manual-modal");
  if (!modal) return;
  modal.classList.add("active");
  manualGoToSlide(startSlide);
}
window.openManualModal = openManualModal;

function closeManualModal() {
  const modal = document.getElementById("manual-modal");
  if (!modal) return;
  modal.classList.remove("active");
}
window.closeManualModal = closeManualModal;

function manualGoToSlide(index) {
  if (index < 0) index = 0;
  if (index >= TOTAL_MANUAL_SLIDES) index = TOTAL_MANUAL_SLIDES - 1;
  currentManualSlide = index;

  const track = document.getElementById("manual-slide-track");
  if (track) {
    track.style.transform = `translateX(-${currentManualSlide * 100}%)`;
  }

  // Update step badge
  const badge = document.getElementById("manual-step-badge");
  if (badge) {
    badge.textContent = `${currentManualSlide + 1} / ${TOTAL_MANUAL_SLIDES}`;
  }

  // Update dots
  const dots = document.querySelectorAll("#manual-dots .manual-dot");
  dots.forEach((dot, idx) => {
    if (idx === currentManualSlide) {
      dot.classList.add("active");
    } else {
      dot.classList.remove("active");
    }
  });

  // Update Prev / Next buttons
  const prevBtn = document.getElementById("manual-btn-prev");
  const nextBtn = document.getElementById("manual-btn-next");

  if (prevBtn) {
    prevBtn.disabled = currentManualSlide === 0;
  }

  if (nextBtn) {
    if (currentManualSlide === TOTAL_MANUAL_SLIDES - 1) {
      nextBtn.className = "manual-btn manual-btn-finish";
      nextBtn.innerHTML = `<span>🚀 숙지 완료 / 닫기</span>`;
      nextBtn.onclick = function() {
        closeManualModal();
        showToast("사용자 매뉴얼 숙지가 완료되었습니다!", "success");
      };
    } else {
      nextBtn.className = "manual-btn manual-btn-next";
      nextBtn.innerHTML = `다음 <i class="fa-solid fa-chevron-right"></i>`;
      nextBtn.onclick = manualNextSlide;
    }
  }
}

function manualNextSlide() {
  if (currentManualSlide < TOTAL_MANUAL_SLIDES - 1) {
    manualGoToSlide(currentManualSlide + 1);
  } else {
    closeManualModal();
  }
}

function manualPrevSlide() {
  if (currentManualSlide > 0) {
    manualGoToSlide(currentManualSlide - 1);
  }
}
window.manualGoToSlide = manualGoToSlide;
window.manualNextSlide = manualNextSlide;
window.manualPrevSlide = manualPrevSlide;

// Touch swipe support and Keyboard navigation for Manual Modal
function initManualModalEvents() {
  const container = document.getElementById("manual-slider-container");
  if (!container) return;

  let touchStartX = 0;
  let touchEndX = 0;

  container.addEventListener("touchstart", (e) => {
    if (e.changedTouches && e.changedTouches.length > 0) {
      touchStartX = e.changedTouches[0].screenX;
    }
  }, { passive: true });

  container.addEventListener("touchend", (e) => {
    if (e.changedTouches && e.changedTouches.length > 0) {
      touchEndX = e.changedTouches[0].screenX;
      const diff = touchEndX - touchStartX;
      if (Math.abs(diff) > 45) {
        if (diff < 0) {
          manualNextSlide();
        } else {
          manualPrevSlide();
        }
      }
    }
  }, { passive: true });

  // Keyboard navigation
  window.addEventListener("keydown", (e) => {
    const modal = document.getElementById("manual-modal");
    if (!modal || !modal.classList.contains("active")) return;

    if (e.key === "ArrowRight") {
      manualNextSlide();
    } else if (e.key === "ArrowLeft") {
      manualPrevSlide();
    } else if (e.key === "Escape") {
      closeManualModal();
    }
  });
}

// --- Paged fetch helper: Supabase returns at most 1,000 rows per request ---
// Fetches every row of a table in 1,000-row pages (in parallel) and de-duplicates by id.
async function fetchAllRows(table, orderCol, ascending = false) {
  const PAGE = 1000;
  const { count, error: countErr } = await supabaseClient
    .from(table)
    .select("*", { count: "exact", head: true });
  if (countErr) return { data: null, error: countErr };
  const total = typeof count === "number" ? count : 0;
  // +1 page of headroom for rows inserted while loading
  const pages = Math.max(1, Math.ceil(total / PAGE) + 1);
  const results = await Promise.all(
    Array.from({ length: pages }, (_, i) => {
      let q = supabaseClient.from(table).select("*").order(orderCol, { ascending });
      if (orderCol !== "id") q = q.order("id", { ascending });
      return q.range(i * PAGE, i * PAGE + PAGE - 1);
    })
  );
  const failed = results.find(r => r.error);
  if (failed) return { data: null, error: failed.error };
  const seen = new Set();
  const data = [];
  const addRows = rows => (rows || []).forEach(row => {
    const key = row.id !== undefined && row.id !== null ? String(row.id) : null;
    if (key !== null) {
      if (seen.has(key)) return;
      seen.add(key);
    }
    data.push(row);
  });
  results.forEach(r => addRows(r.data));
  // 서버가 한 번에 1,000건보다 적게 주도록 설정된 경우 등: 받은 건수가 전체보다 적으면 끝까지 이어서 받기
  if (data.length < total) {
    const serverPage = Math.max(1, (results[0] && results[0].data ? results[0].data.length : PAGE) || PAGE);
    let offset = 0, guard = 0;
    while (data.length < total && guard < 500) {
      guard++;
      let q = supabaseClient.from(table).select("*").order(orderCol, { ascending });
      if (orderCol !== "id") q = q.order("id", { ascending });
      const r = await q.range(offset, offset + serverPage - 1);
      if (r.error) return { data: null, error: r.error };
      if (!r.data || r.data.length === 0) break;
      addRows(r.data);
      offset += r.data.length;
    }
    if (data.length < total) {
      return { data: null, error: new Error(`${table}: ${total}건 중 ${data.length}건만 받음`) };
    }
  }
  return { data, error: null };
}
window.fetchAllRows = fetchAllRows;

// --- Storage & Data Load Helpers ---
async function loadDataFromSupabase() {
  // 모든 테이블을 동시에 요청해 두고(병렬), 아래에서 순서대로 결과를 처리합니다.
  let pMfaq = null;
  // 불러오기에 실패하면 휴대폰에 남은 옛 사본 대신, 직전에 서버에서 받은 데이터를 유지하고 경고를 띄웁니다.
  window.__dataLoadIncomplete = false;
  const prevGood = window.__serverDataLoaded
    ? { masterCatalog: masterCatalog, historyLogs: historyLogs, storeInboundLogs: storeInboundLogs }
    : null;
  if (supabaseClient) {
    try {
      const safeFetch = p => p.catch(err => ({ data: null, error: err }));
      const pHistory = safeFetch(fetchAllRows("inventory_logs", "id", false));
      const pOrders = safeFetch(fetchAllRows("order_requests", "id", false));
      const pStoreInbound = safeFetch(fetchAllRows("store_inbound_logs", "id", false));
      pMfaq = safeFetch(fetchAllRows("mfaq_logs", "last_updated", false));
      // Chunked master catalog fetch to retrieve all 13,800+ records (bypassing PostgREST 1,000 row limit)
      let catalog = [];
      try {
        const { count, error: countErr } = await supabaseClient
          .from("master_catalog")
          .select("*", { count: 'exact', head: true });
        
        const totalRows = (!countErr && typeof count === 'number' && count > 0) ? count : 15000;
        const CHUNK_SIZE = 1000;
        const totalChunks = Math.ceil(totalRows / CHUNK_SIZE);
        const chunkPromises = [];

        for (let i = 0; i < totalChunks; i++) {
          const from = i * CHUNK_SIZE;
          const to = from + CHUNK_SIZE - 1;
          chunkPromises.push(
            supabaseClient
              .from("master_catalog")
              .select("*")
              .range(from, to)
              .order("id", { ascending: true })
              .then(res => res.data || [])
          );
        }

        const chunkResults = await Promise.all(chunkPromises);
        catalog = chunkResults.flat();
      } catch (err) {
        console.warn("Chunked master catalog fetch error:", err);
      }

      if (catalog && catalog.length > 0) {
        const catalogMap = new Map();
        catalog.forEach(row => {
          let cleanArtNo = String(row.artno || row.artNo || "").trim();
          const digitsOnly = cleanArtNo.replace(/\D/g, '');
          if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
            cleanArtNo = digitsOnly.padStart(8, '0');
          }
          let cleanHfb = row.hfb ? String(row.hfb).trim() : "";
          if (/^\d$/.test(cleanHfb)) {
            cleanHfb = "0" + cleanHfb;
          }
          const item = {
            hfb: cleanHfb,
            artNo: cleanArtNo,
            artName: row.artname || row.artName || "",
            location: row.location || "미지정",
            id: row.id
          };
          if (!catalogMap.has(cleanArtNo)) {
            catalogMap.set(cleanArtNo, item);
          } else {
            const existing = catalogMap.get(cleanArtNo);
            if ((!existing.hfb || (existing.hfb.length === 1 && item.hfb.length === 2)) ||
                (existing.location === "미지정" && item.location && item.location !== "미지정")) {
              catalogMap.set(cleanArtNo, item);
            }
          }
        });
        masterCatalog = Array.from(catalogMap.values());
      } else {
        window.__dataLoadIncomplete = true; const savedCatalog = localStorage.getItem("warehouse_master_catalog");
        masterCatalog = savedCatalog ? JSON.parse(savedCatalog) : [...defaultMasterCatalog];
      }

      rebuildMasterCatalogMap();

      const { data: history, error: histErr } =
        await pHistory;

      if (!histErr && history) {
        historyLogs = history.map(row => {
          let mappedArtNo = String(row.artno || row.artNo || "").trim();
          const digitsOnly = mappedArtNo.replace(/\D/g, '');
          if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
            mappedArtNo = digitsOnly.padStart(8, '0');
          }
          let resolvedName = "";
          if (typeof masterCatalogMap !== 'undefined' && masterCatalogMap) {
            resolvedName = masterCatalogMap.get(mappedArtNo) || masterCatalogMap.get(digitsOnly) || "";
          }
          if (!resolvedName || resolvedName === "null") {
            resolvedName = (row.artname && row.artname !== "null") ? row.artname : ((row.artName && row.artName !== "null") ? row.artName : "기타 품목");
          }
          return {
            ...row,
            artNo: mappedArtNo,
            artName: resolvedName
          };
        });
      } else {
        window.__dataLoadIncomplete = true; const savedHistory = localStorage.getItem("warehouse_history_logs");
        historyLogs = savedHistory ? JSON.parse(savedHistory) : [...defaultHistoryLogs];
      }

      const { data: orders, error: ordErr } =
        await pOrders;

      if (!ordErr && orders) {
        orderLogs = orders.map(row => {
          let mappedArtNo = String(row.artno || row.artNo || "").trim();
          const digitsOnly = mappedArtNo.replace(/\D/g, '');
          if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
            mappedArtNo = digitsOnly.padStart(8, '0');
          }
          let resolvedName = "";
          if (typeof masterCatalogMap !== 'undefined' && masterCatalogMap) {
            resolvedName = masterCatalogMap.get(mappedArtNo) || masterCatalogMap.get(digitsOnly) || "";
          }
          if (!resolvedName || resolvedName === "null") {
            resolvedName = (row.artname && row.artname !== "null") ? row.artname : ((row.artName && row.artName !== "null") ? row.artName : "기타 품목");
          }
          return {
            ...row,
            artNo: mappedArtNo,
            artName: resolvedName
          };
        });
      } else {
        const savedOrders = localStorage.getItem("warehouse_order_logs");
        orderLogs = savedOrders ? JSON.parse(savedOrders) : [...defaultOrderLogs];
      }
      const { data: storeInbounds, error: storeInboundErr } =
        await pStoreInbound;

      if (!storeInboundErr && storeInbounds) {
        storeInboundLogs = storeInbounds.map(row => {
          let mappedArtNo = String(row.artno || row.artNo || "").trim();
          const digitsOnly = mappedArtNo.replace(/\D/g, '');
          if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
            mappedArtNo = digitsOnly.padStart(8, '0');
          }
          let resolvedName = "";
          if (typeof masterCatalogMap !== 'undefined' && masterCatalogMap) {
            resolvedName = masterCatalogMap.get(mappedArtNo) || masterCatalogMap.get(digitsOnly) || "";
          }
          if (!resolvedName || resolvedName === "null") {
            resolvedName = (row.artname && row.artname !== "null") ? row.artname : ((row.artName && row.artName !== "null") ? row.artName : "매장 입고 품목");
          }
          return {
            ...row,
            artNo: mappedArtNo,
            artName: resolvedName
          };
        });
      } else {
        window.__dataLoadIncomplete = true;
        const savedStore = localStorage.getItem("warehouse_store_inbound_logs");
        storeInboundLogs = savedStore ? JSON.parse(savedStore) : [];
      }
    } catch (err) {
      console.warn("Supabase data load error, fallback to local storage:", err);
      window.__dataLoadIncomplete = true; const savedCatalog = localStorage.getItem("warehouse_master_catalog");
      masterCatalog = savedCatalog ? JSON.parse(savedCatalog) : [...defaultMasterCatalog];
      window.__dataLoadIncomplete = true; const savedHistory = localStorage.getItem("warehouse_history_logs");
      historyLogs = savedHistory ? JSON.parse(savedHistory) : [...defaultHistoryLogs];
      const savedOrders = localStorage.getItem("warehouse_order_logs");
      orderLogs = savedOrders ? JSON.parse(savedOrders) : [...defaultOrderLogs];
      const savedStore = localStorage.getItem("warehouse_store_inbound_logs");
      storeInboundLogs = savedStore ? JSON.parse(savedStore) : [];
    }
  } else {
    window.__dataLoadIncomplete = true; const savedCatalog = localStorage.getItem("warehouse_master_catalog");
    masterCatalog = savedCatalog ? JSON.parse(savedCatalog) : [...defaultMasterCatalog];
    window.__dataLoadIncomplete = true; const savedHistory = localStorage.getItem("warehouse_history_logs");
    historyLogs = savedHistory ? JSON.parse(savedHistory) : [...defaultHistoryLogs];
    const savedOrders = localStorage.getItem("warehouse_order_logs");
    orderLogs = savedOrders ? JSON.parse(savedOrders) : [...defaultOrderLogs];
    const savedStore = localStorage.getItem("warehouse_store_inbound_logs");
    storeInboundLogs = savedStore ? JSON.parse(savedStore) : [];
  }

  if (supabaseClient) {
    try {
      const { data: mfaq, error: mfaqErr } = await (pMfaq || fetchAllRows("mfaq_logs", "last_updated", false));

      if (!mfaqErr && mfaq) {
        const noticeRows = mfaq.filter(r => r.category === "공지사항" || String(r.id).startsWith("notice_"));
        window.cachedNoticeRows = noticeRows;
        if (typeof window.processLoadedNoticeLogs === "function") {
          window.processLoadedNoticeLogs(noticeRows);
        }
        const customerMfaqRows = mfaq.filter(r => r.category !== "공지사항" && !String(r.id).startsWith("notice_") && !isMfaqSystemRow(r));
        let localData = [];
        try {
          const savedMfaq = localStorage.getItem("warehouse_mfaq_logs");
          if (savedMfaq) localData = JSON.parse(savedMfaq);
        } catch(e) {}
        const localMap = new Map(localData.map(l => [l.id, l]));

        mfaqLogs = customerMfaqRows.map(row => {
          const local = localMap.get(row.id) || {};
          let metaUser = "";
          let metaTap = "";
          if (row.question) {
            const byMatch = String(row.question).match(/<!--by:([^>|]+)(?:\|tap:([^>]+))?-->/);
            if (byMatch) {
              metaUser = byMatch[1].trim();
              if (byMatch[2]) metaTap = byMatch[2].trim();
            }
          }
          // 등록자: 질문 속 <!--by:아이디--> → DB user 칸 → 이 기기에 남은 기록 순
          const okUser = v => (v && v !== 'system' && v !== true) ? String(v).trim() : "";
          const authorUser = okUser(row.created_by) || okUser(row.createdBy) || okUser(metaUser)
            || okUser(row.user) || okUser(local.createdBy) || "-";
          let history = row.history || local.history || local.tapHistory;
          if (!history || history.length === 0) {
            history = [
              { user: authorUser, time: row.created_at || row.createdAt || new Date().toISOString(), type: "create", label: "최초 등록" }
            ];
            if (metaTap) {
              history.push({ user: metaTap, time: row.last_updated || new Date().toISOString(), type: "tap", label: "+1 탭" });
            }
          }
          return {
            id: row.id,
            category: row.category,
            question: String(row.question || "").replace(/<!--by:.*?-->/g, '').trim(),
            count: row.count,
            createdAt: row.created_at || row.createdAt,
            lastUpdated: row.last_updated || row.lastUpdated,
            createdBy: authorUser,
            history: history
          };
        });
        saveMfaqLogs();
      } else {
        const savedMfaq = localStorage.getItem("warehouse_mfaq_logs");
        mfaqLogs = savedMfaq ? JSON.parse(savedMfaq) : [];
      }
    } catch (err) {
      console.warn("Supabase MFAQ load error:", err);
      const savedMfaq = localStorage.getItem("warehouse_mfaq_logs");
      mfaqLogs = savedMfaq ? JSON.parse(savedMfaq) : [];
    }
  } else {
    const savedMfaq = localStorage.getItem("warehouse_mfaq_logs");
    mfaqLogs = savedMfaq ? JSON.parse(savedMfaq) : [];
  }

  if (window.__dataLoadIncomplete) {
    if (prevGood) {
      masterCatalog = prevGood.masterCatalog;
      historyLogs = prevGood.historyLogs;
      storeInboundLogs = prevGood.storeInboundLogs;
    }
    if (typeof showToast === "function") {
      showToast("⚠️ 서버에서 최신 기록을 다 불러오지 못했습니다. 지금 보이는 재고가 최신이 아닐 수 있어요. 인터넷 연결 후 상단 새로고침을 눌러 주세요.", "danger");
    }
    window.__staleData = true;
  } else {
    window.__serverDataLoaded = true;
    window.__staleData = false;
  }
  // 이전에 휴대폰에 저장된 목록에 시스템용 행이 섞여 있어도 MFAQ에서는 빼기
  if (Array.isArray(mfaqLogs)) mfaqLogs = mfaqLogs.filter(r => !isMfaqSystemRow(r));
  rebuildMasterCatalogMap();
  invalidateStockCache();
  updateMfaqBadge();
  // [자동 삭제 중지] 예전에는 데이터를 불러올 때마다 마이너스 재고 품목의 입출고 기록을 자동으로 전부 삭제했습니다.
  // 정리가 필요하면 화면의 "마이너스 재고 정리" 버튼(확인 창 있음)을 사용하세요.
}

function saveMasterCatalog() {
  try {
    localStorage.setItem("warehouse_master_catalog", JSON.stringify(masterCatalog));
  } catch (err) {
    showToast("로컬 스토리지용량이 부족하여 마스터 데이터 저장에 실패했습니다.", "danger");
  }
  rebuildMasterCatalogMap();
}

async function saveHistoryLogs(log) {
  let insertedId = null;
  if (supabaseClient) {
    try {
      const dbLog = { ...log };
      delete dbLog.timestamp; // Remove timestamp as it causes schema error
      delete dbLog.artName;
      delete dbLog.artname;
      
      const { data, error } = await supabaseClient
        .from("inventory_logs")
        .insert([dbLog])
        .select();
      if (!error && data && data.length > 0) {
        insertedId = data[0].id;
        log.id = insertedId;
        log.created_at = data[0].created_at;
      }
    } catch (err) {
      console.warn("Supabase saveHistoryLogs error:", err);
    }
  }
  try {
    localStorage.setItem("warehouse_history_logs", JSON.stringify(historyLogs));
  } catch (err) {}
  return insertedId;
}

async function saveOrderLogs(order) {
  if (typeof isViewerUser !== 'undefined' && isViewerUser) {
    showToast("Viewer(읽기 전용) 계정은 오더를 요청할 수 없습니다.", "warning");
    return null;
  }
  let insertedId = null;
  if (supabaseClient) {
    try {
      const dbOrder = { ...order };
      delete dbOrder.timestamp; // Remove timestamp as it causes schema error
      const { data, error } = await supabaseClient
        .from("order_requests")
        .insert([dbOrder])
        .select();
      
      if (!error && data && data.length > 0) {
        insertedId = data[0].id;
        order.id = insertedId;
        order.created_at = data[0].created_at;
      }
    } catch (err) {
      console.warn("Supabase saveOrderLogs error:", err);
    }
  }
  try {
    localStorage.setItem("warehouse_order_logs", JSON.stringify(orderLogs));
  } catch (err) {}
  return insertedId;
}

// Date Default (Today, Local Timezone Safe)
function getAppLocalDateString(d = new Date()) {
  const target = (d instanceof Date && !isNaN(d)) ? d : new Date();
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function initFormDate() {
  const today = (typeof window.getTodayDateString === "function") ? window.getTodayDateString() : getAppLocalDateString();
  const regDateElem = document.getElementById("reg-date");
  if (regDateElem && !regDateElem.value) regDateElem.value = today;

  const orderDateElem = document.getElementById("order-date");
  if (orderDateElem && !orderDateElem.value) orderDateElem.value = today;

  const storeDateElem = document.getElementById("store-inbound-date");
  if (storeDateElem && !storeDateElem.value) storeDateElem.value = today;

  const auditDateElem = document.getElementById("audit-date");
  if (auditDateElem && !auditDateElem.value) auditDateElem.value = today;
}

// Tab Switching (With Access Control)
function switchTab(tabId, btnElement) {
  // Access Restrictions
  if (tabId === "master" && !isAdminUser) {
    showToast("마스터 데이터 관리는 관리자(Admin) 전용 기능입니다.", "danger");
    return;
  }

  document.querySelectorAll(".tab-page").forEach(page => page.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach(btn => btn.classList.remove("active"));

  const targetTab = document.getElementById(`tab-${tabId}`);
  if (targetTab) targetTab.classList.add("active");
  if (btnElement) btnElement.classList.add("active");

  if (tabId === "stock") {
    stockDisplayLimit = RENDER_LIMIT;
    renderStockLookup();
  }
  if (tabId === "register" || tabId === "order" || tabId === "store-inbound") {
    initFormDate();
  }
  if (tabId === "order") {
    renderOrderLogs();
  }
  if (tabId === "picklist") {
    renderPickList();
  }
  if (tabId === "history") {
    historyDisplayLimit = RENDER_LIMIT;
    populateArticleFilterDropdown();
    renderHistoryLogs();
  }
  if (tabId === "master") {
    masterDisplayLimit = RENDER_LIMIT;
    renderMasterCatalog();
  }
  if (tabId === "mfaq") {
    renderMfaq();
  }
  if (tabId === "store-inbound") {
    initFormDate();
    if (typeof renderStoreInboundSavedList === "function") {
      renderStoreInboundSavedList();
    }
    if (typeof renderStoreInboundCart === "function") {
      renderStoreInboundCart();
    }
    setTimeout(() => {
      const inputEl = document.getElementById("store-barcode-input");
      if (inputEl) inputEl.focus();
    }, 150);
  }
  if (tabId === "audit") {
    if (typeof initAuditTab === "function") {
      initAuditTab();
    }
    setTimeout(() => {
      const artNoInput = document.getElementById("audit-artno");
      if (artNoInput) artNoInput.focus();
    }, 150);
  }
  if (tabId === "update-history") {
    if (typeof window.loadNoticeBoardLogs === "function") {
      window.loadNoticeBoardLogs();
    } else if (typeof window.renderNoticeBoard === "function") {
      window.renderNoticeBoard();
    }
  }
}

// Type Toggle (입고/출고)
function updateTypeToggle() {
  const checkedOption = document.querySelector('input[name="reg-type"]:checked');
  if (!checkedOption) return;

  const selectedType = checkedOption.value;
  const labelIn = document.getElementById("label-type-in");
  const labelOut = document.getElementById("label-type-out");

  if (selectedType === "입고") {
    labelIn.className = "toggle-option active-in";
    labelOut.className = "toggle-option";
  } else {
    labelIn.className = "toggle-option";
    labelOut.className = "toggle-option active-out";
  }

  // 출고 때는 창고 구역 선택칸을 숨김 (출고는 위치를 바꾸지 않음)
  const locGroup = document.getElementById("reg-loc-group");
  if (locGroup) locGroup.style.display = "none";   // 구역은 입고 저장 때 팝업으로 선택

  const reqBadge = document.getElementById("reg-loc-req-badge");
  if (reqBadge) {
    if (selectedType === "입고") {
      reqBadge.textContent = "(입고 시 필수)";
      reqBadge.style.color = "#ef4444";
    } else {
      reqBadge.textContent = "(선택)";
      reqBadge.style.color = "#64748b";
    }
  }

  const artNoInput = document.getElementById("reg-artno");
  if (artNoInput && typeof updateRegLocationGuideBanner === 'function') {
    updateRegLocationGuideBanner(artNoInput.value.trim(), undefined, selectedType);
  }
  if (typeof window.updateRegStockPreview === 'function') {
    window.updateRegStockPreview();
  }
}

// --- LIVE AUTOCOMPLETE SEARCH LOGIC ---
function handleAutocompleteInput(query, target = "register") {
  const cleanQuery = query.trim().toLowerCase();
  const dropdownId = target === "order" ? "order-autocomplete-dropdown" : target === "ptag" ? "ptag-autocomplete-dropdown" : "reg-autocomplete-dropdown";
  const nameDropdownId = target === "order" ? "order-name-autocomplete-dropdown" : target === "ptag" ? "ptag-name-autocomplete-dropdown" : "reg-name-autocomplete-dropdown";
  
  const dropdown = document.getElementById(dropdownId);
  const nameDropdown = document.getElementById(nameDropdownId);
  if (nameDropdown) nameDropdown.classList.remove("active");

  if (target === "order") onOrderArtNoInput(query);
  else if (target === "ptag") onPtagArtNoInput(query);
  else onArtNoInput(query);

  if (!cleanQuery) {
    if (dropdown) dropdown.classList.remove("active");
    return;
  }

  const matches = masterCatalog.filter(item => 
    item.artNo.toLowerCase().includes(cleanQuery) ||
    item.artName.toLowerCase().includes(cleanQuery) ||
    (item.hfb && item.hfb.toLowerCase().includes(cleanQuery))
  ).slice(0, 10);

  if (matches.length === 0 || !dropdown) {
    if (dropdown) dropdown.classList.remove("active");
    return;
  }

  dropdown.innerHTML = matches.map(item => `
    <div class="autocomplete-item" onclick="selectAutocompleteItem('${item.artNo}', '${target}')">
      <div class="art-info">
        <div class="art-no-row">
          ${item.hfb ? `<span style="background:#e0f2fe; color:#0369a1; font-size:10px; font-weight:700; padding:1px 5px; border-radius:3px;">${item.hfb}</span>` : ''}
          <span class="art-no">${item.artNo}</span>
        </div>
        <div class="art-name">${item.artName}</div>
      </div>
      <i class="fa-solid fa-check" style="color:#2563eb; font-size:12px;"></i>
    </div>
  `).join("");

  dropdown.classList.add("active");
}

function handleAutocompleteNameInput(query, target = "register") {
  const cleanQuery = query.trim().toLowerCase();
  const dropdownId = target === "order" ? "order-name-autocomplete-dropdown" : target === "ptag" ? "ptag-name-autocomplete-dropdown" : "reg-name-autocomplete-dropdown";
  const artnoDropdownId = target === "order" ? "order-autocomplete-dropdown" : target === "ptag" ? "ptag-autocomplete-dropdown" : "reg-autocomplete-dropdown";

  const dropdown = document.getElementById(dropdownId);
  const artnoDropdown = document.getElementById(artnoDropdownId);
  if (artnoDropdown) artnoDropdown.classList.remove("active");

  if (!cleanQuery) {
    if (dropdown) dropdown.classList.remove("active");
    return;
  }

  const matches = masterCatalog.filter(item => 
    item.artName.toLowerCase().includes(cleanQuery) ||
    item.artNo.toLowerCase().includes(cleanQuery) ||
    (item.hfb && item.hfb.toLowerCase().includes(cleanQuery))
  ).slice(0, 10);

  if (matches.length === 0 || !dropdown) {
    if (dropdown) dropdown.classList.remove("active");
    return;
  }

  dropdown.innerHTML = matches.map(item => `
    <div class="autocomplete-item" onclick="selectAutocompleteItem('${item.artNo}', '${target}')">
      <div class="art-info">
        <div class="art-no-row">
          ${item.hfb ? `<span style="background:#e0f2fe; color:#0369a1; font-size:10px; font-weight:700; padding:1px 5px; border-radius:3px;">${item.hfb}</span>` : ''}
          <span class="art-no">${item.artNo}</span>
        </div>
        <div class="art-name">${item.artName}</div>
      </div>
      <i class="fa-solid fa-check" style="color:#2563eb; font-size:12px;"></i>
    </div>
  `).join("");

  dropdown.classList.add("active");
}

function selectAutocompleteItem(artNo, target = "register") {
  if (target === "order") {
    const artNoInput = document.getElementById("order-artno");
    if (artNoInput) artNoInput.value = artNo;
    onOrderArtNoInput(artNo);
  } else if (target === "ptag") {
    const artNoInput = document.getElementById("ptag-artno");
    if (artNoInput) artNoInput.value = artNo;
    onPtagArtNoInput(artNo);
  } else {
    const artNoInput = document.getElementById("reg-artno");
    if (artNoInput) artNoInput.value = artNo;
    onArtNoInput(artNo);
  }
  closeAllAutocompletes();
}

function closeAllAutocompletes() {
  document.querySelectorAll(".autocomplete-dropdown").forEach(d => d.classList.remove("active"));
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".autocomplete-wrapper")) {
    closeAllAutocompletes();
  }
});

// Auto Lookup Article Name for Register Tab
function onArtNoInput(artNoValue) {
  const cleanNo = artNoValue.trim();
  const artNameInput = document.getElementById("reg-artname");
  const stockPreview = document.getElementById("reg-current-stock");
  const icon = document.getElementById("artname-status-icon");

  if (!cleanNo) {
    if (artNameInput) artNameInput.value = "";
    if (stockPreview) stockPreview.textContent = "- 개";
    if (icon) icon.innerHTML = '<i class="fa-solid fa-circle-info"></i>';
    if (typeof updateRegLocationGuideBanner === 'function') updateRegLocationGuideBanner("");
    return;
  }

  const product = (typeof resolveMasterProduct === 'function') ? resolveMasterProduct(cleanNo) : null;
  const isFound = product && !product.isUnregistered;
  const artNameMatch = isFound ? product.artName : (typeof masterCatalogMap !== 'undefined' && masterCatalogMap ? masterCatalogMap.get(cleanNo) : "");
  const targetArtNo = isFound ? product.artNo : cleanNo;

  // Auto populate location from masterCatalog if available
  const locInput = document.getElementById("reg-location");
  let matchedLocation = product ? product.location : null;
  if (!matchedLocation && typeof masterCatalog !== "undefined" && Array.isArray(masterCatalog)) {
    const mItem = masterCatalog.find(m => {
      const mNo = String(m.artNo || m.artno || "").trim();
      return mNo === targetArtNo || mNo.replace(/\D/g, '') === targetArtNo.replace(/\D/g, '');
    });
    if (mItem && mItem.location && mItem.location !== "미지정") {
      matchedLocation = mItem.location;
    }
  }
  if (matchedLocation && locInput && (!locInput.value.trim() || locInput.value.trim() === "미지정")) {
    locInput.value = matchedLocation;
    if (typeof updateRegLocationButtons === 'function') updateRegLocationButtons();
  }

  if (isFound || artNameMatch) {
    if (artNameInput) artNameInput.value = artNameMatch;
    if (icon) icon.innerHTML = '<i class="fa-solid fa-circle-check" style="color: #059669;"></i>';
    
    const currentStock = getItemStock(targetArtNo);
    if (stockPreview) {
      stockPreview.textContent = `${currentStock} 개`;
      stockPreview.style.color = currentStock > 0 ? "#059669" : "#dc2626";
    }
    if (typeof updateRegProductThumb === 'function') updateRegProductThumb(targetArtNo, artNameMatch);
  } else {
    if (icon) icon.innerHTML = '<i class="fa-solid fa-triangle-exclamation" style="color: #d97706;" title="미등록 제품 번호"></i>';
    const currentStock = getItemStock(targetArtNo);
    if (stockPreview) {
      stockPreview.textContent = `${currentStock} 개`;
      stockPreview.style.color = currentStock > 0 ? "#059669" : "#64748b";
    }
    if (typeof updateRegProductThumb === 'function') updateRegProductThumb(targetArtNo, "");
  }

  if (typeof updateRegLocationGuideBanner === 'function') {
    updateRegLocationGuideBanner(targetArtNo);
  }
  if (typeof window.updateRegStockPreview === 'function') {
    window.updateRegStockPreview();
  }
}

function getPendingPickQty(artNo) {
  return orderLogs
    .filter(log => log.artNo === artNo && log.status === "출고대기")
    .reduce((sum, log) => sum + log.qty, 0);
}

// Auto Lookup Article Name for Order Request Tab
function onOrderArtNoInput(artNoValue) {
  const cleanNo = artNoValue.trim();
  const artNameInput = document.getElementById("order-artname");
  const icon = document.getElementById("order-artname-status-icon");
  const stockPreview = document.getElementById("order-current-stock");
  const takeFromStockBtn = document.getElementById("btn-take-from-stock");

  if (!cleanNo) {
    artNameInput.value = "";
    if (stockPreview) stockPreview.textContent = "- 개";
    if (icon) icon.innerHTML = '<i class="fa-solid fa-circle-info"></i>';
    if (takeFromStockBtn) takeFromStockBtn.style.display = 'none';
    return;
  }

  const artNameMatch = masterCatalogMap.get(cleanNo);
  const currentStock = getItemStock(cleanNo);
  const pendingQty = getPendingPickQty(cleanNo);
  const availableStock = currentStock - pendingQty;

  if (artNameMatch) {
    artNameInput.value = artNameMatch;
    if (icon) icon.innerHTML = '<i class="fa-solid fa-circle-check" style="color: #059669;"></i>';
    if (stockPreview) {
      if (pendingQty > 0) {
        stockPreview.innerHTML = `
          <div style="display:flex; flex-direction:column; gap:4px; font-size:14px; padding:4px 0;">
            <div>총 재고: ${currentStock}개</div>
            <div style="color:#b45309;">(출고 대기: -${pendingQty}개)</div>
            <div style="font-size:16px; color:${availableStock > 0 ? '#059669' : '#dc2626'};">가용 수량: ${availableStock}개</div>
          </div>
        `;
      } else {
        stockPreview.textContent = `${availableStock} 개`;
        stockPreview.style.color = availableStock > 0 ? "#059669" : "#dc2626";
      }
    }
    
    if (availableStock > 0) {
      showToast(`가용 재고가 ${availableStock}개 있습니다! 챙길 목록에 바로 담을 수 있습니다.`, "success");
      if (takeFromStockBtn) takeFromStockBtn.style.display = 'flex';
    } else {
      if (takeFromStockBtn) takeFromStockBtn.style.display = 'none';
    }
  } else {
    if (icon) icon.innerHTML = '<i class="fa-solid fa-circle-exclamation" style="color: #d97706;"></i>';
    if (stockPreview) {
      stockPreview.textContent = `${availableStock} 개`;
      stockPreview.style.color = availableStock > 0 ? "#059669" : "#64748b";
    }
    if (takeFromStockBtn) takeFromStockBtn.style.display = 'none';
  }
}

// Calculate cached stock Map
function buildStockMap() {
  if (cachedStockMap) return cachedStockMap;

  const stockMap = new Map();

  for (let i = 0; i < masterCatalog.length; i++) {
    const item = masterCatalog[i];
    stockMap.set(item.artNo, {
      artNo: item.artNo,
      artName: item.artName,
      location: item.location || "미지정",
      totalIn: 0,
      totalOut: 0,
      currentStock: 0
    });
  }

  for (let i = 0; i < historyLogs.length; i++) {
    const log = historyLogs[i];
    let entry = stockMap.get(log.artNo);
    if (!entry) {
      entry = {
        artNo: log.artNo,
        artName: log.artName,
        totalIn: 0,
        totalOut: 0,
        currentStock: 0
      };
      stockMap.set(log.artNo, entry);
    }
    const qty = Number(log.qty) || 0;
    if (log.type === "입고") entry.totalIn += qty;
    if (log.type === "출고") entry.totalOut += qty;
  }

  stockMap.forEach(entry => {
    entry.currentStock = entry.totalIn - entry.totalOut;
  });

  cachedStockMap = stockMap;
  return stockMap;
}

function getItemStock(artNo) {
  const stockMap = buildStockMap();
  const entry = stockMap.get(artNo);
  return entry ? entry.currentStock : 0;
}

// --- NEW CART STATE ---
let regCartList = [];
let pendingRegUnregistered = null;

// --- REG CART LOGIC ---
async function handleAddRegCart(bypassUnregisteredCheck = false, bypassNegativeStockCheck = false) {
  if (typeof isViewerUser !== 'undefined' && isViewerUser) {
    showToast("Viewer(읽기 전용) 계정은 입출고를 등록할 수 없습니다.", "warning");
    return;
  }
  const date = document.getElementById("reg-date").value;
  const typeOption = document.querySelector('input[name="reg-type"]:checked');
  const type = typeOption ? typeOption.value : "입고";
  const rawArtNo = document.getElementById("reg-artno").value.trim();
  const artName = document.getElementById("reg-artname").value.trim();
  const qty = Number(document.getElementById("reg-qty").value);
  const locInput = document.getElementById("reg-location");
  const locVal = locInput ? locInput.value.trim() : "";

  if (!rawArtNo || !qty || qty <= 0) {
    showToast("아티클 번호와 수량을 올바르게 입력해주세요.", "danger");
    return;
  }

  // Mandatory Location Check for Inbound (입고)
  if (type === "입고" && (!locVal || locVal === "미지정")) {
    if (typeof playWarningBeep === 'function') playWarningBeep();
    if (typeof playWarningHaptic === 'function') playWarningHaptic();
    showToast("입고 시 보관할 창고 구역(B1, B2, 램프, B3)을 선택해 주세요! 📍", "warning");
    if (locInput) {
      locInput.style.border = "2px solid #ef4444";
      locInput.focus();
      setTimeout(() => { if (locInput) locInput.style.border = ""; }, 2500);
    }
    return;
  }

  // Resolve product using resolveMasterProduct to check if article number exists in masterCatalog (13,836 items)
  const product = (typeof resolveMasterProduct === 'function') ? resolveMasterProduct(rawArtNo) : null;
  const isUnregistered = product ? product.isUnregistered : (!masterCatalogMap.has(rawArtNo) && !masterCatalogMap.has(rawArtNo.padStart(8, '0')));
  const finalArtNo = product ? product.artNo : rawArtNo;

  if (isUnregistered && !bypassUnregisteredCheck) {
    if (typeof playWarningBeep === 'function') playWarningBeep();
    if (typeof playWarningHaptic === 'function') playWarningHaptic();
    openRegUnregisteredModal(finalArtNo, artName, qty, type, date, false);
    return;
  }

  // Negative stock warning check for outbound (출고)
  if (!bypassNegativeStockCheck && type === "출고" && typeof window.checkNegativeStock === "function") {
    const ok = await window.checkNegativeStock(finalArtNo, artName || (product ? product.artName : ""), qty);
    if (!ok) return;
  }

  const resolvedName = (product && !product.isUnregistered && product.artName)
    ? product.artName
    : (artName || "기타 품목");

  // 창고 구역은 입고일 때만 저장 (출고는 위치를 바꾸지 않음)
  regCartList.push({ date, type, artNo: finalArtNo, artName: resolvedName, qty, loc: type === "입고" ? locVal : "" });
  renderRegCart();
  
  document.getElementById("reg-artno").value = "";
  document.getElementById("reg-artname").value = "";
  document.getElementById("reg-qty").value = "";
  document.getElementById("reg-current-stock").textContent = "- 개";
  if (typeof updateRegProductThumb === 'function') updateRegProductThumb("", "");
  if (typeof updateRegLocationGuideBanner === 'function') updateRegLocationGuideBanner("");
  document.getElementById("reg-artno").focus();
}
window.handleAddRegCart = handleAddRegCart;

async function handleSingleRegSave() {
  if (typeof isViewerUser !== 'undefined' && isViewerUser) {
    showToast("Viewer(읽기 전용) 계정은 입출고를 등록할 수 없습니다.", "warning");
    return;
  }
  const rawArtNo = document.getElementById("reg-artno").value.trim();
  const qty = Number(document.getElementById("reg-qty").value);
  const date = document.getElementById("reg-date").value;
  const typeOption = document.querySelector('input[name="reg-type"]:checked');
  const type = typeOption ? typeOption.value : "입고";
  const artName = document.getElementById("reg-artname").value.trim();
  const locInput = document.getElementById("reg-location");
  const locVal = locInput ? locInput.value.trim() : "";
  
  if (!rawArtNo || !qty || qty <= 0) {
    showToast("아티클 번호와 수량을 올바르게 입력해주세요.", "danger");
    return;
  }

  // Mandatory Location Check for Inbound (입고)
  if (type === "입고" && (!locVal || locVal === "미지정")) {
    if (typeof playWarningBeep === 'function') playWarningBeep();
    if (typeof playWarningHaptic === 'function') playWarningHaptic();
    showToast("입고 시 보관할 창고 구역(B1, B2, 램프, B3)을 선택해 주세요! 📍", "warning");
    if (locInput) {
      locInput.style.border = "2px solid #ef4444";
      locInput.focus();
      setTimeout(() => { if (locInput) locInput.style.border = ""; }, 2500);
    }
    return;
  }

  const product = (typeof resolveMasterProduct === 'function') ? resolveMasterProduct(rawArtNo) : null;
  const isUnregistered = product ? product.isUnregistered : (!masterCatalogMap.has(rawArtNo) && !masterCatalogMap.has(rawArtNo.padStart(8, '0')));
  const finalArtNo = product ? product.artNo : rawArtNo;

  if (isUnregistered) {
    if (typeof playWarningBeep === 'function') playWarningBeep();
    if (typeof playWarningHaptic === 'function') playWarningHaptic();
    openRegUnregisteredModal(finalArtNo, artName, qty, type, date, true);
    return;
  }

  // Negative stock warning check for outbound (출고)
  if (type === "출고" && typeof window.checkNegativeStock === "function") {
    const ok = await window.checkNegativeStock(finalArtNo, artName || (product ? product.artName : ""), qty);
    if (!ok) return;
  }
  
  await handleAddRegCart(true, true);
  processRegCart();
}
window.handleSingleRegSave = handleSingleRegSave;

// Unregistered Article Modal Handlers for Register Tab
window.openRegUnregisteredModal = function(artNo, currentArtName, qty, type, date, isSingleSave = false) {
  pendingRegUnregistered = { artNo, currentArtName, qty, type, date, isSingleSave };
  const modal = document.getElementById("reg-unregistered-modal");
  const artNoEl = document.getElementById("reg-unreg-modal-artno");
  const artNameInput = document.getElementById("reg-unreg-modal-artname");
  
  if (artNoEl) artNoEl.textContent = artNo;
  if (artNameInput) artNameInput.value = currentArtName || "";
  if (modal) modal.classList.add("active");
};

window.closeRegUnregisteredModal = function() {
  pendingRegUnregistered = null;
  const modal = document.getElementById("reg-unregistered-modal");
  if (modal) modal.classList.remove("active");
  const artNoInput = document.getElementById("reg-artno");
  if (artNoInput) {
    artNoInput.focus();
    artNoInput.select();
  }
};

window.confirmAddRegUnregisteredProduct = async function() {
  if (!pendingRegUnregistered) return;
  const { artNo, qty, type, date, isSingleSave } = pendingRegUnregistered;
  const customNameInput = document.getElementById("reg-unreg-modal-artname");
  const customName = (customNameInput && customNameInput.value.trim()) ? customNameInput.value.trim() : "미등록 품목";

  // Negative stock warning check if type is 출고
  if (type === "출고" && typeof window.checkNegativeStock === "function") {
    const ok = await window.checkNegativeStock(artNo, customName, qty);
    if (!ok) return;
  }

  const unregLocEl = document.getElementById("reg-location");
  const unregLoc = (type === "입고" && unregLocEl) ? unregLocEl.value.trim() : "";
  regCartList.push({ date, type, artNo, artName: customName, qty, loc: unregLoc });
  renderRegCart();

  document.getElementById("reg-artno").value = "";
  document.getElementById("reg-artname").value = "";
  document.getElementById("reg-qty").value = "";
  document.getElementById("reg-current-stock").textContent = "- 개";
  if (typeof updateRegProductThumb === 'function') updateRegProductThumb("", "");

  showToast(`[${artNo}] ${customName} (+${qty}개 담김)`, "warning");

  const modal = document.getElementById("reg-unregistered-modal");
  if (modal) modal.classList.remove("active");
  
  const shouldProcess = isSingleSave;
  pendingRegUnregistered = null;

  if (shouldProcess) {
    processRegCart();
  } else {
    const artNoInput = document.getElementById("reg-artno");
    if (artNoInput) artNoInput.focus();
  }
};

function renderRegCart() {
  const container = document.getElementById("reg-cart-list");
  const saveBtn = document.getElementById("btn-save");
  
  if (regCartList.length === 0) {
    container.style.display = "none";
    saveBtn.style.display = "none";
    container.innerHTML = "";
    return;
  }
  
  container.style.display = "flex";
  saveBtn.style.display = "flex";
  
  let html = "";
  regCartList.forEach((item, idx) => {
    html += `
      <div class="cart-item" style="display:flex; align-items:center; gap:10px;">
        ${typeof getProductThumbHtml === 'function' ? getProductThumbHtml(item.artNo, item.artName, 40) : ''}
        <div class="cart-item-info" style="flex:1; min-width:0;">
          <span class="cart-item-title" style="word-break:break-all;">${item.artNo} - ${item.artName}</span>
          <span class="cart-item-sub">${item.date} | ${item.type}</span>
        </div>
        <div class="cart-item-action" style="flex-shrink:0;">
          <span class="cart-item-qty">${item.qty}개</span>
          <button type="button" class="btn-remove-cart" onclick="removeRegCart(${idx})"><i class="fa-solid fa-xmark"></i></button>
        </div>
      </div>
    `;
  });
  html += `<div class="cart-summary"><span>총 담긴 항목</span><span style="color:#2563eb">${regCartList.length}건</span></div>`;
  container.innerHTML = html;
  if (typeof loadProductThumbnails === 'function') loadProductThumbnails();
}

function removeRegCart(idx) {
  regCartList.splice(idx, 1);
  renderRegCart();
}

async function processRegCart() {
  if (typeof isViewerUser !== 'undefined' && isViewerUser) {
    showToast("Viewer(읽기 전용) 계정은 입출고를 저장할 수 없습니다.", "warning");
    return;
  }
  if (regCartList.length === 0) return;
  
  const originalBtnText = document.getElementById("btn-save").innerHTML;
  document.getElementById("btn-save").innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> 저장 중...`;
  document.getElementById("btn-save").disabled = true;

  try {
    const { data, error } = await supabaseClient
      .from('inventory_logs')
      .insert(regCartList.map(item => ({
        date: item.date,
        type: item.type,
        artNo: item.artNo,
        qty: item.qty,
        user: currentUser || "system"
      })))
      .select();

    if (error) throw error;
    
    if (data) {
      data.forEach(inserted => {
        let cleanNo = String(inserted.artno || inserted.artNo || "").trim();
        const digitsOnly = cleanNo.replace(/\D/g, '');
        if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
          cleanNo = digitsOnly.padStart(8, '0');
        }
        const matchingCartItem = regCartList.find(c => c.artNo === cleanNo || c.artNo === digitsOnly);
        let resolvedName = (matchingCartItem && matchingCartItem.artName && matchingCartItem.artName !== "null")
          ? matchingCartItem.artName
          : "";
        if (!resolvedName && typeof masterCatalogMap !== 'undefined' && masterCatalogMap) {
          resolvedName = masterCatalogMap.get(cleanNo) || masterCatalogMap.get(digitsOnly) || "";
        }
        if (!resolvedName || resolvedName === "null") {
          resolvedName = "기타 품목";
        }

        const localLog = {
          ...inserted,
          artNo: cleanNo,
          artName: resolvedName,
          created_at: inserted.created_at || new Date().toISOString()
        };
        historyLogs.unshift(localLog);
        if (!masterCatalogMap.has(cleanNo) && !masterCatalogMap.has(digitsOnly)) {
          masterCatalog.push({ artNo: cleanNo, artName: resolvedName });
          saveMasterCatalog();
        }
      });
      populateArticleFilterDropdown();
      
      // 창고 구역 변경은 "입고" 항목에만 적용 (출고는 위치를 건드리지 않음)
      const locByArt = new Map();
      regCartList.forEach(item => {
        if (item.type !== "입고") return;
        const lv = String(item.loc || "").trim();
        if (lv && lv !== "미지정") locByArt.set(item.artNo, lv);
      });

      if (locByArt.size && supabaseClient) {
        locByArt.forEach((lv, artNo) => {
          let mItem = masterCatalog.find(m => m.artNo === artNo);
          if (!mItem) {
            mItem = { artNo: artNo, artName: "신규 품목" };
            masterCatalog.push(mItem);
          }
          mItem.location = lv;
        });
        saveMasterCatalog();
        rebuildMasterCatalogMap();
        locByArt.forEach((lv, artNo) => {
          supabaseClient.from("master_catalog").update({ location: lv }).eq("artno", artNo).then(({error}) => {
            if (error) console.warn("Failed to update location for " + artNo, error);
          });
        });
      }
    }
    
    invalidateStockCache();
    renderStockLookup();
    renderHistoryLogs();
    
    showToast(`총 ${regCartList.length}건의 항목이 일괄 저장되었습니다!`, "success");
    playSuccessFeedback();
    
    regCartList = [];
    renderRegCart();
    initFormDate();
  } catch (err) {
    console.error("Supabase insert error:", err);
    showToast("일괄 저장 실패: " + err.message, "danger");
  } finally {
    document.getElementById("btn-save").innerHTML = originalBtnText;
    document.getElementById("btn-save").disabled = false;
  }
}

// --- NEW ORDER REQUEST HANDLER ---
async function handleAddToPickList() {
  const date = document.getElementById("order-date").value;
  const artNo = document.getElementById("order-artno").value.trim();
  const artName = document.getElementById("order-artname").value.trim();
  const qty = Number(document.getElementById("order-qty").value);

  if (!artNo || !qty || qty <= 0) {
    showToast("아티클 번호와 수량을 올바르게 입력해주세요.", "danger");
    return;
  }

  const currentStock = getItemStock(artNo);
  const pendingQty = getPendingPickQty(artNo);
  const availableStock = currentStock - pendingQty;
  if (qty > availableStock) {
    showToast(`가용 재고(${availableStock}개)보다 챙길 수량이 많습니다. 수량을 조정해주세요.`, "danger");
    return;
  }

  const newPick = {
    date: date,
    artNo: artNo,
    artName: artName || "기타 품목",
    qty: qty,
    user: currentUser || "-",
    status: "출고대기"
  };

  try {
    const originalBtnText = document.getElementById("btn-take-from-stock").innerHTML;
    document.getElementById("btn-take-from-stock").innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> 저장 중...`;
    document.getElementById("btn-take-from-stock").disabled = true;

    await saveOrderLogs(newPick);

    orderLogs.unshift(newPick);

    showToast(`'${artName}' ${qty}개가 창고 챙기기 목록에 담겼습니다!`, "success");
    playSuccessFeedback();

    // Reset form
    document.getElementById("order-artno").value = "";
    document.getElementById("order-artname").value = "";
    document.getElementById("order-qty").value = "";
    const takeFromStockBtn = document.getElementById("btn-take-from-stock");
    if (takeFromStockBtn) takeFromStockBtn.style.display = 'none';
    document.getElementById("order-current-stock").textContent = "- 개";

    initFormDate(); // 날짜 자동 업데이트

    renderOrderLogs();
    
    document.getElementById("btn-take-from-stock").innerHTML = originalBtnText;
    document.getElementById("btn-take-from-stock").disabled = false;
  } catch (err) {
    console.error("Supabase insert error:", err);
    showToast("챙기기 목록 저장 실패: " + err.message, "danger");
    document.getElementById("btn-take-from-stock").disabled = false;
  }
}

async function handleOrderSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (typeof isViewerUser !== 'undefined' && isViewerUser) {
    showToast("Viewer(읽기 전용) 계정은 오더를 요청할 수 없습니다.", "warning");
    return;
  }

  const date = document.getElementById("order-date").value;
  const artNo = document.getElementById("order-artno").value.trim();
  const artName = document.getElementById("order-artname").value.trim();
  const qty = Number(document.getElementById("order-qty").value);

  if (!artNo || !qty || qty <= 0) {
    showToast("아티클 번호와 수량을 올바르게 입력해주세요.", "danger");
    return;
  }

  const newOrder = {
    date: date,
    artNo: artNo,
    artName: artName || "기타 품목",
    qty: qty,
    user: currentUser || "-",
    status: "요청됨"
  };

  try {
    await saveOrderLogs(newOrder);

    orderLogs.unshift(newOrder);

    showToast(`'${artName}' ${qty}개 오더 요청이 완료되었습니다!`, "success");
    playSuccessFeedback();

    // Reset form
    document.getElementById("order-artno").value = "";
    document.getElementById("order-artname").value = "";
    document.getElementById("order-qty").value = "";
    initFormDate(); // 날짜 자동 업데이트

    renderOrderLogs();
  } catch (err) {
    console.error("Supabase order insert error:", err);
    showToast("오더 저장 실패: " + err.message, "danger");
  }
}

function renderOrderLogs() {
  const container = document.getElementById("order-logs-container");
  if (!container) return;

  if (orderLogs.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 30px; color: #94a3b8;">
        <i class="fa-solid fa-cart-shopping" style="font-size: 32px; margin-bottom: 8px;"></i>
        <p>등록된 오더 요청 내역이 없습니다.</p>
      </div>
    `;
    return;
  }
  container.innerHTML = orderLogs.map((item, index) => {
    const statusText = item.status || '요청됨';
    let bgColor = '#e0e7ff';
    let textColor = '#4338ca';
    if (statusText === '수락') { bgColor = '#dcfce7'; textColor = '#166534'; }
    if (statusText === '보류') { bgColor = '#fee2e2'; textColor = '#991b1b'; }
    if (statusText === '출고대기') { bgColor = '#fef3c7'; textColor = '#b45309'; }
    if (statusText === '출고완료') { bgColor = '#f3f4f6'; textColor = '#4b5563'; }

    let statusHtml = `<span class="hist-badge" style="background-color: ${bgColor}; color: ${textColor};">${statusText}</span>`;
    
    if (isAdminUser) {
      statusHtml = `
        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
          ${statusHtml}
          <div style="display:flex; gap:4px; margin-top:2px;">
            <button type="button" onclick="updateOrderStatus(${index}, '수락')" style="font-size:10px; padding:2px 7px; border:none; background:#16a34a; color:white; border-radius:4px; font-weight:700; cursor:pointer;">수락</button>
            <button type="button" onclick="updateOrderStatus(${index}, '보류')" style="font-size:10px; padding:2px 7px; border:none; background:#d97706; color:white; border-radius:4px; font-weight:700; cursor:pointer;">보류</button>
            <button type="button" onclick="deleteOrderLog(${index})" style="font-size:10px; padding:2px 7px; border:1px solid #fca5a5; background:#fee2e2; color:#dc2626; border-radius:4px; font-weight:700; cursor:pointer;">삭제</button>
          </div>
        </div>
      `;
    } else {
      statusHtml = `
        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
          ${statusHtml}
          <div style="display:flex; gap:4px; margin-top:2px;">
            <button type="button" onclick="deleteOrderLog(${index})" style="font-size:10px; padding:2px 7px; border:1px solid #fca5a5; background:#fee2e2; color:#dc2626; border-radius:4px; font-weight:700; cursor:pointer;">삭제</button>
          </div>
        </div>
      `;
    }

    let displayTime = item.date;
    if (item.created_at) {
      const d = new Date(item.created_at);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      displayTime = `${yyyy}-${mm}-${dd} ${hh}:${min}`;
    }

    return `
    <div class="history-item" style="border-left-color: #6366f1;">
      <div class="hist-left">
        <span class="hist-date"><i class="fa-regular fa-clock"></i> ${displayTime} · ${item.user}</span>
        <div class="hist-name">${item.artName}</div>
        <span class="hist-artno">번호: ${item.artNo}</span>
      </div>
      <div class="hist-right">
        ${statusHtml}
        <div class="hist-qty" style="color: #4338ca; margin-top:4px;">
          ${item.qty}개
        </div>
      </div>
    </div>
    `;
  }).join("");
  
  renderPickList();
}

function renderPickList() {
  const container = document.getElementById("picklist-container");
  if (!container) return;

  const pendingPicks = orderLogs.filter(log => log.status === "출고대기");

  if (pendingPicks.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 30px; color: #94a3b8;">
        <i class="fa-solid fa-box-open" style="font-size: 32px; margin-bottom: 8px;"></i>
        <p>챙겨야 할 대기 목록이 없습니다.</p>
      </div>
    `;
    return;
  }

  let html = "";
  orderLogs.forEach((item, index) => {
    if (item.status === "출고대기") {
      let displayTime = item.date;
      if (item.created_at) {
        const d = new Date(item.created_at);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        displayTime = `${yyyy}-${mm}-${dd} ${hh}:${min}`;
      }
      html += `
        <div class="history-item" style="border-left-color: #f59e0b; background-color: #fffbeb;">
          <div class="hist-left">
            <span class="hist-date"><i class="fa-regular fa-clock"></i> ${displayTime} · ${item.user} 요청</span>
            <div class="hist-name">${item.artName}</div>
            <span class="hist-artno">번호: ${item.artNo}</span>
          </div>
          <div class="hist-right" style="align-items:flex-end;">
            <div class="hist-qty" style="color: #b45309; font-size: 18px;">${item.qty}개</div>
            <button type="button" class="btn-submit" style="background-color: #059669; font-size: 12px; padding: 8px 12px; margin-top: 6px; width: 100%; display: flex; align-items: center; justify-content: center; gap: 4px;" onclick="completePickItem(${index})">
              <i class="fa-solid fa-check"></i> 챙김 완료 (출고)
            </button>
          </div>
        </div>
      `;
    }
  });
  container.innerHTML = html;
}

async function completePickItem(index) {
  const pickItem = (typeof index === 'string' && index.indexOf('-') !== -1)
    ? orderLogs.find(log => String(log.id) === String(index))
    : orderLogs[index];
  if (!pickItem || pickItem.status === "출고완료" || pickItem.status === "완료") return;

  if (typeof window.completePickItem_custom === "function") {
    await window.completePickItem_custom(pickItem.id || index);
    return;
  }
}

async function updateOrderStatus(index, newStatus) {
  if (!isAdminUser) return;
  const order = orderLogs[index];
  if (!order) return;

  order.status = newStatus;
  order.date = new Date().toISOString().split("T")[0]; // 날짜 자동 업데이트

  if (supabaseClient && order.id) {
    try {
      await supabaseClient
        .from("order_requests")
        .update({ status: newStatus, date: order.date })
        .eq("id", order.id);
    } catch (err) {
      console.warn("Supabase update error:", err);
    }
  }

  try {
    localStorage.setItem("warehouse_order_logs", JSON.stringify(orderLogs));
  } catch (err) {}

  showToast(`오더 상태가 '${newStatus}'(으)로 변경되었습니다.`, "success");
  renderOrderLogs();
}

async function deleteOrderLog(index) {
  if (typeof orderLogs === "undefined" || !orderLogs[index]) return;
  const targetOrder = orderLogs[index];
  const artName = targetOrder.artName || targetOrder.artNo;
  
  if (!confirm(`'${artName}' 오더 요청을 정말 삭제하시겠습니까?`)) return;
  
  const orderId = targetOrder.id;
  orderLogs.splice(index, 1);
  
  if (typeof supabaseClient !== "undefined" && supabaseClient && orderId) {
    try {
      await supabaseClient.from('order_requests').delete().eq('id', orderId);
    } catch (e) {
      console.warn("Delete order error:", e);
    }
  }
  
  if (typeof showToast === "function") showToast(`'${artName}' 오더 요청이 삭제되었습니다.`, "success");
  if (typeof renderOrderLogs === "function") renderOrderLogs();
}

// --- Excel Export Order Requests (ADMIN ONLY) ---
function exportOrdersToExcel() {
  if (!isAdminUser) {
    showToast("오더 추출 권한이 없습니다. (관리자 전용)", "danger");
    return;
  }

  if (orderLogs.length === 0) {
    showToast("추출할 오더 요청 내역이 없습니다.", "danger");
    return;
  }

  const exportData = orderLogs.map((item, index) => {
    const rawNo = String(item.artNo || "").trim();
    const digitsOnly = rawNo.replace(/\D/g, '');
    const numVal = digitsOnly ? parseInt(digitsOnly, 10) : rawNo;
    return {
      "연번": index + 1,
      "요청 날짜": item.date,
      "번호 (ARTNO)": numVal,
      "아티클 이름": item.artName,
      "요청 수량": Number(item.qty) || 1,
      "요청자": item.user,
      "상태": item.status || "요청됨"
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(exportData);

  for (let r = 2; r <= exportData.length + 1; r++) {
    const artCell = worksheet['C' + r];
    if (artCell && typeof artCell.v === 'number') {
      artCell.t = 'n';
      artCell.z = '00000000';
    }
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "오더요청");

  const todayStr = (typeof window.getTodayDateString === "function") ? window.getTodayDateString() : getAppLocalDateString();
  XLSX.writeFile(workbook, `오더_요청_내역_${todayStr}.xlsx`);
  showToast("관리자 권한으로 오더 요청 엑셀 파일(.xlsx) 추출을 완료했습니다!", "success");
}

// --- Stock Lookup View Logic & Enhanced Dashboard ---
function populateStockHFBDropdown() {
  const select = document.getElementById("stock-hfb-select");
  if (!select) return;

  const currentVal = select.value || "ALL";
  const hfbSet = new Set();
  masterCatalog.forEach(item => {
    if (item.hfb) hfbSet.add(item.hfb);
  });

  let html = '<option value="ALL">모든 HFB 카테고리</option>';
  Array.from(hfbSet).sort().forEach(hfb => {
    html += `<option value="${hfb}" ${hfb === currentVal ? 'selected' : ''}>${hfb}</option>`;
  });
  select.innerHTML = html;
}

function filterByStockStatus(status) {
  currentStockStatusFilter = status;
  
  const statusChips = ["all", "good", "low", "out"];
  statusChips.forEach(st => {
    const chip = document.getElementById(`chip-status-${st}`);
    if (chip) {
      if (st === status) chip.classList.add("active");
      else chip.classList.remove("active");
    }
  });

  stockDisplayLimit = RENDER_LIMIT;
  renderStockLookup();
}

function resetStockFilters() {
  const stockSearch = document.getElementById("stock-search");
  if (stockSearch) stockSearch.value = "";
  
  const hfbSelect = document.getElementById("stock-hfb-select");
  if (hfbSelect) hfbSelect.value = "ALL";
  
  const sortSelect = document.getElementById("stock-sort-select");
  if (sortSelect) sortSelect.value = "stock-desc";

  currentStockHFBFilter = "ALL";
  currentStockSort = "stock-desc";

  filterByStockStatus("all");
}

function onStockFilterChange() {
  const hfbSelect = document.getElementById("stock-hfb-select");
  if (hfbSelect) currentStockHFBFilter = hfbSelect.value;

  const sortSelect = document.getElementById("stock-sort-select");
  if (sortSelect) currentStockSort = sortSelect.value;

  stockDisplayLimit = RENDER_LIMIT;
  renderStockLookup();
}

function renderStockLookup() {
  const container = document.getElementById("stock-cards-container");
  if (!container) return;

  populateStockHFBDropdown();

  const searchQuery = document.getElementById("stock-search").value.trim().toLowerCase();
  const stockMap = buildStockMap();

  const stockList = [];
  stockMap.forEach(item => {
    if (!item.hfb) {
      const matchedMaster = masterCatalog.find(m => m.artNo === item.artNo);
      item.hfb = matchedMaster ? matchedMaster.hfb || "기타 HFB" : "기타 HFB";
    }
    stockList.push(item);
  });

  // Filter Stock List
  let filteredList = stockList;

  if (searchQuery) {
    filteredList = filteredList.filter(item =>
      item.artNo.toLowerCase().includes(searchQuery) ||
      item.artName.toLowerCase().includes(searchQuery) ||
      (item.hfb && item.hfb.toLowerCase().includes(searchQuery))
    );
  }

  if (currentStockStatusFilter === "good") {
    filteredList = filteredList.filter(item => item.currentStock > 5);
  } else if (currentStockStatusFilter === "low") {
    filteredList = filteredList.filter(item => item.currentStock > 0 && item.currentStock <= 5);
  } else if (currentStockStatusFilter === "out") {
    filteredList = filteredList.filter(item => item.currentStock === 0);
  } else if (currentStockStatusFilter === "negative") {
    filteredList = filteredList.filter(item => item.currentStock < 0);
  }

  if (currentStockHFBFilter && currentStockHFBFilter !== "ALL") {
    filteredList = filteredList.filter(item => item.hfb === currentStockHFBFilter);
  }

  // Sort Stock List
  filteredList.sort((a, b) => {
    if (currentStockSort === "stock-desc") return b.currentStock - a.currentStock;
    if (currentStockSort === "stock-asc") return a.currentStock - b.currentStock;
    if (currentStockSort === "negative-first") {
      const aNeg = a.currentStock < 0;
      const bNeg = b.currentStock < 0;
      if (aNeg && !bNeg) return -1;
      if (!aNeg && bNeg) return 1;
      return a.currentStock - b.currentStock;
    }
    if (currentStockSort === "name-asc") return a.artName.localeCompare(b.artName, "ko");
    if (currentStockSort === "artno-asc") return a.artNo.localeCompare(b.artNo);
    return 0;
  });

  document.getElementById("stock-count-text").textContent = `${filteredList.length}개 품목`;

  if (filteredList.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 40px 20px; color: #94a3b8; background:#fff; border-radius:14px; border:1px dashed #cbd5e1;">
        <i class="fa-solid fa-box-open" style="font-size: 40px; margin-bottom: 12px; color:#cbd5e1;"></i>
        <p style="font-weight:700; color:#64748b;">조건에 맞는 재고 항목이 없습니다.</p>
        <button type="button" class="btn-secondary sm" style="margin-top:12px;" onclick="resetStockFilters()">
          <i class="fa-solid fa-rotate-left"></i> 전체 보기로 필터 초기화
        </button>
      </div>
    `;
    return;
  }

  const visibleList = filteredList.slice(0, stockDisplayLimit);
  const maxStockRef = Math.max(...stockList.map(item => item.currentStock), 10);

  let html = visibleList.map(item => {
    const isNegative = item.currentStock < 0;
    const isOut = item.currentStock === 0;
    const isLow = item.currentStock > 0 && item.currentStock <= 5;
    
    const cardClass = isNegative ? "simple-stock-card negative" : isOut ? "simple-stock-card out" : isLow ? "simple-stock-card low" : "simple-stock-card";
    const statusText = isNegative ? "마이너스" : isOut ? "품절" : isLow ? "부족" : "안전";
    const statusClass = isNegative ? "status-negative" : isOut ? "status-out" : isLow ? "status-low" : "status-good";

    const updateInfo = (typeof window.getProductLatestUpdateTime === "function")
      ? window.getProductLatestUpdateTime(item.artNo)
      : { text: "최근 기록 없음", exactTime: "-", relative: "", action: "", user: "" };

    return `
      <div class="${cardClass} stock-card-item" data-artno="${item.artNo}" style="display:flex; align-items:flex-start; padding:9px 10px; gap:8px; border-radius:10px; background:#ffffff; border:1px solid #e2e8f0; margin-bottom:8px; box-shadow:0 1px 3px rgba(0,0,0,0.02); transition:all 0.15s ease;">
        <div style="display:flex; flex-direction:column; align-items:center; gap:4px; flex-shrink:0;">
          <input type="checkbox" class="stock-checkbox" value="${item.artNo}" onchange="if(typeof updateBulkSelection==='function') updateBulkSelection()" style="width:16px; height:16px; accent-color:#0058a3; cursor:pointer;">
          ${typeof getProductThumbHtml === 'function' ? getProductThumbHtml(item.artNo, item.artName, 44) : ''}
        </div>
        <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:4px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
              ${item.hfb ? `<span style="background:#eff6ff; color:#0284c7; font-size:10px; font-weight:800; padding:1px 5px; border-radius:4px; border:1px solid #bfdbfe;">${item.hfb}</span>` : ''}
              <span class="ssc-artno" style="font-size:12px; font-weight:800; color:#334155; font-family:monospace;">${item.artNo}</span>
            </div>
            <span class="ssc-status ${statusClass}" style="font-size:10px; padding:1.5px 6px; border-radius:10px; font-weight:800; ${isNegative ? 'background:#faf5ff; color:#7e22ce; border:1px solid #e9d5ff;' : ''}">${statusText}</span>
          </div>
          <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:6px;">
            <div style="font-size:13px; font-weight:800; color:#0f172a; line-height:1.3; word-break:keep-all; overflow-wrap:break-word; flex:1;">
              ${item.artName}
            </div>
            <div class="ssc-qty" style="display:flex; align-items:baseline; gap:2px; flex-shrink:0; text-align:right;">
              <span class="ssc-num" style="font-size:19px; font-weight:900; line-height:1; color:${isNegative ? '#9333ea' : isOut ? '#ef4444' : isLow ? '#d97706' : '#0f172a'};">${item.currentStock}</span>
              <span class="ssc-unit" style="font-size:11px; color:#64748b; font-weight:700;">개</span>
            </div>
          </div>
          <div style="font-size:10.5px; color:#64748b; display:flex; align-items:center; gap:4px; flex-wrap:wrap; line-height:1.25;">
            <span style="display:inline-flex; align-items:center; gap:3px; white-space:nowrap;">
              <i class="fa-regular fa-clock" style="color:#0058a3; font-size:9.5px;"></i>
              <span style="color:#64748b; font-weight:700; white-space:nowrap;">업데이트:</span>
              <strong style="color:#334155; font-weight:700; white-space:nowrap;">${updateInfo.text}</strong>
            </span>
            ${typeof window.getCycleCheckedBadgeHtml === 'function' ? window.getCycleCheckedBadgeHtml(item.artNo) : ''}
            ${updateInfo.user ? `
              <span style="color:#cbd5e1;">·</span>
              <span style="display:inline-flex; align-items:center; gap:2px; background:#f8fafc; color:#334155; font-size:9.5px; font-weight:700; padding:0 4px; border-radius:3px; border:1px solid #e2e8f0; white-space:nowrap;">
                <i class="fa-solid fa-user" style="color:#64748b; font-size:8px;"></i>
                <strong style="color:#0f172a;">${updateInfo.user}</strong>
              </span>
            ` : ''}
            ${updateInfo.action ? `
              <span style="color:#cbd5e1;">·</span>
              <span style="background:#f1f5f9; color:#475569; font-size:9.5px; font-weight:700; padding:0 4px; border-radius:3px; border:1px solid #e2e8f0; white-space:nowrap;">
                ${updateInfo.action}
              </span>
            ` : ''}
          </div>
          <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap; margin-top:2px;">
            <div style="display:flex; align-items:center; gap:4px;">
              <span style="background:#f8fafc; color:#475569; font-weight:700; font-size:10.5px; padding:2px 6px; border-radius:4px; display:inline-flex; align-items:center; gap:3px; border:1px solid #e2e8f0;">
                <i class="fa-solid fa-location-dot" style="color:#0058a3; font-size:9px;"></i> 구역: ${item.location || '미지정'}
              </span>
              <button type="button" style="background:#eff6ff; color:#0058a3; border:1px solid #bfdbfe; font-size:9.5px; font-weight:800; padding:2px 5px; border-radius:4px; cursor:pointer;" onclick="if(typeof setSingleLocation==='function') setSingleLocation('${item.artNo}')">구역 변경</button>
            </div>
            <div class="ssc-quick-btns" style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
              <button type="button" class="btn-sm btn-quick-in" style="padding:3px 8px; font-size:11px; font-weight:800; border-radius:5px; background:#f0fdf4; color:#166534; border:1px solid #bbf7d0; cursor:pointer; white-space:nowrap; display:inline-flex; align-items:center; justify-content:center; line-height:1; height:24px; box-sizing:border-box;" onclick="quickActionRegister('${item.artNo}', '입고')">+ 입고</button>
              <button type="button" class="btn-sm btn-quick-out" style="padding:3px 8px; font-size:11px; font-weight:800; border-radius:5px; background:#fff1f2; color:#9f1239; border:1px solid #fecdd3; cursor:pointer; white-space:nowrap; display:inline-flex; align-items:center; justify-content:center; line-height:1; height:24px; box-sizing:border-box;" onclick="quickActionRegister('${item.artNo}', '출고')">- 출고</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join("");

  if (filteredList.length > stockDisplayLimit) {
    html += `
      <div style="text-align:center; margin:16px 0 20px 0; display:flex; justify-content:center;">
        <button type="button" class="btn-load-more-simple" onclick="loadMoreStockItems()">더 보기 <i class="fa-solid fa-chevron-down"></i></button>
      </div>
    `;
  }

  container.innerHTML = html;
}

// Multi-Tab Dashboard (High TOP 10, Low TOP 10, HFB Breakdown)
function switchDashboardTab(type) {
  currentDashboardTab = type;

  const btnHigh = document.getElementById("dash-tab-high");
  const btnLow = document.getElementById("dash-tab-low");
  const btnHfb = document.getElementById("dash-tab-hfb");
  const viewHigh = document.getElementById("dash-view-high");
  const viewLow = document.getElementById("dash-view-low");
  const viewHfb = document.getElementById("dash-view-hfb");
  const badgeView = document.getElementById("dash-badge-view");

  [btnHigh, btnLow, btnHfb].forEach(b => { if(b) b.classList.remove("active"); });
  [viewHigh, viewLow, viewHfb].forEach(v => { if(v) v.style.display = "none"; });

  if (type === "high") {
    if(btnHigh) btnHigh.classList.add("active");
    if(viewHigh) viewHigh.style.display = "block";
    if(badgeView) badgeView.textContent = "TOP 10";
  } else if (type === "low") {
    if(btnLow) btnLow.classList.add("active");
    if(viewLow) viewLow.style.display = "block";
    if(badgeView) badgeView.textContent = "경고 TOP 10";
  } else if (type === "hfb") {
    if(btnHfb) btnHfb.classList.add("active");
    if(viewHfb) viewHfb.style.display = "block";
    if(badgeView) badgeView.textContent = "HFB 분포";
  }
}

function renderStockDashboard(stockList) {
  const containerHigh = document.getElementById("dash-list-high");
  const containerLow = document.getElementById("dash-list-low");
  const containerHfb = document.getElementById("dash-list-hfb");
  if (!containerHigh || !containerLow) return;

  if (stockList.length === 0) {
    containerHigh.innerHTML = '<p class="dash-empty">등록된 재고 데이터가 없습니다.</p>';
    containerLow.innerHTML = '<p class="dash-empty">등록된 재고 데이터가 없습니다.</p>';
    if (containerHfb) containerHfb.innerHTML = '<p class="dash-empty">등록된 재고 데이터가 없습니다.</p>';
    return;
  }

  // High Stock TOP 10
  const sortedHigh = [...stockList].sort((a, b) => b.currentStock - a.currentStock);
  const topHigh = sortedHigh.slice(0, 10);
  const maxHighVal = topHigh.length > 0 && topHigh[0].currentStock > 0 ? topHigh[0].currentStock : 1;

  containerHigh.innerHTML = topHigh.map((item, idx) => {
    const rank = idx + 1;
    const rankBadgeClass = rank === 1 ? "rank-gold" : rank === 2 ? "rank-silver" : rank === 3 ? "rank-bronze" : "rank-normal";
    const rankIcon = rank === 1 ? '👑 ' : rank === 2 ? '🥈 ' : rank === 3 ? '🥉 ' : '';
    const pct = Math.max(Math.min((item.currentStock / maxHighVal) * 100, 100), 5);

    return `
      <div class="dash-item" onclick="quickActionRegister('${item.artNo}', '출고')" title="클릭 시 출고 등록">
        <div class="dash-item-info">
          <div class="dash-item-left">
            <span class="rank-badge ${rankBadgeClass}">${rankIcon}${rank}위</span>
            <div class="dash-item-text">
              <span class="dash-artno">${item.artNo} · ${item.hfb || 'HFB'}</span>
              <span class="dash-artname">${item.artName}</span>
            </div>
          </div>
          <span class="dash-stock-num high">${item.currentStock}개</span>
        </div>
        <div class="dash-progress-track">
          <div class="dash-progress-bar high" style="width: ${pct}%;"></div>
        </div>
      </div>
    `;
  }).join("");

  // Low Stock / Out TOP 10
  const sortedLow = [...stockList].sort((a, b) => a.currentStock - b.currentStock);
  const topLow = sortedLow.slice(0, 10);
  const maxLowRef = Math.max(...topLow.map(item => Math.abs(item.currentStock)), 10);

  containerLow.innerHTML = topLow.map((item, idx) => {
    const rank = idx + 1;
    const isOut = item.currentStock <= 0;
    const pct = isOut ? 100 : Math.max(Math.min((item.currentStock / maxLowRef) * 100, 100), 8);

    return `
      <div class="dash-item" onclick="quickActionRegister('${item.artNo}', '입고')" title="클릭 시 입고 등록">
        <div class="dash-item-info">
          <div class="dash-item-left">
            <span class="rank-badge ${isOut ? 'rank-danger' : 'rank-warning'}">${rank}위</span>
            <div class="dash-item-text">
              <span class="dash-artno">${item.artNo} · ${item.hfb || 'HFB'}</span>
              <span class="dash-artname">${item.artName}</span>
            </div>
          </div>
          <span class="dash-stock-num ${isOut ? 'danger' : 'warning'}">
            ${isOut ? '⚠️ 품절 (0개)' : item.currentStock + '개'}
          </span>
        </div>
        <div class="dash-progress-track">
          <div class="dash-progress-bar ${isOut ? 'danger' : 'warning'}" style="width: ${pct}%;"></div>
        </div>
      </div>
    `;
  }).join("");

  // HFB Category Breakdown Dashboard View
  if (containerHfb) {
    const hfbMap = new Map();
    stockList.forEach(item => {
      const hfbName = item.hfb || "기타 HFB";
      let hEntry = hfbMap.get(hfbName);
      if (!hEntry) {
        hEntry = { hfb: hfbName, count: 0, totalStock: 0 };
        hfbMap.set(hfbName, hEntry);
      }
      hEntry.count++;
      hEntry.totalStock += Math.max(item.currentStock, 0);
    });

    const hfbList = Array.from(hfbMap.values()).sort((a, b) => b.totalStock - a.totalStock);
    const maxHfbStock = hfbList.length > 0 && hfbList[0].totalStock > 0 ? hfbList[0].totalStock : 1;

    containerHfb.innerHTML = hfbList.map(hItem => {
      const pct = Math.max(Math.min((hItem.totalStock / maxHfbStock) * 100, 100), 8);
      return `
        <div class="hfb-dash-card" onclick="filterByHFB('${hItem.hfb}')" style="cursor:pointer;" title="해당 HFB 품목 필터링">
          <div class="hfb-dash-header">
            <div class="hfb-dash-title">
              <span class="hfb-badge">${hItem.hfb}</span>
              <span>(${hItem.count}개 품목)</span>
            </div>
            <span class="hfb-dash-val">재고 ${hItem.totalStock}개</span>
          </div>
          <div class="dash-progress-track">
            <div class="dash-progress-bar high" style="width: ${pct}%;"></div>
          </div>
        </div>
      `;
    }).join("");
  }
}

function filterByHFB(hfbName) {
  const select = document.getElementById("stock-hfb-select");
  if (select) select.value = hfbName;
  currentStockHFBFilter = hfbName;
  stockDisplayLimit = RENDER_LIMIT;
  renderStockLookup();
}

function loadMoreStockItems() {
  stockDisplayLimit += RENDER_LIMIT;
  renderStockLookup();
}

function clearStockSearch() {
  document.getElementById("stock-search").value = "";
  stockDisplayLimit = RENDER_LIMIT;
  renderStockLookup();
}

function selectItemForRegister(artNo) {
  quickActionRegister(artNo, '입고');
}

function quickActionRegister(artNo, type) {
  const currentStock = (typeof window.getArtCurrentStock === 'function') 
    ? window.getArtCurrentStock(artNo) 
    : (typeof getItemStock === 'function' ? getItemStock(artNo) : 0);

  if (type === '출고' && currentStock <= 0) {
    if (typeof playWarningBeep === 'function') playWarningBeep();
    if (typeof playWarningHaptic === 'function') playWarningHaptic();
    showToast(`⚠️ [${artNo}] 입고가 안 잡힌 아티클(재고 0개)입니다. [입고]를 먼저 등록해 주세요!`, "warning", 4500);
    type = '입고';
  }

  const regArtNoElem = document.getElementById("reg-artno");
  if (regArtNoElem) regArtNoElem.value = artNo;
  
  const radio = document.querySelector(`input[name="reg-type"][value="${type}"]`);
  if (radio) {
    radio.checked = true;
    updateTypeToggle();
  }

  onArtNoInput(artNo);

  const regNavBtn = document.querySelector(".bottom-nav .nav-item[onclick*=\"'register'\"]");
  switchTab("register", regNavBtn);
  showToast(`'${artNo}' 품목 [${type}] 등록 화면으로 이동했습니다.`, "success");
}

function quickActionOrder(artNo) {
  const orderArtNoElem = document.getElementById("order-artno");
  if (orderArtNoElem) orderArtNoElem.value = artNo;
  
  onOrderArtNoInput(artNo);

  const orderNavBtn = document.querySelector(".bottom-nav .nav-item:first-child");
  switchTab("order", orderNavBtn);
  showToast(`'${artNo}' 품목 오더 요청 화면으로 이동했습니다.`, "success");
}

// --- History Logs Logic & Filters ---
function populateArticleFilterDropdown() {
  const select = document.getElementById("filter-article");
  if (!select) return;

  const currentSelection = select.value;
  const uniqueArticles = new Map();

  for (let i = 0; i < historyLogs.length; i++) {
    const log = historyLogs[i];
    if (!uniqueArticles.has(log.artNo)) {
      uniqueArticles.set(log.artNo, log.artName);
    }
  }

  let optionsHtml = '<option value="ALL">모든 품목</option>';
  uniqueArticles.forEach((artName, artNo) => {
    optionsHtml += `<option value="${artNo}">${artNo} - ${artName}</option>`;
  });

  select.innerHTML = optionsHtml;
  if (currentSelection && (currentSelection === "ALL" || uniqueArticles.has(currentSelection))) {
    select.value = currentSelection;
  }
}

function renderHistoryLogs() {
  const container = document.getElementById("history-logs-container");
  if (!container) return;

  const startDate = document.getElementById("filter-start-date").value;
  const endDate = document.getElementById("filter-end-date").value;
  const typeFilter = document.getElementById("filter-type").value;
  const articleFilter = document.getElementById("filter-article").value;

  let filteredLogs = historyLogs;

  const isDefaultFilter = !startDate && !endDate && typeFilter === "ALL" && articleFilter === "ALL";

  if (!isDefaultFilter) {
    filteredLogs = historyLogs.filter(log => {
      if (startDate && log.date < startDate) return false;
      if (endDate && log.date > endDate) return false;
      if (typeFilter !== "ALL" && log.type !== typeFilter) return false;
      if (articleFilter !== "ALL" && log.artNo !== articleFilter) return false;
      return true;
    });
  } else if (historyDisplayLimit === RENDER_LIMIT) {
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toISOString().split("T")[0];
    filteredLogs = historyLogs.filter(log => log.date >= yesterdayStr);
  }

  let totalIn = 0;
  let totalOut = 0;
  for (let i = 0; i < filteredLogs.length; i++) {
    const log = filteredLogs[i];
    const qty = Number(log.qty) || 0;
    if (log.type === "입고") totalIn += qty;
    if (log.type === "출고") totalOut += qty;
  }

  document.getElementById("hist-count").textContent = filteredLogs.length;
  document.getElementById("hist-total-in").textContent = totalIn;
  document.getElementById("hist-total-out").textContent = totalOut;

  if (filteredLogs.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 30px; color: #94a3b8;">
        <i class="fa-regular fa-folder-open" style="font-size: 32px; margin-bottom: 8px;"></i>
        <p>조건에 맞는 기록이 없습니다.</p>
      </div>
    `;
    return;
  }

  const visibleLogs = filteredLogs.slice(0, historyDisplayLimit);

  let html = visibleLogs.map(log => {
    let displayTime = log.date;
    if (log.created_at) {
      const d = new Date(log.created_at);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      displayTime = `${yyyy}-${mm}-${dd} ${hh}:${min}`;
    }
    return `
    <div class="history-item type-${log.type}">
      <div class="hist-left">
        <span class="hist-date"><i class="fa-regular fa-clock"></i> ${displayTime} ${log.user ? '· ' + log.user : ''}</span>
        <div class="hist-name">${log.artName}</div>
        <span class="hist-artno">번호: ${log.artNo}</span>
      </div>
      <div class="hist-right">
        <span class="hist-badge type-${log.type}">${log.type}</span>
        <div class="hist-qty ${log.type === '입고' ? 'text-in' : 'text-out'}">
          ${log.type === '입고' ? '+' : '-'}${log.qty}개
        </div>
      </div>
    </div>
    `;
  }).join("");

  const totalCount = isDefaultFilter && historyDisplayLimit === RENDER_LIMIT ? historyLogs.length : filteredLogs.length;
  if (totalCount > visibleLogs.length) {
    html += `
      <button type="button" class="btn-secondary" style="width:100%; margin-top:10px; padding:12px;" onclick="loadMoreHistoryLogs()">
        이전 기록 더보기 (${visibleLogs.length} / ${totalCount})
      </button>
    `;
  }

  container.innerHTML = html;
}

function loadMoreHistoryLogs() {
  historyDisplayLimit += RENDER_LIMIT;
  renderHistoryLogs();
}

function resetHistoryFilters() {
  document.getElementById("filter-start-date").value = "";
  document.getElementById("filter-end-date").value = "";
  document.getElementById("filter-type").value = "ALL";
  document.getElementById("filter-article").value = "ALL";
  historyDisplayLimit = RENDER_LIMIT;
  renderHistoryLogs();
}

// --- Excel Export Functionality ---
function exportHistoryToExcel() {
  if (!isAdminUser) {
    showToast("엑셀 추출 권한이 없습니다. (관리자 전용)", "danger");
    return;
  }

  if (historyLogs.length === 0) {
    showToast("추출할 입출고 기록이 없습니다.", "danger");
    return;
  }

  const exportData = historyLogs.map((log, index) => {
    const rawNo = String(log.artNo || "").trim();
    const digitsOnly = rawNo.replace(/\D/g, '');
    const numVal = digitsOnly ? parseInt(digitsOnly, 10) : rawNo;
    return {
      "연번": index + 1,
      "날짜": log.date,
      "구분": log.type,
      "아티클 이름": log.artName,
      "번호 (ARTNO)": numVal,
      "수량": Number(log.qty) || 1,
      "작성자": log.user || "-"
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(exportData);

  for (let r = 2; r <= exportData.length + 1; r++) {
    const artCell = worksheet['E' + r];
    if (artCell && typeof artCell.v === 'number') {
      artCell.t = 'n';
      artCell.z = '00000000';
    }
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "기록");

  const todayStr = (typeof window.getTodayDateString === "function") ? window.getTodayDateString() : getAppLocalDateString();
  XLSX.writeFile(workbook, `입출고_기록_${todayStr}.xlsx`);
  showToast("관리자 권한으로 엑셀 파일(.xlsx) 추출을 시작했습니다!", "success");
}

// --- Excel Import Functionality ---
function handleExcelImport(e) {
  if (!isAdminUser) {
    showToast("마스터 데이터 엑셀 업로드는 관리자 전용 기능입니다.", "danger");
    return;
  }

  const file = e.target.files[0];
  if (!file) return;

  const statusMsg = document.getElementById("import-status");
  statusMsg.style.display = "block";
  statusMsg.className = "import-status-msg";
  statusMsg.style.backgroundColor = "#e0f2fe";
  statusMsg.style.color = "#0369a1";
  statusMsg.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 엑셀 파일 분석 중...';

  setTimeout(() => {
    const reader = new FileReader();
    reader.onload = function(evt) {
      try {
        const data = new Uint8Array(evt.target.result);
        const workbook = XLSX.read(data, { type: "array" });

        const sheetName = workbook.SheetNames.find(s => s.trim().toUpperCase() === "SHEET1") || workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

        if (rows.length < 2) {
          throw new Error("엑셀 시트에 데이터가 부족합니다.");
        }

        let hfbIdx = -1;
        let artNoIdx = -1;
        let artNameIdx = -1;

        const header = rows[0] || [];
        for (let i = 0; i < header.length; i++) {
          const title = String(header[i] || "").toUpperCase();
          if (title.includes("HFB") || title.includes("BUSINESS") || title.includes("HOME FURNISHING")) hfbIdx = i;
          if (title.includes("ARTNO") || title.includes("번호") || title.includes("ARTICLE NUMBER")) artNoIdx = i;
          if (title.includes("ARTNAME") || title.includes("아티클") || title.includes("이름") || title.includes("ARTICLE NAME")) artNameIdx = i;
        }

        // Default Excel Master Specification: Sheet1 Columns:
        // F열 (Index 5): HFB (Home Furnishing Business)
        // H열 (Index 7): 번호 / Article Number
        // I열 (Index 8): 아티클 이름 / Article Name
        if (hfbIdx === -1) hfbIdx = 5;
        if (artNoIdx === -1) artNoIdx = 7;
        if (artNameIdx === -1) artNameIdx = 8;

        const newCatalog = [];
        const seenArtNo = new Set();

        for (let r = 1; r < rows.length; r++) {
          const row = rows[r];
          if (row && row[artNoIdx] !== undefined && row[artNoIdx] !== null) {
            let artNo = String(row[artNoIdx]).trim();
            const cleanDigits = artNo.replace(/\D/g, '');
            if (cleanDigits.length > 0 && cleanDigits.length <= 8) {
              artNo = cleanDigits.padStart(8, '0');
            }
            const artName = (row[artNameIdx] !== undefined && row[artNameIdx] !== null)
              ? String(row[artNameIdx]).trim() 
              : "품목명 없음";
            const hfb = (row[hfbIdx] !== undefined && row[hfbIdx] !== null)
              ? String(row[hfbIdx]).trim()
              : "";

            if (artNo && !seenArtNo.has(artNo)) {
              seenArtNo.add(artNo);
              newCatalog.push({ hfb, artNo, artName });
            }
          }
        }

        if (newCatalog.length > 0) {
          masterCatalog = newCatalog;
          saveMasterCatalog();
          renderMasterCatalog();
          populateArticleFilterDropdown();

          statusMsg.style.backgroundColor = "#ecfdf5";
          statusMsg.style.color = "#047857";
          statusMsg.innerHTML = `<i class="fa-solid fa-circle-check"></i> ${newCatalog.length}개 아티클 마스터 데이터로 새로고침 되었습니다!`;
          showToast(`엑셀에서 ${newCatalog.length}개 품목을 새로고침했습니다.`, "success");
        } else {
          throw new Error("유효한 아티클 번호를 찾을 수 없습니다.");
        }
      } catch (err) {
        statusMsg.style.backgroundColor = "#fef2f2";
        statusMsg.style.color = "#b91c1c";
        statusMsg.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> 오류: ${err.message}`;
        showToast(`엑셀 읽기 오류: ${err.message}`, "danger");
      } finally {
        e.target.value = "";
      }
    };

    reader.readAsArrayBuffer(file);
  }, 50);
}

// --- Master Catalog Render & Add ---
function renderMasterCatalog() {
  const container = document.getElementById("master-catalog-container");
  if (!container) return;

  const searchQuery = document.getElementById("master-search").value.trim().toLowerCase();

  const filtered = searchQuery 
    ? masterCatalog.filter(item => 
        (item.hfb && item.hfb.toLowerCase().includes(searchQuery)) ||
        item.artNo.toLowerCase().includes(searchQuery) || 
        item.artName.toLowerCase().includes(searchQuery)
      )
    : masterCatalog;

  if (filtered.length === 0) {
    container.innerHTML = '<p style="color: #94a3b8; text-align: center; padding: 15px;">등록된 품목이 없습니다.</p>';
    return;
  }

  const visibleList = filtered.slice(0, masterDisplayLimit);

  let html = visibleList.map(item => `
    <div class="master-item">
      <div>
        <div style="display:flex; align-items:center; gap:6px; margin-bottom: 2px;">
          ${item.hfb ? `<span class="badge" style="background:#e0f2fe; color:#0369a1; font-size:11px; font-weight:700; padding:2px 6px; border-radius:4px;">${item.hfb}</span>` : ''}
          <span class="master-artno">${item.artNo}</span>
        </div>
        <div class="master-artname">${item.artName}</div>
      </div>
      <button type="button" class="btn-secondary sm" onclick="selectItemForRegister('${item.artNo}')">
        <i class="fa-solid fa-plus"></i> 입력
      </button>
    </div>
  `).join("");

  if (filtered.length > masterDisplayLimit) {
    html += `
      <button type="button" class="btn-secondary" style="width:100%; margin-top:10px; padding:12px;" onclick="loadMoreMasterItems()">
        더보기 (${masterDisplayLimit} / ${filtered.length})
      </button>
    `;
  }

  container.innerHTML = html;
}

function loadMoreMasterItems() {
  masterDisplayLimit += RENDER_LIMIT;
  renderMasterCatalog();
}

// --- Modals Logic ---
function openMasterSelectModal(target = "register") {
  modalSelectTarget = target;
  document.getElementById("master-select-modal").classList.add("active");
  document.getElementById("modal-search").value = "";
  renderModalMasterList();
}

function closeMasterSelectModal() {
  document.getElementById("master-select-modal").classList.remove("active");
}

function renderModalMasterList() {
  const container = document.getElementById("modal-master-list");
  if (!container) return;

  const query = document.getElementById("modal-search").value.trim().toLowerCase();

  const filtered = query 
    ? masterCatalog.filter(item => 
        (item.hfb && item.hfb.toLowerCase().includes(query)) ||
        item.artNo.toLowerCase().includes(query) || 
        item.artName.toLowerCase().includes(query)
      )
    : masterCatalog;

  const maxModalItems = 100;
  const visibleList = filtered.slice(0, maxModalItems);

  let html = visibleList.map(item => `
    <div class="modal-list-item" onclick="chooseModalItem('${item.artNo}')">
      <div>
        <div style="display:flex; align-items:center; gap:6px;">
          ${item.hfb ? `<span style="background:#e0f2fe; color:#0369a1; font-size:10px; font-weight:700; padding:1px 5px; border-radius:3px;">${item.hfb}</span>` : ''}
          <strong style="color: #2563eb;">${item.artNo}</strong>
        </div>
        <div style="font-size: 13px; font-weight: 600; margin-top: 2px;">${item.artName}</div>
      </div>
      <i class="fa-solid fa-chevron-right" style="color: #cbd5e1;"></i>
    </div>
  `).join("");

  if (filtered.length > maxModalItems) {
    html += `
      <div style="text-align:center; padding:10px; font-size:12px; color:#64748b;">
        상위 ${maxModalItems}개만 표시됩니다. 상세 검색어를 입력해 주세요.
      </div>
    `;
  }

  container.innerHTML = html;
}

function chooseModalItem(artNo) {
  if (modalSelectTarget === "order") {
    document.getElementById("order-artno").value = artNo;
    onOrderArtNoInput(artNo);
  } else if (modalSelectTarget === "audit") {
    const input = document.getElementById("audit-artno");
    if (input) input.value = artNo;
    if (typeof onAuditArtNoInput === "function") {
      onAuditArtNoInput(artNo);
    }
  } else if (modalSelectTarget === "store_inbound") {
    const input = document.getElementById("store-barcode-input");
    if (input) input.value = artNo;
    if (typeof handleStoreBarcodeInput === "function") {
      handleStoreBarcodeInput(artNo);
    }
  } else {
    document.getElementById("reg-artno").value = artNo;
    onArtNoInput(artNo);
  }
  closeMasterSelectModal();
}

function onPtagArtNoInput(artNoValue) {
  const cleanNo = artNoValue.trim();
  const artNameInput = document.getElementById("ptag-artname");
  const icon = document.getElementById("ptag-artname-status-icon");

  if (!cleanNo) {
    if (artNameInput) artNameInput.value = "";
    if (icon) icon.innerHTML = '<i class="fa-solid fa-circle-info"></i>';
    return;
  }

  const artNameMatch = masterCatalogMap.get(cleanNo);

  if (artNameMatch) {
    if (artNameInput) artNameInput.value = artNameMatch;
    if (icon) icon.innerHTML = '<i class="fa-solid fa-circle-check" style="color: #059669;"></i>';
  } else {
    if (artNameInput) artNameInput.value = "품목명 자동 입력 불가 (마스터 데이터 없음)";
    if (icon) icon.innerHTML = '<i class="fa-solid fa-circle-exclamation" style="color: #d97706;"></i>';
  }
}

function openAddMasterModal() {
  if (!isAdminUser) {
    showToast("신규 아티클 개별 추가는 관리자 전용 기능입니다.", "danger");
    return;
  }
  document.getElementById("add-master-modal").classList.add("active");
}

function closeAddMasterModal() {
  document.getElementById("add-master-modal").classList.remove("active");
}

function handleAddMasterSubmit(e) {
  e.preventDefault();
  if (!isAdminUser) {
    showToast("관리자 권한이 필요합니다.", "danger");
    return;
  }

  const hfb = (document.getElementById("new-hfb") ? document.getElementById("new-hfb").value.trim() : "");
  const artNo = document.getElementById("new-artno").value.trim();
  const artName = document.getElementById("new-artname").value.trim();

  if (!artNo || !artName) return;

  if (masterCatalogMap.has(artNo)) {
    showToast(`이미 등록된 아티클 번호입니다: ${artNo}`, "danger");
    return;
  }

  masterCatalog.push({ hfb, artNo, artName });
  saveMasterCatalog();
  renderMasterCatalog();
  populateArticleFilterDropdown();
  closeAddMasterModal();

  showToast(`신규 품목 '${artName}'이(가) 추가되었습니다.`, "success");
  document.getElementById("add-master-form").reset();
}

// Toast Utility
function showToast(message, type = "success", undoId = null) {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast-msg ${type}`;
  
  if (undoId) {
    toast.classList.add("toast-long");
    toast.innerHTML = `
      <div style="flex:1; text-align:left;">${message}</div>
      <button type="button" class="toast-action-btn" onclick="undoLastAction(${undoId}, this.parentElement)">실행 취소</button>
    `;
  } else {
    toast.innerHTML = message;
  }

  container.appendChild(toast);

  setTimeout(() => {
    if (toast.parentNode) {
      toast.parentNode.removeChild(toast);
    }
  }, undoId ? 5000 : 1500);
}

// Undo Last Action (Inventory Logs)
window.undoLastAction = async function(id, toastElem) {
  if (toastElem) toastElem.remove();
  
  const tempToast = document.createElement("div");
  tempToast.className = "toast-msg success";
  tempToast.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 취소 처리 중...';
  const container = document.getElementById("toast-container");
  if (container) container.appendChild(tempToast);

  if (supabaseClient) {
    const { error } = await supabaseClient.from("inventory_logs").delete().eq("id", id);
    if (error) {
      if (tempToast.parentNode) tempToast.parentNode.removeChild(tempToast);
      showToast("취소 실패: " + error.message, "danger");
      return;
    }
  }

  historyLogs = historyLogs.filter(log => log.id !== id);
  try {
    localStorage.setItem("warehouse_history_logs", JSON.stringify(historyLogs));
  } catch (err) {}
  
  invalidateStockCache();
  renderStockLookup();
  
  if (currentTab === "history") {
    renderHistoryLogs();
  }

  if (tempToast.parentNode) tempToast.parentNode.removeChild(tempToast);
  showToast("해당 기록이 취소되었습니다.", "success");
}

// --- Supabase Realtime Subscriptions ---
function initRealtimeSubscriptions() {
  if (!supabaseClient) return;

  supabaseClient
    .channel('public:inventory_logs')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_logs' }, payload => {
      handleRealtimeInventory(payload);
    })
    .subscribe();

  supabaseClient
    .channel('public:order_requests')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'order_requests' }, payload => {
      handleRealtimeOrder(payload);
    })
    .subscribe();

  supabaseClient
    .channel('public:mfaq_logs')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mfaq_logs' }, payload => {
      handleRealtimeMfaq(payload);
    })
    .subscribe();

  supabaseClient
    .channel('public:store_inbound_logs')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'store_inbound_logs' }, payload => {
      handleRealtimeStoreInbound(payload);
    })
    .subscribe();

  supabaseClient
    .channel('public:master_catalog')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'master_catalog' }, payload => {
      handleRealtimeMasterCatalog(payload);
    })
    .subscribe();
}

function handleRealtimeMasterCatalog(payload) {
  const { eventType, new: newRow, old: oldRow } = payload;
  if (!newRow) return;
  if (eventType === 'UPDATE' || eventType === 'INSERT') {
    let cleanArtNo = String(newRow.artno || newRow.artNo || "").trim();
    const digitsOnly = cleanArtNo.replace(/\D/g, '');
    if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
      cleanArtNo = digitsOnly.padStart(8, '0');
    }
    const idx = masterCatalog.findIndex(m => m.artNo === cleanArtNo || (m.id && m.id === newRow.id));
    if (idx !== -1) {
      if (newRow.location) masterCatalog[idx].location = newRow.location;
      masterCatalog[idx].updatedAt = newRow.updated_at || new Date().toISOString();
      if (newRow.artname) masterCatalog[idx].artName = newRow.artname;
      if (newRow.hfb) masterCatalog[idx].hfb = newRow.hfb;
    } else {
      masterCatalog.push({
        id: newRow.id,
        artNo: cleanArtNo,
        artName: newRow.artname || "기타 품목",
        location: newRow.location || "미지정",
        hfb: newRow.hfb || "",
        updatedAt: newRow.updated_at || new Date().toISOString()
      });
    }
    saveMasterCatalog();
    rebuildMasterCatalogMap();
    invalidateStockCache();
    try {
      if (typeof currentTab !== 'undefined') {
        if (currentTab === 'picklist' && typeof renderSimplePicklist === 'function') renderSimplePicklist();
        if (currentTab === 'stock' && typeof renderStockLookup === 'function') renderStockLookup();
      }
    } catch (e) {}
  }
}

function handleRealtimeStoreInbound(payload) {
  const { eventType, new: newRecord, old: oldRecord } = payload;
  let changed = false;

  if (eventType === 'INSERT' && newRecord) {
    const exists = storeInboundLogs.some(log => String(log.id) === String(newRecord.id));
    if (!exists) {
      let mappedArtNo = String(newRecord.artno || newRecord.artNo || "").trim();
      const digitsOnly = mappedArtNo.replace(/\D/g, '');
      if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
        mappedArtNo = digitsOnly.padStart(8, '0');
      }
      storeInboundLogs.unshift({
        ...newRecord,
        id: newRecord.id,
        date: newRecord.date,
        type: newRecord.type || "매장입고",
        artNo: mappedArtNo,
        artName: newRecord.artname || newRecord.artName || (typeof masterCatalogMap !== 'undefined' ? masterCatalogMap.get(mappedArtNo) : "매장 입고 품목"),
        qty: Number(newRecord.qty) || 1,
        user: newRecord.user || "매장",
        time: newRecord.time || (newRecord.created_at ? new Date(newRecord.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "")
      });
      changed = true;
    }
  } else if (eventType === 'UPDATE' && newRecord) {
    const idx = storeInboundLogs.findIndex(log => String(log.id) === String(newRecord.id));
    let mappedArtNo = String(newRecord.artno || newRecord.artNo || "").trim();
    const digitsOnly = mappedArtNo.replace(/\D/g, '');
    if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
      mappedArtNo = digitsOnly.padStart(8, '0');
    }
    const updated = {
      ...newRecord,
      id: newRecord.id,
      date: newRecord.date,
      type: newRecord.type || "매장입고",
      artNo: mappedArtNo,
      artName: newRecord.artname || newRecord.artName || (typeof masterCatalogMap !== 'undefined' ? masterCatalogMap.get(mappedArtNo) : "매장 입고 품목"),
      qty: Number(newRecord.qty) || 1,
      user: newRecord.user || "매장",
      time: newRecord.time || (newRecord.created_at ? new Date(newRecord.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "")
    };
    if (idx !== -1) {
      storeInboundLogs[idx] = updated;
    } else {
      storeInboundLogs.unshift(updated);
    }
    changed = true;
  } else if (eventType === 'DELETE' && oldRecord) {
    const prevLen = storeInboundLogs.length;
    storeInboundLogs = storeInboundLogs.filter(log => String(log.id) !== String(oldRecord.id));
    if (storeInboundLogs.length !== prevLen) {
      changed = true;
    }
  }

  if (changed) {
    try {
      localStorage.setItem("warehouse_store_inbound_logs", JSON.stringify(storeInboundLogs));
    } catch (e) {}
    if (typeof invalidateStockCache === "function") invalidateStockCache();
    if (typeof renderStoreInboundSavedList === "function") renderStoreInboundSavedList();
    if (typeof renderStockLookup === "function") renderStockLookup();
    if (typeof renderHistoryLogs === "function") renderHistoryLogs();
    if (typeof updateDashboard === "function") updateDashboard();
  }
}

// MFAQ 표(mfaq_logs)에 함께 저장되는 시스템용 행(방문자 통계, 사이클카운팅 기록)은 MFAQ 목록에서 숨김
function isMfaqSystemRow(r) {
  if (!r) return false;
  const id = String(r.id || "");
  return id === "site_visitor_stats" || id === "cycle_counting_records" ||
         r.category === "방문자통계" || r.category === "cycle_counting_records";
}
window.isMfaqSystemRow = isMfaqSystemRow;

function handleRealtimeMfaq(payload) {
  const { eventType, new: newRow, old: oldRow } = payload;
  const row = newRow || oldRow;
  if (row && (row.category === "공지사항" || String(row.id || "").startsWith("notice_"))) {
    if (typeof window.handleRealtimeNotice === "function") {
      window.handleRealtimeNotice(payload);
    }
    return;
  }
  if (isMfaqSystemRow(row)) return;
  if (eventType === 'INSERT') {
    let metaUser = "";
    let metaTap = "";
    if (newRow.question) {
      const byMatch = String(newRow.question).match(/<!--by:([^>|]+)(?:\|tap:([^>]+))?-->/);
      if (byMatch) {
        metaUser = byMatch[1].trim();
        if (byMatch[2]) metaTap = byMatch[2].trim();
      }
    }
    const cleanQ = String(newRow.question || "").replace(/<!--by:.*?-->/g, '').trim();
    const authorUser = metaUser || ((newRow.user && newRow.user !== "system") ? String(newRow.user).trim() : "-");
    const history = [
      { user: authorUser, time: newRow.created_at || new Date().toISOString(), type: "create", label: "최초 등록" }
    ];
    if (metaTap) {
      history.push({ user: metaTap, time: newRow.last_updated || new Date().toISOString(), type: "tap", label: "+1 탭" });
    }
    const exists = mfaqLogs.find(l => l.id === newRow.id);
    if (!exists) {
      mfaqLogs.unshift({
        id: newRow.id,
        category: newRow.category,
        question: cleanQ,
        count: newRow.count,
        createdAt: newRow.created_at,
        lastUpdated: newRow.last_updated,
        createdBy: authorUser,
        history: history
      });
    }
  } else if (eventType === 'UPDATE') {
    const idx = mfaqLogs.findIndex(l => l.id === newRow.id);
    if (idx !== -1) {
      let metaTap = "";
      if (newRow.question) {
        const byMatch = String(newRow.question).match(/<!--by:([^>|]+)(?:\|tap:([^>]+))?-->/);
        if (byMatch && byMatch[2]) metaTap = byMatch[2].trim();
      }
      const existingHistory = mfaqLogs[idx].history || [];
      if (metaTap && !existingHistory.some(h => h.user === metaTap && Math.abs(new Date(h.time) - new Date(newRow.last_updated)) < 2000)) {
        existingHistory.push({ user: metaTap, time: newRow.last_updated || new Date().toISOString(), type: "tap", label: "+1 탭" });
      }
      mfaqLogs[idx] = {
        ...mfaqLogs[idx],
        question: String(newRow.question || mfaqLogs[idx].question).replace(/<!--by:.*?-->/g, '').trim(),
        count: newRow.count,
        lastUpdated: newRow.last_updated,
        history: existingHistory
      };
    }
  } else if (eventType === 'DELETE') {
    mfaqLogs = mfaqLogs.filter(l => l.id !== oldRow.id);
  }
  
  saveMfaqLogs();
  updateMfaqBadge();
  
  const mfaqTab = document.getElementById("tab-mfaq");
  if (mfaqTab && mfaqTab.classList.contains("active")) {
    renderMfaq();
  }
}

function handleRealtimeInventory(payload) {
  const { eventType, new: newRecord, old: oldRecord } = payload;
  let changed = false;

  if (eventType === 'INSERT' && newRecord) {
    const exists = historyLogs.some(log => String(log.id) === String(newRecord.id));
    if (!exists) {
      let mappedArtNo = String(newRecord.artno || newRecord.artNo || "").trim();
      const digitsOnly = mappedArtNo.replace(/\D/g, '');
      if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
        mappedArtNo = digitsOnly.padStart(8, '0');
      }
      historyLogs.unshift({
        ...newRecord,
        id: newRecord.id,
        artNo: mappedArtNo,
        artName: newRecord.artname || newRecord.artName || (typeof masterCatalogMap !== 'undefined' ? masterCatalogMap.get(mappedArtNo) : "알 수 없는 품목")
      });
      historyLogs.sort((a, b) => b.id - a.id);
      changed = true;
    }
  } else if (eventType === 'UPDATE' && newRecord) {
    const idx = historyLogs.findIndex(log => String(log.id) === String(newRecord.id));
    let mappedArtNo = String(newRecord.artno || newRecord.artNo || "").trim();
    const digitsOnly = mappedArtNo.replace(/\D/g, '');
    if (digitsOnly.length > 0 && digitsOnly.length <= 8) {
      mappedArtNo = digitsOnly.padStart(8, '0');
    }
    const updated = {
      ...newRecord,
      id: newRecord.id,
      artNo: mappedArtNo,
      artName: newRecord.artname || newRecord.artName || (typeof masterCatalogMap !== 'undefined' ? masterCatalogMap.get(mappedArtNo) : "알 수 없는 품목")
    };
    if (idx !== -1) {
      historyLogs[idx] = updated;
    } else {
      historyLogs.unshift(updated);
    }
    historyLogs.sort((a, b) => b.id - a.id);
    changed = true;
  } else if (eventType === 'DELETE' && oldRecord) {
    const prevLen = historyLogs.length;
    historyLogs = historyLogs.filter(log => String(log.id) !== String(oldRecord.id));
    if (historyLogs.length !== prevLen) {
      changed = true;
    }
  }
  
  if (changed) {
    // NOTE: saveHistoryLogs() inserts a row into the DB. Calling it here (with no argument)
    // re-sent an empty insert for every realtime event on every device. Only refresh the
    // local cache instead (debounced in perf.js).
    if (typeof window.scheduleHistoryCacheSave === 'function') {
      window.scheduleHistoryCacheSave();
    } else {
      try { localStorage.setItem("warehouse_history_logs", JSON.stringify(historyLogs)); } catch (e) {}
    }
    if (typeof invalidateStockCache === 'function') invalidateStockCache();
    try {
      if (typeof renderStockLookup === 'function') renderStockLookup();
      if (typeof renderHistoryLogs === 'function') renderHistoryLogs();
      if (typeof renderSimplePicklist === 'function') renderSimplePicklist();
      if (typeof updateDashboard === 'function') updateDashboard();
    } catch (e) {}
  }
}

function handleRealtimeOrder(payload) {
  const { eventType, new: newRecord, old: oldRecord } = payload;
  
  if (eventType === 'INSERT') {
    const exists = orderLogs.some(log => log.id === newRecord.id);
    if (!exists) {
      orderLogs.unshift({
        ...newRecord,
        artNo: newRecord.artno || newRecord.artNo || "",
        artName: newRecord.artname || newRecord.artName || ""
      });
      orderLogs.sort((a, b) => b.id - a.id);
      
      // === 🔔 관리자에게 새 오더 요청 알람 ===
      if (isAdminUser && newRecord.user !== currentUser) {
        const artName = newRecord.artname || newRecord.artName || "품목";
        const requester = newRecord.user || "동료";
        const qty = newRecord.qty || 1;

        if (typeof addUserNotification === 'function') {
          addUserNotification({
            id: `notif_order_${newRecord.id}`,
            type: "order_request",
            title: "새 오더 요청 도착",
            message: `${requester}님이 '${artName}' ${qty}개를 오더 요청했습니다.`,
            time: newRecord.created_at || new Date().toISOString(),
            orderId: String(newRecord.id)
          });
        }
        showAlarmNotification(`🔔 [새 오더 요청] ${requester}님이 '${artName}' ${qty}개를 요청했습니다.`, "success");
      }
    }
  } else if (eventType === 'UPDATE') {
    const idx = orderLogs.findIndex(log => log.id === newRecord.id);
    if (idx !== -1) {
      // 기존 상태 저장
      const oldStatus = orderLogs[idx].status || '요청됨';
      const newStatus = newRecord.status;

      // 데이터 업데이트
      orderLogs[idx] = {
        ...orderLogs[idx],
        ...newRecord,
        artNo: newRecord.artno || newRecord.artNo || "",
        artName: newRecord.artname || newRecord.artName || ""
      };

      // === 🔔 요청자에게 상태 변경 알람 로직 ===
      if (oldStatus !== newStatus && (orderLogs[idx].user === currentUser || newRecord.user === currentUser)) {
        let notifType = "order_accept";
        let notifTitle = "오더 승인 완료";
        let notifMsg = `요청하신 '${orderLogs[idx].artName}' ${orderLogs[idx].qty}개 오더가 수락되었습니다!`;

        if (newStatus === '보류') {
          notifType = "order_hold";
          notifTitle = "오더 보류 안내";
          notifMsg = `요청하신 '${orderLogs[idx].artName}' ${orderLogs[idx].qty}개 오더가 보류되었습니다.`;
        } else if (newStatus === '출고완료' || newStatus === '완료') {
          notifType = "order_complete";
          notifTitle = "출고 완료 안내";
          notifMsg = `요청하신 '${orderLogs[idx].artName}' ${orderLogs[idx].qty}개가 출고 완료되었습니다.`;
        }

        if (typeof addUserNotification === 'function') {
          addUserNotification({
            id: `notif_realtime_${newRecord.id}_${newStatus}`,
            type: notifType,
            title: notifTitle,
            message: notifMsg,
            time: new Date().toISOString(),
            orderId: String(newRecord.id)
          });
        }

        showAlarmNotification(`🔔 [${notifTitle}] ${notifMsg}`, newStatus === '보류' ? 'danger' : 'success');
      }
    }
  } else if (eventType === 'DELETE') {
    orderLogs = orderLogs.filter(log => log.id !== oldRecord.id);
  }

  try {
    // saveOrderLogs() with no argument sent an empty insert to the DB on every realtime event
    // (and showed a warning toast to viewer accounts). Only refresh the local cache.
    try { localStorage.setItem("warehouse_order_logs", JSON.stringify(orderLogs)); } catch (e2) {}
    if (typeof updateOrderBadge === 'function') updateOrderBadge();
    const activeTab = document.querySelector('.tab-page.active');
    if (activeTab && (activeTab.id === 'tab-order' || activeTab.id === 'tab-picklist')) {
      renderOrderLogs();
      if (typeof renderStandardPickList === 'function') renderStandardPickList();
      if (typeof renderStandardInventory === 'function') renderStandardInventory();
    }
    if (typeof updateDashboard === 'function') updateDashboard();
  } catch (e) {}
}

// 🔔 오더 처리 및 요청 전용 알람 함수
function showAlarmNotification(message, type) {
  // 모바일 푸시/진동 및 소리
  playSuccessFeedback();
  
  // 브라우저 네이티브 알림 (허용된 경우)
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("세일즈 창고 오더 알림", { body: message });
  }

  // 화면 토스트 팝업 띄우기
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast-msg ${type} toast-long`; // toast-long 클래스로 오래 표시
  toast.style.border = type === 'success' ? '2px solid #059669' : '2px solid #dc2626';
  toast.style.boxShadow = '0 10px 25px rgba(0,0,0,0.3)';
  toast.innerHTML = `<div style="flex:1; text-align:left; font-size: 14px; font-weight:800;">${message}</div>`;
  
  container.appendChild(toast);

  // 5초 후 사라짐
  setTimeout(() => {
    if (toast.parentNode) {
      toast.parentNode.removeChild(toast);
    }
  }, 5000);
}

// --- Haptic & Audio Feedback ---
function playSuccessFeedback() {
  if (navigator.vibrate) {
    navigator.vibrate(50); // 50ms 짧은 진동 (모바일용)
  }
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime); // A5 note (경쾌한 소리)
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.00001, ctx.currentTime + 0.1);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.1);
    }
  } catch (e) {
    console.warn("Audio playback failed:", e);
  }
}

// --- MFAQ Logic ---
function saveMfaqLogs() {
  localStorage.setItem("warehouse_mfaq_logs", JSON.stringify(mfaqLogs));
}

function renderMfaq() {
  if (typeof window.renderMfaq === 'function' && window.renderMfaq !== renderMfaq) {
    return window.renderMfaq();
  }
  const container = document.getElementById("mfaq-list-container");
  if (!container) return;

  const filterCategory = document.getElementById("mfaq-filter-category")?.value || "all";
  const searchQuery = (document.getElementById("mfaq-search")?.value || "").toLowerCase();

  let filtered = mfaqLogs.filter(log => {
    if (filterCategory !== "all") {
      if (filterCategory === "제품 질문/요청" && !(log.category === "제품 질문/요청" || log.category === "제품 요청" || log.category === "제품 질문")) return false;
      if (filterCategory === "매장 질문" && !(log.category === "매장 질문" || log.category === "일반 질문")) return false;
      if (filterCategory !== "제품 질문/요청" && filterCategory !== "매장 질문" && log.category !== filterCategory) return false;
    }
    if (searchQuery && !log.question.toLowerCase().includes(searchQuery)) return false;
    return true;
  });

  filtered.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return new Date(b.lastUpdated) - new Date(a.lastUpdated);
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div style="text-align:center; padding:20px; color:#94a3b8;">등록된 질문/요청이 없습니다.</div>';
    return;
  }

  container.innerHTML = `
    <div class="mfaq-cards-list" style="background:#ffffff; border-radius:12px; border:1px solid #e2e8f0; overflow:hidden;">
      ${filtered.map((log, index) => {
        const timeAgo = Math.floor((new Date() - new Date(log.lastUpdated || Date.now())) / 60000);
        const timeStr = timeAgo < 60 ? `${timeAgo}분 전` : timeAgo < 1440 ? `${Math.floor(timeAgo/60)}시간 전` : `${Math.floor(timeAgo/1440)}일 전`;
        const isLast = index === filtered.length - 1;
        const cleanNo = log.artNo ? String(log.artNo).replace(/\D/g, '') : '';
        const typeInfo = typeof window.extractMfaqTypeBadge === 'function' ? window.extractMfaqTypeBadge(log.question, log.question) : { badge: null, remainingNote: '' };
        return `
          <div class="mfaq-row-item" style="border-bottom:${isLast ? 'none' : '1px solid #f1f5f9'};">
            <div style="display:flex; align-items:flex-start; padding:9px 10px; gap:8px;">
              <div onclick="incrementMfaqCount('${log.id}')" style="display:flex; flex-direction:column; align-items:center; justify-content:flex-start; min-width:38px; cursor:pointer; flex-shrink:0; user-select:none; padding:2px 3px; border-radius:6px;" title="탭하여 건수 +1">
                <span style="font-size:14px; font-weight:700; color:#475569; line-height:1;">+</span>
                <span style="font-size:16px; font-weight:800; color:#0f172a; line-height:1.15; margin-top:1px;">${log.count || 1}</span>
                ${typeInfo.badge ? `
                  <span style="font-size:8.5px; font-weight:800; background:${typeInfo.badge.bg}; color:${typeInfo.badge.color}; border:1px solid ${typeInfo.badge.border}; border-radius:4px; padding:1.5px 3px; white-space:nowrap; margin-top:4px; line-height:1.1; text-align:center; display:inline-flex; align-items:center; gap:2px; letter-spacing:-0.4px;">
                    <i class="fa-solid ${typeInfo.badge.icon}" style="font-size:7.5px;"></i>${typeInfo.badge.label}
                  </span>
                ` : ''}
              </div>
              ${cleanNo && typeof getProductThumbHtml === 'function' ? `
                <div style="display:flex; align-items:center; justify-content:center; flex-shrink:0; margin-top:1px;">
                  ${getProductThumbHtml(cleanNo, log.artName || log.question, 40)}
                </div>
              ` : ''}
              <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:3px;">
                <div style="font-size:13.5px; font-weight:800; color:#0f172a; line-height:1.35; word-break:keep-all; overflow-wrap:break-word;">${log.question}</div>
                <div style="font-size:11px; color:#64748b; margin-top:1px; display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                  <span>Last: <strong style="color:#475569; font-weight:700;">${timeStr}</strong></span>
                  <span style="margin-left:2px; background:#f1f5f9; padding:1px 5px; border-radius:3px;">${log.category || '매장 질문'}</span>
                </div>
              </div>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
  if (typeof loadProductThumbnails === "function") loadProductThumbnails();
}

function openMfaqModal() {
  document.getElementById("mfaq-new-question").value = "";
  document.getElementById("mfaq-modal").classList.add("active");
}

function closeMfaqModal() {
  document.getElementById("mfaq-modal").classList.remove("active");
}

async function handleAddMfaqSubmit(event) {
  event.preventDefault();
  const category = document.getElementById("mfaq-new-category").value;
  const question = document.getElementById("mfaq-new-question").value.trim();
  if (!question) return;

  const existing = mfaqLogs.find(l => l.question === question && l.category === category);
  if (existing) {
    existing.count += 1;
    existing.lastUpdated = new Date().toISOString();
    showToast("이미 존재하는 항목입니다. 건수가 +1 증가했습니다.", "success");
    
    if (supabaseClient) {
      await supabaseClient
        .from("mfaq_logs")
        .update({ count: existing.count, last_updated: existing.lastUpdated })
        .eq("id", existing.id);
    }
  } else {
    const newLog = {
      id: "mfaq_" + Date.now() + "_" + Math.floor(Math.random()*1000),
      category: category,
      question: question,
      count: 1,
      createdAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString()
    };
    mfaqLogs.push(newLog);
    showToast("새 질문/요청이 등록되었습니다.", "success");
    
    if (supabaseClient) {
      await supabaseClient
        .from("mfaq_logs")
        .insert([{
          id: newLog.id,
          category: newLog.category,
          question: newLog.question,
          count: newLog.count,
          created_at: newLog.createdAt,
          last_updated: newLog.lastUpdated
        }]);
    }
  }
  saveMfaqLogs();
  updateMfaqBadge();
  closeMfaqModal();
  renderMfaq();
}

async function incrementMfaqCount(id) {
  const log = mfaqLogs.find(l => l.id === id);
  if (log) {
    log.count += 1;
    log.lastUpdated = new Date().toISOString();
    
    if (supabaseClient) {
      await supabaseClient
        .from("mfaq_logs")
        .update({ count: log.count, last_updated: log.lastUpdated })
        .eq("id", id);
    }
    
    saveMfaqLogs();
    renderMfaq();
    showToast("건수가 +1 증가했습니다.", "success");
  }
}

function exportMfaqToExcel() {
  if (typeof XLSX === "undefined") {
    showToast("엑셀 라이브러리를 불러오지 못했습니다.", "danger");
    return;
  }
  if (mfaqLogs.length === 0) {
    showToast("추출할 MFAQ 데이터가 없습니다.", "danger");
    return;
  }
  const exportData = mfaqLogs.map(log => ({
    "카테고리": log.category,
    "질문/요청 내용": log.question,
    "건수": log.count,
    "등록 일시": log.createdAt,
    "마지막 업데이트": log.lastUpdated
  }));
  const ws = XLSX.utils.json_to_sheet(exportData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "MFAQ Data");
  XLSX.writeFile(wb, `MFAQ_Export_${new Date().toISOString().split("T")[0]}.xlsx`);
  showToast("MFAQ 데이터 엑셀 추출이 완료되었습니다.", "success");
}

function updateMfaqBadge() {
  const badge = document.getElementById("badge-mfaq");
  if (!badge) return;
  const todayStr = new Date().toISOString().split("T")[0];
  const newCount = mfaqLogs.filter(log => {
    if (!log.createdAt) return false;
    return log.createdAt.startsWith(todayStr);
  }).length;

  if (newCount > 0) {
    badge.textContent = newCount;
    badge.style.display = "inline-flex";
  } else {
    badge.style.display = "none";
  }
}

async function refreshMfaqData() {
  if (supabaseClient) {
    const btn = document.querySelector("#tab-mfaq .fa-rotate-right");
    if (btn) btn.classList.add("fa-spin");
    
    try {
      const { data: mfaq, error: mfaqErr } = await fetchAllRows("mfaq_logs", "last_updated", false);

      if (!mfaqErr && mfaq) {
        const noticeRows = mfaq.filter(r => r.category === "공지사항" || String(r.id).startsWith("notice_"));
        if (typeof window.processLoadedNoticeLogs === "function") {
          window.processLoadedNoticeLogs(noticeRows);
        }
        const customerMfaqRows = mfaq.filter(r => r.category !== "공지사항" && !String(r.id).startsWith("notice_") && !isMfaqSystemRow(r));
        let localData = [];
        try {
          const savedMfaq = localStorage.getItem("warehouse_mfaq_logs");
          if (savedMfaq) localData = JSON.parse(savedMfaq);
        } catch(e) {}
        const localMap = new Map(localData.map(l => [l.id, l]));

        mfaqLogs = customerMfaqRows.map(row => {
          const local = localMap.get(row.id) || {};
          let metaUser = "";
          let metaTap = "";
          if (row.question) {
            const byMatch = String(row.question).match(/<!--by:([^>|]+)(?:\|tap:([^>]+))?-->/);
            if (byMatch) {
              metaUser = byMatch[1].trim();
              if (byMatch[2]) metaTap = byMatch[2].trim();
            }
          }
          // 등록자: 질문 속 <!--by:아이디--> → DB user 칸 → 이 기기에 남은 기록 순
          const okUser = v => (v && v !== 'system' && v !== true) ? String(v).trim() : "";
          const authorUser = okUser(row.created_by) || okUser(row.createdBy) || okUser(metaUser)
            || okUser(row.user) || okUser(local.createdBy) || "-";
          let history = row.history || local.history || local.tapHistory;
          if (!history || history.length === 0) {
            history = [
              { user: authorUser, time: row.created_at || row.createdAt || new Date().toISOString(), type: "create", label: "최초 등록" }
            ];
            if (metaTap) {
              history.push({ user: metaTap, time: row.last_updated || new Date().toISOString(), type: "tap", label: "+1 탭" });
            }
          }
          return {
            id: row.id,
            category: row.category,
            question: String(row.question || "").replace(/<!--by:.*?-->/g, '').trim(),
            count: row.count,
            createdAt: row.created_at || row.createdAt,
            lastUpdated: row.last_updated || row.lastUpdated,
            createdBy: authorUser,
            history: history
          };
        });
        saveMfaqLogs();
        updateMfaqBadge();
        renderMfaq();
        showToast("MFAQ 데이터가 최신 상태로 새로고침 되었습니다.", "success");
      } else if (mfaqErr) {
        throw mfaqErr;
      }
    } catch (err) {
      console.warn("Supabase MFAQ refresh error:", err);
      showToast("새로고침 중 오류가 발생했습니다.", "danger");
    } finally {
      if (btn) btn.classList.remove("fa-spin");
    }
  } else {
    showToast("데이터베이스에 연결되어 있지 않습니다.", "danger");
  }
}

window.toggleRegLocation = function(loc) {
  const input = document.getElementById("reg-location");
  if (input) {
    if (input.value === loc) {
      input.value = "";
    } else {
      input.value = loc;
    }
    saveActiveRegLocation();
    const artNoVal = document.getElementById("reg-artno") ? document.getElementById("reg-artno").value.trim() : "";
    if (typeof updateRegLocationGuideBanner === 'function') {
      updateRegLocationGuideBanner(artNoVal, input.value.trim());
    }
  }
};

function saveActiveRegLocation() {
  const input = document.getElementById("reg-location");
  if (input) {
    localStorage.setItem("active_reg_location", input.value.trim());
    updateRegLocationButtons();
  }
}

function initRegLocation() {
  const input = document.getElementById("reg-location");
  if (input) {
    const saved = localStorage.getItem("active_reg_location");
    if (saved) {
      input.value = saved;
    }
    input.addEventListener("input", () => {
      saveActiveRegLocation();
      const artNoVal = document.getElementById("reg-artno") ? document.getElementById("reg-artno").value.trim() : "";
      if (typeof updateRegLocationGuideBanner === 'function') {
        updateRegLocationGuideBanner(artNoVal, input.value.trim());
      }
    });
    updateRegLocationButtons();
  }
}

function updateRegLocationButtons() {
  const input = document.getElementById("reg-location");
  if (!input) return;
  const val = input.value.trim();
  
  const buttons = document.querySelectorAll(".btn-loc-choice");
  buttons.forEach(btn => {
    if (btn.innerText.trim() === val) {
      btn.style.background = "#0058a3";
      btn.style.color = "#ffffff";
      btn.style.borderColor = "#0058a3";
      btn.style.fontWeight = "900";
    } else {
      btn.style.background = "#f1f5f9";
      btn.style.color = "#334155";
      btn.style.borderColor = "#cbd5e1";
      btn.style.fontWeight = "700";
    }
  });
}


