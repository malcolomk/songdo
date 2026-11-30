// xmas.js — 크리스마스 시즌 (오늘 할 일 옆 D-day 배지)
// · 끄려면 index.html 에서 xmas.css / xmas.js 두 줄만 지우면 됨
(function () {
  "use strict";
  function render() {
    var anchor = document.querySelector("#tab-menu .menu-section-title span"); if (!anchor) return;
    var el = document.getElementById("xmas-dday");
    var now = new Date(), y = now.getFullYear();
    var today = new Date(y, now.getMonth(), now.getDate());
    var xmas = new Date(y, 11, 25);
    var d = Math.round((xmas - today) / 86400000);
    var text = d > 0 ? "🎄 크리스마스 D-" + d : d === 0 ? "🎅 Merry Christmas!" : "";
    if (!text || now.getMonth() < 10) { if (el) el.remove(); return; }   // 11월~12월 25일까지만
    if (!el) { el = document.createElement("span"); el.id = "xmas-dday"; anchor.appendChild(el); }
    el.className = "xmas-dday" + (d === 0 ? " today" : "");
    el.textContent = text;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render); else render();
  setInterval(render, 60 * 60 * 1000);
})();
