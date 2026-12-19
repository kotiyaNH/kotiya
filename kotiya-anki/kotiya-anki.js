// kotiya-anki 3.0 — Entry loader (compatible with main site #studyEntry & standalone index.html)
(function () {
  "use strict";

  if (window.__kotiyaAnkiLoaded) return;
  window.__kotiyaAnkiLoaded = true;

  var scriptEl = document.currentScript;
  var baseUrl = "./kotiya-anki/";
  if (scriptEl && scriptEl.src && !/^blob:/i.test(scriptEl.src)) {
    baseUrl = scriptEl.src.replace(/[^/]*$/, "");
  } else if (location.pathname.indexOf("/kotiya-anki") >= 0) {
    baseUrl = "./";
  }

  window.KotiyaAnkiPlugins = window.KotiyaAnkiPlugins || [];
  window.registerAnkiPlugin = window.registerAnkiPlugin || function (fn) {
    window.KotiyaAnkiPlugins.push(fn);
  };

  function loadCss(href) {
    if (document.querySelector('link[href="' + href + '"]')) return;
    if (document.querySelector('link[data-study-module-css="1"]')) return;
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    document.head.appendChild(l);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("加载失败: " + src)); };
      document.head.appendChild(s);
    });
  }

  function initPatternLockIfNeeded() {
    var box = document.getElementById("patternLock");
    if (!box || box.children.length > 0) return;
    var seq = [], down = false;
    for (var i = 0; i < 25; i++) {
      var d = document.createElement("div");
      d.dataset.i = i;
      d.style.cssText = "width:48px;height:48px;border-radius:50%;background:rgba(120,140,180,.18);display:grid;place-items:center;font-size:22px";
      d.textContent = "●";
      box.appendChild(d);
    }
    function hit(e) {
      var best = -1, bd = 1e9;
      Array.prototype.forEach.call(box.children, function (c, i) {
        var r = c.getBoundingClientRect();
        var dx = e.clientX - (r.left + r.width / 2);
        var dy = e.clientY - (r.top + r.height / 2);
        var d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = i; }
      });
      if (bd > 24 * 24) return;
      if (seq[seq.length - 1] !== best) {
        seq.push(best);
        var t = box.children[best];
        t.style.background = "#2997ff";
        t.style.color = "#fff";
      }
    }
    box.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { box.setPointerCapture(e.pointerId); } catch (_) {}
      document.body.style.overflow = "hidden";
      down = true;
      seq = [];
      Array.prototype.forEach.call(box.children, function (c) {
        c.style.background = "rgba(120,140,180,.18)";
        c.style.color = "";
      });
      hit(e);
    });
    box.addEventListener("pointermove", function (e) { if (down) { e.preventDefault(); hit(e); } });
    window.addEventListener("pointerup", function () {
      if (!down) return;
      down = false;
      document.body.style.overflow = "";
      window.__stroke = (window.__stroke || []).concat(seq);
      var need = [0, 24, 4, 20], k = 0;
      window.__stroke.forEach(function (i) { if (i === need[k]) k++; });
      var ok = k === 4;
      var hint = document.getElementById("studyHint");
      if (!ok && k >= 2) {
        if (hint) hint.textContent = "第一笔对了，再画第二笔";
        return;
      }
      window.__stroke = [];
      if (hint) hint.textContent = ok ? "解锁成功" : "图案不对，再试一次";
      if (ok) {
        var entry = document.getElementById("studyEntry");
        if (entry) entry.hidden = false;
        box.style.display = "none";
        bootApp();
      }
    });
  }

  var appStarted = false;
  function bootApp() {
    if (appStarted) return;
    var host = document.getElementById("studyEntry") || document.getElementById("kotiyaAnkiStandalone");
    if (!host) return;
    appStarted = true;
    loadCss(baseUrl + "styles.css");

    Promise.resolve()
      .then(function () { return window.KotiyaWasiVfs ? null : loadScript(baseUrl + "wasi-vfs.js"); })
      .then(function () { return window.KotiyaAnkiBackend ? null : loadScript(baseUrl + "anki-backend.js"); })
      .then(function () { return window.KotiyaPyodideHost ? null : loadScript(baseUrl + "pyodide-host.js"); })
      .then(function () { return window.KotiyaAnkiApp ? null : loadScript(baseUrl + "anki-ui.js"); })
      .then(function () {
        var app = new window.KotiyaAnkiApp({ mount: host, baseUrl: baseUrl });
        window.__kotiyaAnkiApp = app;
        return app.start();
      })
      .catch(function (err) {
        host.innerHTML = '<div style="padding:20px;color:#ef4444">kotiya-anki 加载出错：' + String(err && err.message || err) + "</div>";
      });
  }

  function ready() {
    initPatternLockIfNeeded();
    var entry = document.getElementById("studyEntry");
    if (entry && !entry.hidden) {
      bootApp();
    } else if (document.getElementById("kotiyaAnkiStandalone")) {
      bootApp();
    } else if (entry) {
      // Wait for unlock (either via our lock or main site's inline patternLock)
      var obs = new MutationObserver(function () {
        if (!entry.hidden) {
          obs.disconnect();
          bootApp();
        }
      });
      obs.observe(entry, { attributes: true, attributeFilter: ["hidden"] });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ready);
  } else {
    ready();
  }
})();