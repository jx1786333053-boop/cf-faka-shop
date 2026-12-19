/**
 * 主题前台运行时（/api/theme/runtime.js），由 {{ content_for_header }} 自动引入。
 * 纯原生 JS，通过 data 属性工作，主题无需编写脚本：
 *
 *   下单表单（{% form 'checkout', product %} 内）
 *     [data-faka-total]  [data-faka-unit]     实时显示总价 / 单价（规格、附加项、数量、批发价）
 *   订单页
 *     [data-faka-order-poll data-url data-status data-order data-token]   待支付 / 处理中时每 3 秒刷新状态，变化后重新载入
 *     [data-faka-countdown="<毫秒时间戳>"]                                 倒计时 mm:ss
 *     [data-faka-remember data-order data-token]                         记录到本机「我的订单」
 *   通用
 *     [data-faka-copy="文本"] 或 [data-faka-copy-target="#选择器"]        复制
 *     [data-faka-download="#选择器" data-filename="x.txt"]               下载文本
 *     [data-faka-recent-orders]                                          填充本机最近订单列表
 */
export const RUNTIME_VERSION = "1";

export const RUNTIME_JS = String.raw`(function () {
  "use strict";
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var money = function (c) { return "¥" + ((c || 0) / 100).toFixed(2); };
  var ORDERS_KEY = "faka_orders";

  function recent() { try { return JSON.parse(localStorage.getItem(ORDERS_KEY) || "[]"); } catch (e) { return []; } }
  function remember(no, token) {
    if (!no || !token) return;
    var list = recent().filter(function (o) { return o.order_no !== no; });
    list.unshift({ order_no: no, token: token, at: Date.now() });
    try { localStorage.setItem(ORDERS_KEY, JSON.stringify(list.slice(0, 30))); } catch (e) {}
  }

  function initCheckout(form) {
    var el = form.querySelector("script[data-faka-product]");
    if (!el) return;
    var p;
    try { p = JSON.parse(el.textContent); } catch (e) { return; }
    function calc() {
      var fd = new FormData(form);
      var qty = Math.max(1, parseInt(fd.get("quantity"), 10) || 1);
      var unit = p.price;
      var opt = p.options.filter(function (o) { return String(o.id) === String(fd.get("option_id")); })[0];
      if (opt) unit = opt.price;
      else (p.wholesale || []).forEach(function (w) { if (qty >= w.qty) unit = w.price; });
      var ids = fd.getAll("addon_ids").map(String);
      p.addons.forEach(function (a) { if (ids.indexOf(String(a.id)) >= 0) unit += a.price; });
      $$("[data-faka-unit]", form).forEach(function (n) { n.textContent = money(unit); });
      $$("[data-faka-total]", form).forEach(function (n) { n.textContent = money(unit * qty); });
    }
    form.addEventListener("input", calc);
    form.addEventListener("change", calc);
    form.addEventListener("submit", function () {
      $$("button[type=submit],button:not([type])", form).forEach(function (b) { b.disabled = true; b.setAttribute("aria-busy", "true"); });
    });
    // 浏览器回退到本页时恢复按钮
    window.addEventListener("pageshow", function () { $$("button[aria-busy]", form).forEach(function (b) { b.disabled = false; b.removeAttribute("aria-busy"); }); });
    calc();
  }

  function initPoll(el) {
    var no = el.getAttribute("data-order"), token = el.getAttribute("data-token") || "", status = el.getAttribute("data-status");
    if (!no || (status !== "pending" && status !== "paid")) return;
    var url = el.getAttribute("data-url") || location.pathname + "?token=" + encodeURIComponent(token);
    setInterval(function () {
      fetch("/api/orders/" + encodeURIComponent(no) + "?token=" + encodeURIComponent(token), { headers: { accept: "application/json" } })
        .then(function (r) { return r.json(); })
        .then(function (o) { if (o && o.status && o.status !== status) location.replace(url); })
        .catch(function () {});
    }, 3000);
  }

  function initCountdown(el) {
    var to = parseInt(el.getAttribute("data-faka-countdown"), 10);
    if (!to) return;
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    function tick() {
      var left = to - Date.now();
      if (left <= 0) { el.textContent = el.getAttribute("data-expired-text") || "已过期"; clearInterval(t); return; }
      el.textContent = pad(Math.floor(left / 60000)) + ":" + pad(Math.floor((left % 60000) / 1000));
    }
    var t = setInterval(tick, 1000);
    tick();
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    var ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } finally { document.body.removeChild(ta); }
    return Promise.resolve();
  }

  document.addEventListener("click", function (e) {
    var btn = e.target.closest && e.target.closest("[data-faka-copy],[data-faka-copy-target],[data-faka-download]");
    if (!btn) return;
    var targetSel = btn.getAttribute("data-faka-copy-target") || btn.getAttribute("data-faka-download");
    var target = targetSel ? document.querySelector(targetSel) : null;
    var text = btn.hasAttribute("data-faka-copy") ? btn.getAttribute("data-faka-copy") : target ? (target.value != null ? target.value : target.innerText) : "";
    e.preventDefault();
    if (btn.hasAttribute("data-faka-download")) {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
      a.download = btn.getAttribute("data-filename") || "delivery.txt";
      a.click();
      return;
    }
    copyText(text).then(function () {
      var old = btn.getAttribute("data-label") || btn.textContent;
      btn.setAttribute("data-label", old);
      btn.textContent = btn.getAttribute("data-copied-text") || "已复制";
      setTimeout(function () { btn.textContent = old; }, 1500);
    });
  });

  function initRecent(el) {
    var list = recent();
    if (!list.length) { if (el.hasAttribute("data-hide-empty")) el.style.display = "none"; return; }
    var html = list.map(function (o) {
      var d = new Date(o.at), p = function (n) { return (n < 10 ? "0" : "") + n; };
      var when = d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
      var no = String(o.order_no).replace(/[^\w-]/g, "");
      return '<li><a href="/order/' + no + "?token=" + encodeURIComponent(o.token) + '">' + no + "</a> <span>" + when + "</span></li>";
    }).join("");
    if (el.tagName === "UL" || el.tagName === "OL") el.innerHTML = html;
    else el.innerHTML = "<ul>" + html + "</ul>";
  }

  function init() {
    $$('form[data-faka-form="checkout"],form[data-faka-form="product"]').forEach(initCheckout);
    $$("[data-faka-order-poll]").forEach(initPoll);
    $$("[data-faka-countdown]").forEach(initCountdown);
    $$("[data-faka-remember]").forEach(function (el) { remember(el.getAttribute("data-order"), el.getAttribute("data-token")); });
    $$("[data-faka-recent-orders]").forEach(initRecent);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  window.Faka = { money: money, recentOrders: recent, rememberOrder: remember, copy: copyText };
})();
`;
