// kotiya-anki 3.0 — Full AnkiDroid + Anki Rust WASM + Python Add-on Web App UI
(function (root) {
  "use strict";

  var FLAGS = [
    { id: 0, name: "无旗标", color: "transparent" },
    { id: 1, name: "红旗", color: "#ef4444" },
    { id: 2, name: "橙旗", color: "#f97316" },
    { id: 3, name: "绿旗", color: "#22c55e" },
    { id: 4, name: "蓝旗", color: "#3b82f6" },
    { id: 5, name: "粉旗", color: "#ec4899" },
    { id: 6, name: "青旗", color: "#14b8a6" },
    { id: 7, name: "紫旗", color: "#a855f7" }
  ];

  // SECURITY NOTE: Publishable key is paired with the signed-in user's JWT for private `drive` bucket RLS.
  // NEVER put service_role or any secret key here.
  // All cloud sync objects are isolated under `<uid>/anki/` using the JWT `sub` claim.
  var SUPABASE_URL = "https://zfiadjblxybzfgqmdsby.supabase.co";
  var SUPABASE_DRIVE_OBJ = SUPABASE_URL + "/storage/v1/object/drive/";
  var SUPABASE_DRIVE_LIST = SUPABASE_URL + "/storage/v1/object/list/drive";
  var SUPABASE_KEY = "sb_publishable_N9uKbceVZGmv79sWJAgISA_mEmyIrzm";

  // Study module version. Bump together with kotiya-anki/version.json on
  // every study-area release; the running module compares itself against
  // the published version.json and prompts when a newer build exists.
  var STUDY_VERSION = "2026-12-28.5";

  var STARTER_CARDS = [
    ["あ", "a"], ["い", "i"], ["う", "u"], ["え", "e"], ["お", "o"],
    ["か", "ka"], ["き", "ki"], ["く", "ku"], ["け", "ke"], ["こ", "ko"],
    ["さ", "sa"], ["し", "shi"], ["す", "su"], ["せ", "se"], ["そ", "so"],
    ["学生", "がくせい · 学生"], ["先生", "せんせい · 老师"],
    ["学校", "がっこう · 学校"], ["友達", "ともだち · 朋友"], ["ありがとう", "谢谢"]
  ];

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // Unified fetch with timeout + optional external abort signal (cancel).
  // Every network call goes through here so a dead connection can never
  // hang the UI forever; timeout and user-cancel are told apart.
  function fetchWithTimeout(url, options, timeoutMs) {
    options = options || {};
    var ms = timeoutMs || 15000;
    if (typeof AbortController === "undefined") return fetch(url, options);
    var ctrl = new AbortController();
    var ext = options.signal || null;
    var opts = Object.assign({}, options, { signal: ctrl.signal });
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      try { ctrl.abort(); } catch (_) {}
    }, ms);
    var onExtAbort = function () { try { ctrl.abort(); } catch (_) {} };
    if (ext) {
      if (ext.aborted) onExtAbort();
      else if (ext.addEventListener) ext.addEventListener("abort", onExtAbort);
    }
    function done() {
      clearTimeout(timer);
      if (ext && ext.removeEventListener) ext.removeEventListener("abort", onExtAbort);
    }
    return fetch(url, opts).then(function (resp) { done(); return resp; }, function (err) {
      done();
      if (err && err.name === "AbortError") {
        if (ext && ext.aborted) { var ce = new Error("已取消"); ce._kaCancelled = true; throw ce; }
        if (timedOut) throw new Error("请求超时（超过 " + Math.round(ms / 1000) + " 秒），请检查网络后重试");
      }
      throw err;
    });
  }

  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem("kotiya-ankidroid-prefs") || "{}"); }
    catch (_) { return {}; }
  }
  function savePrefs(p) {
    try { localStorage.setItem("kotiya-ankidroid-prefs", JSON.stringify(p)); } catch (_) {}
  }

  function isEmbeddedInMainSite() {
    return !!document.getElementById("view-study");
  }

  function applyTheme(theme) {
    var r = document.documentElement;
    if (isEmbeddedInMainSite()) {
      // Main site controls html[data-theme] and html[data-style]; never override it.
      r.removeAttribute("data-ka-theme");
      return;
    }
    if (theme === "dark" || theme === "light") r.setAttribute("data-ka-theme", theme);
    else r.removeAttribute("data-ka-theme");
  }

  function isDarkTheme(theme) {
    if (isEmbeddedInMainSite()) {
      var dt = document.documentElement.getAttribute("data-theme");
      if (dt === "dark") return true;
      if (dt === "light") return false;
      return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    }
    if (theme === "dark") return true;
    if (theme === "light") return false;
    if (document.documentElement.getAttribute("data-theme") === "dark") return true;
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }

  function stripCssComments(css) {
    var out = "";
    var i = 0, n = css.length, quote = "";
    while (i < n) {
      var ch = css[i];
      if (quote) {
        out += ch;
        if (ch === "\\" && i + 1 < n) { out += css[++i]; }
        else if (ch === quote) { quote = ""; }
        i++;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        out += ch;
        i++;
      } else if (ch === "/" && css[i + 1] === "*") {
        i += 2;
        while (i < n && !(css[i] === "*" && css[i + 1] === "/")) i++;
        i += 2;
      } else {
        out += ch;
        i++;
      }
    }
    return out;
  }

  function splitCssSelectors(selList) {
    var res = [], cur = "", depth = 0, quote = "";
    for (var i = 0; i < selList.length; i++) {
      var ch = selList[i];
      if (quote) {
        cur += ch;
        if (ch === "\\" && i + 1 < selList.length) cur += selList[++i];
        else if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        cur += ch;
      } else if (ch === "(" || ch === "[") {
        depth++;
        cur += ch;
      } else if (ch === ")" || ch === "]") {
        if (depth > 0) depth--;
        cur += ch;
      } else if (ch === "," && depth === 0) {
        res.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) res.push(cur.trim());
    return res;
  }

  function scopeCardCss(cssText, scope) {
    var css = stripCssComments(String(cssText || ""));
    var out = "";
    var i = 0, n = css.length;

    function skipQuoted(start) {
      var q = css[start], j = start + 1;
      while (j < n) {
        if (css[j] === "\\") j += 2;
        else if (css[j] === q) return j + 1;
        else j++;
      }
      return n;
    }

    function findBlockEnd(openIdx) {
      var depth = 1, j = openIdx + 1;
      while (j < n && depth > 0) {
        var c = css[j];
        if (c === '"' || c === "'") { j = skipQuoted(j); continue; }
        if (c === "{") depth++;
        else if (c === "}") depth--;
        j++;
      }
      return j - 1;
    }

    while (i < n) {
      while (i < n && /\s/.test(css[i])) i++;
      if (i >= n) break;

      var start = i;
      while (i < n && css[i] !== "{" && css[i] !== ";") {
        if (css[i] === '"' || css[i] === "'") i = skipQuoted(i);
        else i++;
      }
      var header = css.slice(start, i).trim();

      if (i >= n) break;

      if (css[i] === ";") {
        i++;
        // Drop @import/@charset/@namespace etc: imported deck templates must
        // not pull external CSS into the host page.
        continue;
      }

      var closeIdx = findBlockEnd(i);
      var body = css.slice(i + 1, closeIdx);
      i = closeIdx + 1;

      if (!header) continue;

      if (header[0] === "@") {
        if (/^@(?:media|supports|container|layer)\b/i.test(header)) {
          out += header + " {\n" + scopeCardCss(body, scope) + "}\n";
        }
        // @font-face/@keyframes/@page etc are dropped: external fonts and
        // unscoped keyframes from imported templates are not trusted.
      } else {
        var sels = splitCssSelectors(header);
        var scoped = [];
        for (var s = 0; s < sels.length; s++) {
          var sel = sels[s];
          if (!sel) continue;
          if (/^(?:html|body|:root)(?=$|[\s.:#\[>+~])/i.test(sel)) {
            var replaced = sel.replace(/^(?:html|body|:root)(?=$|[\s.:#\[>+~])/i, scope);
            replaced = replaced.replace(new RegExp("^" + scope.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s+body(?=$|[\\s.:#\\[>+~])", "i"), scope);
            scoped.push(replaced);
          } else if (/^\.(?:nightMode|night_mode)(?=$|[\s.:#\[>+~])/.test(sel)) {
            scoped.push(scope + sel);
            scoped.push(scope + " " + sel);
          } else {
            scoped.push(scope + " " + sel);
          }
        }
        if (scoped.length) {
          var safeBody = body
            .replace(/position\s*:\s*(?:fixed|sticky)\s*;?/gi, "")
            .replace(/url\s*\(\s*['"]?\s*(?:https?:)?\/\/[^)]*\)/gi, "none");
          out += scoped.join(", ") + " {" + safeBody + "}\n";
        }
      }
    }
    return out;
  }

  var CARD_SAFE_TAGS = new Set([
    "div", "span", "p", "br", "hr", "b", "i", "u", "s", "del", "ins", "em", "strong",
    "sub", "sup", "small", "big", "font", "center", "ruby", "rt", "rp", "wbr", "bdi", "bdo",
    "a", "button", "img", "audio", "video", "source", "track", "picture", "figure", "figcaption",
    "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col",
    "ul", "ol", "li", "dl", "dt", "dd", "h1", "h2", "h3", "h4", "h5", "h6",
    "blockquote", "pre", "code", "kbd", "samp", "var", "mark", "abbr", "cite", "q",
    "details", "summary", "section", "article", "header", "footer", "main", "aside", "nav",
    "svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "text", "tspan"
  ]);

  var CARD_DROP_TAGS = new Set([
    "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet",
    "form", "link", "meta", "base", "template", "noscript", "textarea", "select", "option"
  ]);

  var CARD_URL_ATTRS = new Set(["href", "src", "xlink:href", "poster", "action", "formaction"]);

  function isSafeCardUrl(val, tag, attrName) {
    var s = String(val || "").trim();
    if (!s) return true;
    // Strip control chars and whitespace before checking scheme (prevents "java\tscript:")
    var norm = s.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
    if (norm.indexOf("javascript:") === 0 || norm.indexOf("vbscript:") === 0) return false;
    if (tag === "a" && attrName === "href") {
      if (norm.indexOf("data:") === 0) return false;
      // Allow explicit safe schemes, #anchors, or relative paths (reject unknown schemes like file:, intent:, etc.)
      if (/^[a-z][a-z0-9+.\-]*:/.test(norm)) {
        return /^(https?:|mailto:)/.test(norm);
      }
      return true;
    }
    if (norm.indexOf("data:") === 0) {
      // Allow common raster images and audio/video only (explicitly excludes image/svg+xml)
      return /^data:(?:image\/(?:png|jpe?g|gif|webp|avif)|(?:audio|video)\/[a-z0-9.+-]+)(?:;|,)/i.test(norm);
    }
    return true;
  }

  function sanitizeCardStyle(cssText) {
    var s = String(cssText || "");
    if (!s) return "";
    // Remove dangerous legacy CSS functions, @import, and javascript:/vbscript: url()
    return s
      .replace(/expression\s*\([^)]*\)/gi, "")
      .replace(/-moz-binding\s*:[^;]+;?/gi, "")
      .replace(/@import[^;]+;?/gi, "")
      .replace(/position\s*:\s*(?:fixed|sticky)\s*;?/gi, "")
      .replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript):[^)]*\)/gi, "")
      .replace(/url\s*\(\s*['"]?\s*(?:https?:)?\/\/[^)]*\)/gi, "none");
  }

  function sanitizeCardHtml(rawHtml) {
    var html = String(rawHtml || "");
    if (!html) return "";
    if (typeof DOMParser !== "function") {
      return escHtml(html);
    }
    var doc = new DOMParser().parseFromString("<div>" + html + "</div>", "text/html");
    var rootEl = doc.body && doc.body.firstChild;
    if (!rootEl) return "";

    function cleanNode(node) {
      var children = Array.prototype.slice.call(node.childNodes || []);
      for (var i = 0; i < children.length; i++) {
        var child = children[i];
        if (child.nodeType === 8) {
          // Drop HTML comments
          node.removeChild(child);
          continue;
        }
        if (child.nodeType !== 1) continue;
        var tag = child.tagName.toLowerCase();

        // Allow our own type-in-the-answer input generated by _renderNodesToHtml
        var isTypeBox = tag === "input" && child.classList && child.classList.contains("ka-type-box");

        if (CARD_DROP_TAGS.has(tag)) {
          node.removeChild(child);
          continue;
        }
        if (!isTypeBox && !CARD_SAFE_TAGS.has(tag)) {
          // Unwrap unknown/unsafe tags while preserving safe text/children
          cleanNode(child);
          while (child.firstChild) node.insertBefore(child.firstChild, child);
          node.removeChild(child);
          continue;
        }

        var attrs = Array.prototype.slice.call(child.attributes || []);
        for (var a = 0; a < attrs.length; a++) {
          var name = attrs[a].name.toLowerCase();
          var val = attrs[a].value;
          // Strip ALL inline event handlers (onclick, onerror, onload, etc.)
          if (name.indexOf("on") === 0 || name === "srcdoc" || name === "formaction") {
            child.removeAttribute(attrs[a].name);
            continue;
          }
          if (CARD_URL_ATTRS.has(name) && !isSafeCardUrl(val, tag, name)) {
            child.removeAttribute(attrs[a].name);
            continue;
          }
          if (name === "style") {
            var cleanCss = sanitizeCardStyle(val);
            if (cleanCss) child.setAttribute("style", cleanCss);
            else child.removeAttribute("style");
          }
        }
        // Harden external links opening in new tabs
        if (tag === "a" && child.getAttribute("target") === "_blank") {
          child.setAttribute("rel", "noopener noreferrer");
        }
        cleanNode(child);
      }
    }

    cleanNode(rootEl);
    return rootEl.innerHTML;
  }

  // SECURITY: Card <script> execution in same-origin DOM is intentionally disabled
  // to prevent stored XSS from imported .apkg/.colpkg decks (which could reach KotiyaShell JS bridge).
  function activateCardScripts(container) {
    if (!container) return;
    var scripts = Array.prototype.slice.call(container.querySelectorAll("script"));
    for (var i = 0; i < scripts.length; i++) {
      if (scripts[i].parentNode) scripts[i].parentNode.removeChild(scripts[i]);
    }
  }

  function KotiyaAnkiApp(options) {
    this.mount = options.mount;
    this.baseUrl = options.baseUrl || "./";
    this.backend = null;
    this.vfs = null;
    this.pyHost = null;
    this.prefs = Object.assign({
      theme: "auto",
      twoButtons: true,
      autoTts: true,
      showWhiteboard: false,
      swipeScore: true,
      timeboxMins: 30,
      showIntervalHints: true
    }, loadPrefs());

    this.tab = "decks";
    this.currentDeckId = 1;
    this.currentDeckName = "默认";
    this.queue = [];
    this.cur = null;
    this._navHistory = [];
    this._navFuture = [];
    this._answeredCardIds = {};
    this._skippedCardIds = {};
    this.flipped = false;
    this.cardStartAt = Date.now();
    this.sessionStartAt = Date.now();
    this.timeboxNotified = false;
    this.nextLabels = ["重来", "困难", "良好", "简单"];
    this.typedAnswer = "";
    this.mediaBlobCache = new Map();

    // Browser state
    this.browserQuery = "";
    this.browserIds = [];
    this.browserRows = new Map();
    this.browserSelected = new Set();

    // Add note state
    this.addDeckId = 1;
    this.addNotetypeId = 0;
    this.addFields = ["", ""];
    this.addTags = "";
    this.ioBoxes = [];

    // Stats cache
    this.statsRangeDays = 30;
    this.addonReports = [];
    this.addonsInstalled = [];
    this.toolsMenuActions = [];

    applyTheme(this.prefs.theme);
  }

  KotiyaAnkiApp.prototype.toast = function (msg, ms) {
    var old = document.querySelector(".ka-toast");
    if (old) old.remove();
    var el = document.createElement("div");
    el.className = "ka-toast";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.remove(); }, ms || 2600);
  };

  KotiyaAnkiApp.prototype._compareStudyVersion = function (a, b) {
    var pa = String(a || "").split(/[^0-9]+/).filter(Boolean).map(Number);
    var pb = String(b || "").split(/[^0-9]+/).filter(Boolean).map(Number);
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d;
    }
    return 0;
  };

  // Auto update check: on start and every 30 minutes while the study area
  // stays open. version.json is fetched fresh (never from the module cache);
  // offline or bundled copies simply report the same version and stay quiet.
  KotiyaAnkiApp.prototype._checkStudyUpdate = function () {
    var self = this;
    var url = this.baseUrl + "version.json?t=" + Date.now();
    return fetchWithTimeout(url, { cache: "no-store" }, 8000).then(function (r) {
      if (!r.ok) return null;
      return r.json();
    }).then(function (info) {
      if (!info || !info.version) return;
      if (self._compareStudyVersion(info.version, STUDY_VERSION) <= 0) return;
      // Already shown this session (however it was closed: button, X,
      // backdrop or Escape) — do not nag again on the 30-minute tick.
      if (self._studyUpdatePromptedVersion === info.version) return;
      try {
        if (sessionStorage.getItem("kotiya-study-update-dismissed") === info.version) return;
      } catch (_) {}
      // Never stack on top of another dialog (sync, delete, editor...);
      // the next tick will offer it again. Minimized progress backdrops
      // (display:none) do not count as occupying.
      var visibleModal = Array.prototype.some.call(
        document.querySelectorAll(".ka-modal-backdrop"),
        function (el) { return el.style.display !== "none"; });
      if (visibleModal) return;
      if (self._syncBusy) return;
      self._studyUpdatePromptedVersion = info.version;
      try { sessionStorage.setItem("kotiya-study-update-dismissed", info.version); } catch (_) {}
      self._openModal("学习区发现新版本", function (body, close) {
        var html = '<div style="font-size:14px;line-height:1.7">' +
          '当前版本 <b>' + escHtml(STUDY_VERSION) + '</b> → 新版本 <b>' + escHtml(info.version) + '</b>';
        if (info.changelog) {
          html += '<div style="margin-top:8px;color:var(--ka-muted)">' + escHtml(info.changelog) + '</div>';
        }
        html += '<div style="margin-top:8px;color:var(--ka-muted)">更新只重新下载学习模块，本地卡片与复习数据不受影响。</div></div>' +
          '<div class="ka-row" style="margin-top:14px">' +
          '<button class="ka-btn primary" id="kaStudyUpdateNow">立即更新</button>' +
          '<button class="ka-btn" id="kaStudyUpdateLater">稍后再说</button></div>';
        body.innerHTML = html;
        body.querySelector("#kaStudyUpdateNow").onclick = function () {
          // A plain reload would boot the old module again from the main
          // site's Cache Storage copy and loop this prompt. Drop the study
          // module caches first (never the gate-video cache, never
          // IndexedDB study data), then reload into the download card.
          var btn = body.querySelector("#kaStudyUpdateNow");
          btn.disabled = true;
          btn.textContent = "更新中…";
          var done = function () { close(); location.reload(); };
          try { localStorage.removeItem("kotiya-study-module"); } catch (_) {}
          /* .341 不再预删模块缓存：主站增量迁移复用未变更文件，只下变更部分 */
          var flushFirst = (self.vfs && self.vfs.flush)
            ? self.vfs.flush().catch(function () {})
            : Promise.resolve();
          flushFirst.then(function () {
            if (false) {
            } else {
              done();
            }
          });
        };
        body.querySelector("#kaStudyUpdateLater").onclick = function () {
          try { sessionStorage.setItem("kotiya-study-update-dismissed", info.version); } catch (_) {}
          close();
        };
      });
    }).catch(function () {});
  };

  KotiyaAnkiApp.prototype.start = function () {
    var self = this;
    // Ask the browser to keep IndexedDB/Cache Storage from eviction under
    // storage pressure; best-effort only, denial changes nothing.
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(function () {});
      }
    } catch (_) {}
    if (!this._pagehideFlushInstalled) {
      this._pagehideFlushInstalled = true;
      var flushNow = function () {
        if (self.vfs && self.vfs.flush) self.vfs.flush().catch(function () {});
      };
      window.addEventListener("pagehide", flushNow);
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "hidden") flushNow();
      });
    }
    this._installTabGuard();
    this.mount.innerHTML = '<div class="ka-root"><div class="ka-card" style="margin:24px;text-align:center"><h3>正在启动 Anki WASM 内核…</h3><p style="color:var(--ka-muted)">首次加载约 7.8MB（gzip 2.8MB），之后离线秒开。</p></div></div>';

    return Promise.all([
      fetchWithTimeout(this.baseUrl + "anki_wasm.wasm", {}, 60000).then(function (r) {
        if (!r.ok) throw new Error("WASM 加载失败: " + r.status);
        return r.arrayBuffer();
      }),
      fetchWithTimeout(this.baseUrl + "anki-schema.json", {}, 30000).then(function (r) {
        if (!r.ok) throw new Error("Schema 加载失败: " + r.status);
        return r.json();
      })
    ]).then(function (arr) {
      var wasmBytes = arr[0];
      var schema = arr[1];
      self.vfs = new root.KotiyaWasiVfs();
      return root.KotiyaAnkiBackend.create({
        wasmBytes: wasmBytes,
        schema: schema,
        vfs: self.vfs,
        langs: ["zh-CN", "en"],
        onMutation: function () {
          clearTimeout(self._flushTimer);
          self._flushTimer = setTimeout(function () {
            self.vfs.flush().catch(function () {});
          }, 300);
        }
      });
    }).then(function (backend) {
      self.backend = backend;
      // Clear any stale lock left over from an ungraceful tab close/reload
      self.vfs.deletePath("/data/collection.anki2.lock");
      self.backend.openCollection();
      self._ensureInitialSetup();
      self._initPyodideHost();
      self._installAnkiDroidJsApi();
      self._installGlobalKeys();
      self._installHostObservers();
      self._registerServiceWorker();
      self.render();
      setTimeout(function () { self._checkStudyUpdate(); }, 3000);
      if (!self._studyUpdateTimer) {
        self._studyUpdateTimer = setInterval(function () { self._checkStudyUpdate(); }, 30 * 60 * 1000);
      }

      // Auto-load Pyodide if user already installed addons in VFS
      var existingAddons = self.vfs.listDir("/addons21");
      if (existingAddons.length > 0) {
        self.pyHost.ensureReady().then(function () {
          self.addonsInstalled = self.pyHost.listAddons();
          self.toolsMenuActions = self.pyHost.getMenuActions();
          self.renderTopAndNav();
        }).catch(function () {});
      }
    }).catch(function (err) {
      self.mount.innerHTML = '<div class="ka-root"><div class="ka-card" style="margin:24px"><h3>启动失败</h3><p>' + escHtml(err.message) + '</p></div></div>';
    });
  };

  KotiyaAnkiApp.prototype._registerServiceWorker = function () {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(this.baseUrl + "sw.js").catch(function () {});
    }
  };

  KotiyaAnkiApp.prototype._initPyodideHost = function () {
    var self = this;
    self.pyHost = new root.KotiyaPyodideHost({
      backend: self.backend,
      vfs: self.vfs,
      baseUrl: self.baseUrl,
      onToast: function (m, ms) { self.toast(m, ms); },
      onMenusChanged: function () {
        if (self.pyHost && self.pyHost.py) {
          self.addonsInstalled = self.pyHost.listAddons();
          self.toolsMenuActions = self.pyHost.getMenuActions();
          self.render();
        }
      },
      uiBridge: {
        answerCard: function (ease) { self.answer(ease); },
        refreshReviewer: function () { self.loadQueue(); self.render(); },
        refreshDecks: function () { self.render(); },
        searchBrowser: function (q) { self.browserQuery = q; self.tab = "browse"; self.runSearch(); self.render(); },
        playTags: function (fname) { self.playMediaFile(fname); }
      }
    });
  };

  // Create a minimal Basic notetype when the collection has none (e.g.
  // restored empty library). Tries known kernel calls; returns the new
  // notetype entry or null so callers can show guidance instead of crashing.
  KotiyaAnkiApp.prototype._ensureBasicNotetype = function () {
    var nts = [];
    try { nts = this.backend.call("get_notetype_names") || []; } catch (_) {}
    if (nts.length) return nts.find(function (x) { return x.name === "问答题"; }) || nts[0];
    var created = null;
    try {
      var nt = this.backend.call("new_notetype", { name: "问答题" });
      if (nt) {
        nt.name = "问答题";
        if (!nt.fields || !nt.fields.length) {
          nt.fields = [{ name: "正面" }, { name: "背面" }];
        }
        if (!nt.templates || !nt.templates.length) {
          nt.templates = [{ name: "卡片 1", config: { qFormat: "{{正面}}", aFormat: "{{FrontSide}}<hr id=answer>{{背面}}" } }];
        }
        created = this.backend.call("add_notetype", nt) || nt;
      }
    } catch (_) { created = null; }
    try { nts = this.backend.call("get_notetype_names") || []; } catch (_) {}
    if (nts.length) return nts.find(function (x) { return x.name === "问答题"; }) || nts[0];
    return created && created.id ? created : null;
  };

  KotiyaAnkiApp.prototype._ensureInitialSetup = function () {
    var allCards = [];
    try { allCards = this.backend.call("search_cards", { search: "", order: { none: {} } }) || []; } catch (_) {}
    // No notetype at all (empty/restored library): create one up front so
    // add/import/starter cards never dereference undefined and brick start.
    var basicNt = this._ensureBasicNotetype();
    if (allCards.length === 0 && !localStorage.getItem("kotiya-anki-wasm-migrated")) {
      if (!basicNt) {
        // Kernel refused to create a notetype: stay usable (decks/sync/
        // import still work) and tell the user how to recover.
        this._noNotetype = true;
        this.toast("牌库里没有笔记类型：可先导入 .apkg/.colpkg 牌组，或从云端恢复，之后即可添加卡片", 6000);
      } else {
        this._applyGaokaoPreset(true);
        var legacy = [];
        try { legacy = JSON.parse(localStorage.getItem("kotiya-anki-v1") || "[]"); } catch (_) {}
        var nts = this.backend.call("get_notetype_names") || [];
        var basic = nts.find(function (x) { return x.name === "问答题"; }) || basicNt;
        var clozeNt = nts.find(function (x) { return x.name === "填空题"; }) || basic;
        if (legacy && legacy.length) {
          this._migrateLegacyCards(legacy, basic, clozeNt);
          this.toast("已将原有 " + legacy.length + " 张卡片迁移至 Anki WASM 牌库");
        } else {
          for (var i = 0; i < STARTER_CARDS.length; i++) {
            var note = this.backend.call("new_note", { ntid: basic.id });
            note.fields = [STARTER_CARDS[i][0], STARTER_CARDS[i][1]];
            note.tags = ["五十音", "入门"];
            this.backend.call("add_note", { note: note, deckId: 1 });
          }
        }
        localStorage.setItem("kotiya-anki-wasm-migrated", "1");
        this.vfs.flush().catch(function () {});
      }
    }
    var decks = [];
    try { decks = this.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || []; } catch (_) {}
    if (decks && decks.length) {
      this.currentDeckId = decks[0].id;
      this.currentDeckName = decks[0].name;
    }
  };

  KotiyaAnkiApp.prototype.getOrCreateDeck = function (name) {
    var existing = 0;
    try { existing = this.backend.call("get_deck_id_by_name", { val: name }); } catch (_) {}
    if (existing) return existing;
    var deck = this.backend.call("new_deck");
    deck.name = name;
    var res = this.backend.call("add_deck", deck);
    return res.id;
  };

  KotiyaAnkiApp.prototype._migrateLegacyCards = function (legacy, basic, clozeNt) {
    var deckCache = {};
    for (var i = 0; i < legacy.length; i++) {
      var c = legacy[i];
      var dname = c.deck || "默认";
      var did = deckCache[dname];
      if (!did) {
        did = this.getOrCreateDeck(dname);
        deckCache[dname] = did;
      }
      var isCloze = c.f && c.f.indexOf("{{c") >= 0;
      var nt = isCloze ? clozeNt : basic;
      var note = this.backend.call("new_note", { ntid: nt.id });
      var f0 = c.f || "";
      if (c.media && !/\[sound:|<img/i.test(f0)) {
        var ext = (c.mediaType || "").indexOf("audio") >= 0 ? "mp3" : "png";
        var fname = "legacy_" + i + "." + ext;
        try {
          var b64 = c.media.split(",")[1];
          if (b64) {
            var bin = atob(b64);
            var u8 = new Uint8Array(bin.length);
            for (var k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
            this.vfs.writeFile("/data/collection.media/" + fname, u8);
            f0 = ext === "mp3" ? f0 + "[sound:" + fname + "]" : '<img src="' + fname + '"><br>' + f0;
          }
        } catch (_) {}
      }
      note.fields = [f0, c.b || ""];
      if (c.tags && Array.isArray(c.tags)) note.tags = c.tags;
      this.backend.call("add_note", { note: note, deckId: did });
    }
  };

  KotiyaAnkiApp.prototype._applyGaokaoPreset = function (silent, newPerDay, allPresets) {
    if (!silent && !this._guardEdit()) return;
    try {
      var res = this.backend.call("get_deck_configs_for_update", { did: this.currentDeckId || 1 });
      if (!res || !res.allConfig || !res.allConfig.length) {
        throw new Error("没有可用的牌组预设，参数未修改");
      }
      var activeConfigId = res.currentDeck && res.currentDeck.configId;
      var curWrap = res.allConfig.find(function (x) { return x.config && x.config.id === activeConfigId; }) || res.allConfig[0];
      var targets = allPresets
        ? res.allConfig.map(function (x) { return x.config.config; })
        : [curWrap.config.config];
      targets.forEach(function (targetCfg) {
        targetCfg.newPerDay = newPerDay || 12;
        targetCfg.reviewsPerDay = 200;
        targetCfg.learnSteps = [10];
        targetCfg.relearnSteps = [10];
        targetCfg.desiredRetention = 0.9;
        targetCfg.maximumReviewInterval = 90;
        targetCfg.capAnswerTimeToSecs = 60;
        targetCfg.buryNew = true;
        targetCfg.buryReviews = true;
      });
      this.backend.call("update_deck_configs", {
        targetDeckId: this.currentDeckId || 1,
        configs: res.allConfig.map(function (x) { return x.config; }),
        removedConfigIds: [],
        mode: 0,
        cardStateCustomizer: res.cardStateCustomizer || "",
        limits: {},
        newCardsIgnoreReviewLimit: res.newCardsIgnoreReviewLimit !== false,
        fsrs: true,
        applyAllParentLimits: !!res.applyAllParentLimits,
        fsrsReschedule: false,
        fsrsHealthCheck: res.fsrsHealthCheck !== false
      });
      // Deck-level limits (per-deck desiredRetention / new / review caps)
      // override presets, so one-click must clear them on EVERY deck or
      // the preset values silently do not apply there. Failures are
      // collected and reported by name — never fake success.
      var notCleared = [];
      var clearedDecks = 0;
      if (allPresets) {
        var decks = [];
        try { decks = this.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || []; } catch (_) {}
        for (var di = 0; di < decks.length; di++) {
          var deck = decks[di];
          if (deck.id === (this.currentDeckId || 1)) { clearedDecks++; continue; }
          try {
            var dres = this.backend.call("get_deck_configs_for_update", { did: deck.id });
            var lim = (dres && dres.currentDeck && dres.currentDeck.limits) || {};
            var hasOverride = lim.desiredRetention != null || lim.new != null ||
              lim.review != null || lim.newPerDay != null || lim.reviewsPerDay != null;
            if (!hasOverride) { clearedDecks++; continue; }
            this.backend.call("update_deck_configs", {
              targetDeckId: deck.id,
              configs: (dres.allConfig || []).map(function (x) { return x.config; }),
              removedConfigIds: [],
              mode: 0,
              cardStateCustomizer: dres.cardStateCustomizer || "",
              limits: {},
              newCardsIgnoreReviewLimit: dres.newCardsIgnoreReviewLimit !== false,
              fsrs: true,
              applyAllParentLimits: !!dres.applyAllParentLimits,
              fsrsReschedule: false,
              fsrsHealthCheck: dres.fsrsHealthCheck !== false
            });
            // Verify the override is really gone.
            var verify = this.backend.call("get_deck_configs_for_update", { did: deck.id });
            var vlim = (verify && verify.currentDeck && verify.currentDeck.limits) || {};
            if (vlim.desiredRetention != null && Number(vlim.desiredRetention) !== 0.9) {
              notCleared.push(deck.name + "（保留率仍为 " + Math.round(Number(vlim.desiredRetention) * 100) + "%）");
            } else clearedDecks++;
          } catch (deckErr) {
            notCleared.push(deck.name + "（" + (deckErr && deckErr.message ? deckErr.message : "内核拒绝") + "）");
          }
        }
      }
      this.prefs.twoButtons = true;
      this.prefs.timeboxMins = 30;
      savePrefs(this.prefs);
      if (!silent) {
        var msg = "已套用到全部预设：FSRS / 保留率 90% / 新卡 " + (newPerDay || 12) +
          "/天 / 最大间隔 90 天 / 两键，已清 " + clearedDecks + " 个牌组的单独覆盖";
        if (notCleared.length) {
          msg += "；以下牌组覆盖未能清除，需手动改：" + notCleared.join("、");
          this.toast(msg, 7000);
        } else this.toast(msg);
        this.render();
      }
      return { notCleared: notCleared, clearedDecks: clearedDecks };
    } catch (e) {
      if (!silent) this.toast("设置失败: " + e.message);
      return null;
    }
  };

  KotiyaAnkiApp.prototype._installAnkiDroidJsApi = function () {
    var self = this;
    root.AnkiDroidJS = function (_contract) {
      return {
        ankiGetCardReps: function () { return self.cur ? self.cur.card.reps : 0; },
        ankiGetCardInterval: function () { return self.cur ? self.cur.card.interval : 0; },
        ankiGetCardFactor: function () { return self.cur ? self.cur.card.easeFactor : 2500; },
        ankiGetCardLapses: function () { return self.cur ? self.cur.card.lapses : 0; },
        ankiGetCardId: function () { return self.cur ? self.cur.card.id : 0; },
        ankiGetNoteId: function () { return self.cur ? self.cur.card.noteId : 0; },
        ankiGetDeckName: function () { return self.currentDeckName; },
        ankiMarkCard: function () { if (self.cur) self.toggleMark(self.cur.card.noteId); return true; },
        ankiToggleFlag: function (flag) { if (self.cur) self.setCardFlag(self.cur.card.id, Number(flag) || 0); return true; },
        ankiBuryCard: function () { if (self.cur) self.buryOrSuspend([self.cur.card.id], "BURY_CARD"); return true; },
        ankiSuspendCard: function () { if (self.cur) self.buryOrSuspend([self.cur.card.id], "SUSPEND_CARD"); return true; },
        ankiBuryNote: function () { if (self.cur) self.buryOrSuspend([self.cur.card.id], "BURY_NOTE"); return true; },
        ankiSuspendNote: function () { if (self.cur) self.buryOrSuspend([self.cur.card.id], "SUSPEND_NOTE"); return true; },
        ankiShowToast: function (msg) { self.toast(String(msg)); return true; },
        ankiTtsSpeak: function (txt, lang) { self.speakText(String(txt), lang || "ja-JP"); return true; },
        ankiSearchCard: function (q) { self.browserQuery = String(q); self.tab = "browse"; self.runSearch(); self.render(); return true; }
      };
    };
  };

  KotiyaAnkiApp.prototype._installGlobalKeys = function () {
    var self = this;
    if (this._keysInstalled) return;
    this._keysInstalled = true;
    window.addEventListener("keydown", function (e) {
      var tag = (e.target && e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.target && e.target.isContentEditable) return;
      if (e.isComposing || e.keyCode === 229) return;
      // A modal owns the keyboard: never grade/flip the card behind it.
      if (document.querySelector(".ka-modal-backdrop")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) self.redo(); else self.undo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.repeat) return;
      if (self.tab === "overview" && (e.code === "Space" || e.key === "Enter")) {
        e.preventDefault();
        self.selectDeckAndStudy(self.currentDeckId, self.currentDeckName);
        return;
      }
      if (self.tab !== "study") return;
      if (!self.cur) {
        if (e.key === "ArrowLeft") { e.preventDefault(); self.goPrevCard(); }
        return;
      }
      var focusTag = (document.activeElement && document.activeElement.tagName || "").toLowerCase();
      if ((focusTag === "button" || focusTag === "a") && (e.code === "Space" || e.key === "Enter")) return;
      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        if (!self.flipped) self.flipCard();
        else self.answer(3);
      } else if (e.key === "1" && self.flipped) {
        self.answer(1);
      } else if (e.key === "2" && self.flipped) {
        self.answer(self.prefs.twoButtons ? 3 : 2);
      } else if (e.key === "3" && self.flipped && !self.prefs.twoButtons) {
        self.answer(3);
      } else if (e.key === "4" && self.flipped && !self.prefs.twoButtons) {
        self.answer(4);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        self.goPrevCard();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        self.goNextCard();
      } else if (e.key.toLowerCase() === "e") {
        self.openEditNoteModal(self.cur.card.noteId);
      } else if (e.key.toLowerCase() === "m") {
        self.toggleMark(self.cur.card.noteId);
      }
    });
  };

  // ---------- Study & Scheduler ----------
  KotiyaAnkiApp.prototype.openDeckOverview = function (deckId, deckName) {
    this.currentDeckId = deckId;
    this.currentDeckName = deckName;
    try { this.backend.call("set_current_deck", { did: deckId }); } catch (_) {}
    this.tab = "overview";
    this.render();
  };

  KotiyaAnkiApp.prototype.selectDeckAndStudy = function (deckId, deckName) {
    this.currentDeckId = deckId;
    this.currentDeckName = deckName;
    try { this.backend.call("set_current_deck", { did: deckId }); } catch (_) {}
    this.tab = "study";
    this._reviewerMoreOpen = !!this.prefs.showWhiteboard;
    if (this._navDeckId !== this.currentDeckId) {
      this._navDeckId = this.currentDeckId;
      this._navHistory = [];
      this._navFuture = [];
      this._skippedCardIds = {};
      this._answeredCardIds = {};
    }
    if (!this.sessionStartAt || Date.now() - this.sessionStartAt > 30 * 60000) {
      this.sessionStartAt = Date.now();
      this.timeboxNotified = false;
    }
    this.loadQueue();
    this.render();
  };

  // Single operation lock shared by sync / import / cloud-delete so a
  // minimized progress dialog cannot race another whole-library operation.
  KotiyaAnkiApp.prototype._acquireOp = function (name) {
    if (this._opBusy) return false;
    this._opBusy = name;
    return true;
  };
  KotiyaAnkiApp.prototype._releaseOp = function (name) {
    if (this._opBusy === name) this._opBusy = null;
  };
  // Edit lock: while sync/import/restore runs (even minimized to the
  // floating widget) grading/editing/deleting would race the snapshot
  // being uploaded or replaced, so mutations are refused with a clear
  // message. Browsing, flipping and prev/next stay available.
  KotiyaAnkiApp.prototype._editLockReason = function () {
    if (this._tabReadOnly) return "学习区已在另一个标签页打开，本页只读（可点顶部横幅接管）";
    if (this._syncBusy || this._opBusy) return "同步/导入进行中，为防数据不一致暂时不能评分或编辑，完成后自动解锁";
    return null;
  };
  KotiyaAnkiApp.prototype._guardEdit = function () {
    var reason = this._editLockReason();
    if (reason) { this.toast(reason, 3500); return false; }
    return true;
  };
  // Multi-tab single-writer: the whole library lives in IndexedDB and is
  // flushed as one image, so two writable tabs would last-writer-wins.
  // First tab leads (heartbeat in localStorage + BroadcastChannel);
  // later tabs are read-only until they explicitly take over.
  KotiyaAnkiApp.prototype._installTabGuard = function () {
    var self = this;
    if (this._tabGuardInstalled) return;
    this._tabGuardInstalled = true;
    this._tabId = "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    this._tabReadOnly = false;
    var KEY = "kotiya-anki-tab-leader";
    function readLeader() {
      try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (_) { return null; }
    }
    function claim() {
      try { localStorage.setItem(KEY, JSON.stringify({ id: self._tabId, at: Date.now() })); } catch (_) {}
      self._tabReadOnly = false;
    }
    var leader = readLeader();
    if (!leader || leader.id === this._tabId || Date.now() - (leader.at || 0) > 4000) claim();
    else this._tabReadOnly = true;
    this._tabClaim = claim;
    this._tabHeartbeat = setInterval(function () {
      var cur = readLeader();
      if (!self._tabReadOnly && cur && cur.id === self._tabId) claim();
      else if (self._tabReadOnly && (!cur || Date.now() - (cur.at || 0) > 4000)) {
        claim();
        self.toast("原标签页已关闭，本页已恢复可编辑");
        self.render();
      }
    }, 1500);
    var bc = null;
    try { bc = new BroadcastChannel("kotiya-anki-tab"); } catch (_) {}
    this._tabBc = bc;
    if (bc) {
      bc.onmessage = function (ev) {
        var m = ev.data || {};
        if (m.from === self._tabId) return;
        if (m.type === "takeover" && !self._tabReadOnly) {
          self._tabReadOnly = true;
          self.toast("学习区已被另一个标签页接管，本页改为只读", 4000);
          self.render();
        } else if (m.type === "release" && self._tabReadOnly) {
          claim();
          self.render();
        }
      };
    }
    window.addEventListener("storage", function (e) {
      if (e.key !== KEY) return;
      var cur = readLeader();
      if (cur && cur.id !== self._tabId && !self._tabReadOnly) {
        // Another tab claimed (takeover without BroadcastChannel).
        self._tabReadOnly = true;
        self.render();
      }
    });
    window.addEventListener("pagehide", function () {
      var cur = readLeader();
      if (cur && cur.id === self._tabId) {
        try { localStorage.removeItem(KEY); } catch (_) {}
        if (bc) { try { bc.postMessage({ type: "release", from: self._tabId }); } catch (_) {} }
      }
    });
  };
  KotiyaAnkiApp.prototype._takeOverTab = function () {
    if (this._tabClaim) this._tabClaim();
    this._tabReadOnly = false;
    if (this._tabBc) { try { this._tabBc.postMessage({ type: "takeover", from: this._tabId }); } catch (_) {} }
    this.toast("已接管学习区，本页可编辑（另一标签页改为只读）");
    this.render();
  };
  KotiyaAnkiApp.prototype._resetNavState = function () {
    this._navHistory = [];
    this._navFuture = [];
    this._answeredCardIds = {};
    this._skippedCardIds = {};
    this._navDeckId = null;
    this._wbByCard = {};
  };

  KotiyaAnkiApp.prototype.loadQueue = function () {
    this.backend.call("set_current_deck", { did: this.currentDeckId });
    var q = this.backend.call("get_queued_cards", { fetchLimit: 25, intradayLearningOnly: false });
    this.queue = q.cards || [];
    this.queueCounts = { newCount: q.newCount || 0, learningCount: q.learningCount || 0, reviewCount: q.reviewCount || 0 };
    // Cards skipped with next/prev should not bounce straight back after
    // grading another card; only resurface once nothing unskipped remains.
    var unskipped = this.queue.filter(function (e) { return !this._skippedCardIds[e.card.id]; }.bind(this));
    if (unskipped.length && unskipped.length < this.queue.length) {
      var skipped = this.queue.filter(function (e) { return this._skippedCardIds[e.card.id]; }.bind(this));
      this.queue = unskipped.concat(skipped);
    } else if (!unskipped.length && this.queue.length) {
      // First window all skipped: check beyond it before resurrecting skipped.
      try {
        var wide = this.backend.call("get_queued_cards", { fetchLimit: 100, intradayLearningOnly: false });
        var wideCards = (wide && wide.cards) || [];
        var wideUnskipped = wideCards.filter(function (e) { return !this._skippedCardIds[e.card.id]; }.bind(this));
        if (wideUnskipped.length) {
          var wideSkipped = wideCards.filter(function (e) { return this._skippedCardIds[e.card.id]; }.bind(this));
          this.queue = wideUnskipped.concat(wideSkipped);
        } else {
          this._skippedCardIds = {};
        }
      } catch (_) {
        this._skippedCardIds = {};
      }
    }
    this._navFuture = [];
    this.cur = this.queue[0] || null;
    // A card the scheduler presents again (learning step due, undo, new
    // session) must be gradeable again; read-only only applies when
    // revisiting it through prev/next navigation.
    if (this.cur) delete this._answeredCardIds[this.cur.card.id];
    this.flipped = false;
    this.typedAnswer = "";
    this.cardStartAt = Date.now();
    if (this.cur) {
      try {
        this.nextLabels = this.backend.call("describe_next_states", this.cur.states) || ["重来", "困难", "良好", "简单"];
      } catch (_) {
        this.nextLabels = ["重来", "困难", "良好", "简单"];
      }
      if (this.pyHost) this.pyHost.fireReviewerHook("reviewer_did_show_question", this.cur.card.id);
    }
  };

  // Free card navigation: browse previous/next in the queue without
  // grading. Skipping does not touch scheduling; the skipped card stays
  // due and returns in a later queue. Answered cards can be revisited
  // read-only (grade buttons are replaced) so they cannot be graded twice.
  KotiyaAnkiApp.prototype._navToCard = function (entry) {
    if (this.cur) this.cur._typedAnswer = this.typedAnswer;
    this.cur = entry;
    this.flipped = false;
    this.typedAnswer = entry._typedAnswer || "";
    this.cardStartAt = Date.now();
    try {
      this.nextLabels = this.backend.call("describe_next_states", entry.states) || ["重来", "困难", "良好", "简单"];
    } catch (_) {
      this.nextLabels = ["重来", "困难", "良好", "简单"];
    }
    this.renderStudy();
  };

  KotiyaAnkiApp.prototype.goPrevCard = function () {
    if (!this._navHistory.length) { this.toast("没有上一张了"); return; }
    if (this.cur) this._navFuture.push(this.cur);
    else this._navFuture.push({ _completion: true });
    this._navToCard(this._navHistory.pop());
  };

  KotiyaAnkiApp.prototype.goNextCard = function () {
    if (!this.cur) return;
    if (this._navFuture.length) {
      var nxt = this._navFuture.pop();
      this._navHistory.push(this.cur);
      if (nxt && nxt._completion) {
        this.cur = null;
        this.flipped = false;
        this.typedAnswer = "";
        this.renderStudy();
        return;
      }
      this._navToCard(nxt);
      return;
    }
    // Drop current card from queue wherever it sits (never blind-shift).
    var curIdx = this.queue.findIndex(function (e) { return e.card.id === this.cur.card.id; }.bind(this));
    var restQueue = this.queue.filter(function (e) { return e.card.id !== this.cur.card.id; }.bind(this));
    if (!restQueue.length) {
      // Refill beyond the fetch window; skipped cards wrap back when nothing
      // unskipped remains, answered cards never do.
      try {
        var q = this.backend.call("get_queued_cards", { fetchLimit: 100, intradayLearningOnly: false });
        var candidates = (q.cards || []).filter(function (e) {
          return e.card.id !== this.cur.card.id && !this._answeredCardIds[e.card.id] && !e._readOnly;
        }.bind(this));
        var fresh = candidates.filter(function (e) { return !this._skippedCardIds[e.card.id]; }.bind(this));
        restQueue = fresh.length ? fresh : candidates;
      } catch (_) {}
    }
    if (!restQueue.length) { this.toast("已经是最后一张了"); return; }
    if (!this._answeredCardIds[this.cur.card.id] && !this.cur._readOnly) {
      this._skippedCardIds[this.cur.card.id] = 1;
    }
    this._navHistory.push(this.cur);
    this.queue = restQueue;
    this._navToCard(this.queue[0]);
  };

  KotiyaAnkiApp.prototype.flipCard = function () {
    if (!this.cur || this.flipped) return;
    this.flipped = true;
    this.renderStudy();
    if (this.prefs.autoTts) {
      var note = this.backend.call("get_note", { nid: this.cur.card.noteId });
      var firstField = (note.fields && note.fields[0] || "").replace(/<[^>]+>|\[sound:[^\]]+\]/g, "").trim();
      if (firstField && !/\[sound:/.test(note.fields[0] || "")) {
        this.speakText(firstField, "ja-JP");
      }
    }
    if (this.pyHost) this.pyHost.fireReviewerHook("reviewer_did_show_answer", this.cur.card.id);
  };

  KotiyaAnkiApp.prototype.answer = function (ease) {
    if (!this._guardEdit()) return;
    if (!this.cur) return;
    if ([1, 2, 3, 4].indexOf(ease) < 0) return;
    if (!this.flipped) { this.flipCard(); return; }
    if (this.cur._readOnly) { this.toast("这张已经评过分了"); return; }
    var stateMap = { 1: this.cur.states.again, 2: this.cur.states.hard, 3: this.cur.states.good, 4: this.cur.states.easy };
    var nextState = stateMap[ease] || this.cur.states.good;
    var elapsed = Math.min(60000, Math.max(200, Date.now() - this.cardStartAt));
    var cid = this.cur.card.id;
    if (this._answeredCardIds[cid]) { this.toast("这张已经评过分了"); return; }
    this._answeredCardIds[cid] = 1;
    this.cur._typedAnswer = this.typedAnswer;
    this.cur._readOnly = true;
    delete this._skippedCardIds[cid];
    var lastHist = this._navHistory[this._navHistory.length - 1];
    var pushedHist = !(lastHist && lastHist.card.id === cid);
    if (pushedHist) this._navHistory.push(this.cur);
    this._navFuture = [];
    try {
      this.backend.call("answer_card", {
        cardId: cid,
        currentState: this.cur.states.current,
        newState: nextState,
        rating: ease,
        answeredAtMillis: Date.now(),
        millisecondsTaken: elapsed
      });
    } catch (err) {
      delete this._answeredCardIds[cid];
      this.cur._readOnly = false;
      if (pushedHist) this._navHistory.pop();
      this.toast("评分失败：" + (err && err.message ? err.message : String(err)));
      return;
    }
    if (this.pyHost) this.pyHost.fireAnswerHook(cid, ease);

    var mins = (Date.now() - this.sessionStartAt) / 60000;
    if (this.prefs.timeboxMins > 0 && mins >= this.prefs.timeboxMins && !this.timeboxNotified) {
      this.timeboxNotified = true;
      this.toast("已达到本次限时（" + this.prefs.timeboxMins + " 分钟），注意休息或结束复习", 5000);
    }

    this.loadQueue();
    /* .341 评分只刷新学习视图，不再全量重建菜单/工具栏 */
    if (this.tab === "study") this.renderStudy(); else this.render();
  };

  KotiyaAnkiApp.prototype.undo = function () {
    if (!this._guardEdit()) return;
    try {
      var st = this.backend.call("get_undo_status");
      if (!st.undo) { this.toast("没有可撤销的操作"); return; }
      this.backend.call("undo");
      this._navFuture = [];
      this.toast("已撤销：" + st.undo);
      if (this.tab === "study") { this.loadQueue(); this.renderStudy(); } else this.render();
    } catch (e) {
      this.toast("撤销失败: " + e.message);
    }
  };

  KotiyaAnkiApp.prototype.redo = function () {
    if (!this._guardEdit()) return;
    try {
      var st = this.backend.call("get_undo_status");
      if (!st.redo) { this.toast("没有可重做的操作"); return; }
      this.backend.call("redo");
      this._navFuture = [];
      this.toast("已重做：" + st.redo);
      if (this.tab === "study") { this.loadQueue(); this.renderStudy(); } else this.render();
    } catch (e) {
      this.toast("重做失败: " + e.message);
    }
  };

  KotiyaAnkiApp.prototype.speakText = function (text, lang) {
    try {
      if (!("speechSynthesis" in window)) return;
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = lang || "ja-JP";
      speechSynthesis.speak(u);
    } catch (_) {}
  };

  KotiyaAnkiApp.prototype.getMediaUrl = function (fname) {
    if (this.mediaBlobCache.has(fname)) return this.mediaBlobCache.get(fname);
    var bytes = this.vfs.readFile("/data/collection.media/" + fname);
    if (!bytes) return null;
    var ext = fname.split(".").pop().toLowerCase();
    var mime = ext === "mp3" ? "audio/mpeg" : ext === "wav" ? "audio/wav" : ext === "ogg" ? "audio/ogg" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "svg" ? "image/svg+xml" : "image/jpeg";
    var url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    this.mediaBlobCache.set(fname, url);
    return url;
  };

  KotiyaAnkiApp.prototype.playMediaFile = function (fname, btnEl) {
    var self = this;
    var url = this.getMediaUrl(fname);
    if (!url) { this.toast("未找到媒体文件: " + fname); return; }
    if (this._activeSoundBtn && this._activeSoundBtn !== btnEl) {
      this._activeSoundBtn.classList.remove("is-playing");
    }
    if (this._activeAudio) {
      try { this._activeAudio.pause(); } catch (_) {}
      this._activeAudio = null;
    }
    var audio = new Audio(url);
    this._activeAudio = audio;
    this._activeSoundBtn = btnEl || null;
    function clearPlaying() {
      if (btnEl) btnEl.classList.remove("is-playing");
      if (self._activeAudio === audio) {
        self._activeAudio = null;
        self._activeSoundBtn = null;
      }
    }
    if (btnEl) btnEl.classList.add("is-playing");
    audio.addEventListener("ended", clearPlaying);
    audio.addEventListener("pause", clearPlaying);
    audio.addEventListener("error", clearPlaying);
    audio.play().catch(clearPlaying);
  };

  KotiyaAnkiApp.prototype._hydrateMediaHtml = function (htmlStr) {
    var self = this;
    var html = String(htmlStr || "");
    // Replace [sound:file.mp3] with clean circular SVG speaker icon button (official Anki style)
    html = html.replace(/\[sound:([^\]]+)\]/g, function (_m, fname) {
      var safeName = escHtml(fname);
      return '<button type="button" class="ka-sound-btn" data-sound="' + safeName + '" aria-label="播放音频：' + safeName + '" title="播放音频：' + safeName + '">' +
        '<svg class="ka-sound-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M11 5L6 9H2v6h4l5 4V5z"></path>' +
          '<path class="ka-sound-wave w1" d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>' +
          '<path class="ka-sound-wave w2" d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>' +
        '</svg>' +
      '</button>';
    });
    // Replace <img src="local.png"> with blob URLs if present in VFS
    html = html.replace(/<img([^>]+)src=["']([^"']+)["']([^>]*)>/gi, function (full, pre, src, post) {
      if (/^(https?:|data:|blob:)/i.test(src)) return full;
      var url = self.getMediaUrl(src);
      return url ? '<img' + pre + 'src="' + url + '"' + post + '>' : full;
    });
    return html;
  };

  KotiyaAnkiApp.prototype._renderNodesToHtml = function (nodes, isQuestion) {
    var self = this;
    var parts = [];
    for (var i = 0; i < (nodes || []).length; i++) {
      var n = nodes[i];
      if (n.text !== undefined) {
        parts.push(n.text);
      } else if (n.replacement) {
        var r = n.replacement;
        var filters = r.filters || [];
        if (filters.indexOf("type") >= 0) {
          if (isQuestion) {
            parts.push('<input class="ka-input ka-type-box" placeholder="输入答案…" value="' + escHtml(self.typedAnswer) + '" style="max-width:340px;margin:8px auto">');
          } else {
            parts.push(self._renderTypeDiff(self.typedAnswer, r.currentText || ""));
          }
        } else if (filters.indexOf("hint") >= 0) {
          parts.push('<details style="margin:8px 0"><summary class="ka-btn sm" style="display:inline-flex">' + escHtml(r.fieldName || "提示") + '</summary><div style="margin-top:8px">' + self._hydrateMediaHtml(r.currentText || "") + '</div></details>');
        } else {
          parts.push(r.currentText || "");
        }
      }
    }
    var out = self._hydrateMediaHtml(parts.join(""));
    // The Anki kernel renders type-in-the-answer as a [[type:Field]]
    // placeholder for the frontend to swap in an input box (question) or
    // the typed-vs-expected diff (answer). Without this the raw placeholder
    // shows on the card.
    out = out.replace(/\[\[type:([^\]]+)\]\]/g, function (_m, fieldRef) {
      if (isQuestion) {
        return '<input class="ka-input ka-type-box" placeholder="输入答案…" value="' + escHtml(self.typedAnswer || "") + '" style="max-width:340px;margin:8px auto">';
      }
      var expected = "";
      try {
        var fieldName = String(fieldRef).replace(/^cloze:/, "");
        var note = self.backend.call("get_note", { nid: self.cur.card.noteId });
        var nt = self.backend.call("get_notetype", { ntid: note.notetypeId });
        var idx = (nt.fields || []).findIndex(function (fd) { return fd.name === fieldName; });
        if (idx >= 0) expected = note.fields[idx] || "";
      } catch (_) {}
      return self._renderTypeDiff(self.typedAnswer || "", expected);
    });
    if (this.pyHost && this.cur) {
      out = this.pyHost.fireCardWillShow(out, this.cur.card.id, isQuestion ? "reviewQuestion" : "reviewAnswer");
    }
    return out;
  };

  KotiyaAnkiApp.prototype._renderTypeDiff = function (typed, expected) {
    var exp = String(expected || "")
      .replace(/\{\{c\d+::([^:}]+)(?:::[^}]*)?\}\}/g, "$1")
      .replace(/\[sound:[^\]]+\]/g, "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
      .trim().normalize("NFC");
    var got = (typed || "").trim().normalize("NFC");
    var expArr = Array.from(exp);
    var gotArr = Array.from(got);
    var html = '<div class="ka-type-diff">';
    var max = Math.max(expArr.length, gotArr.length);
    for (var i = 0; i < max; i++) {
      var ec = expArr[i], gc = gotArr[i];
      if (ec !== undefined && ec === gc) html += '<span class="ka-type-ok">' + escHtml(ec) + '</span>';
      else if (gc !== undefined && ec !== undefined) html += '<span class="ka-type-bad">' + escHtml(gc) + '</span>';
      else if (ec !== undefined) html += '<span class="ka-type-miss">' + escHtml(ec) + '</span>';
      else if (gc !== undefined) html += '<span class="ka-type-bad">' + escHtml(gc) + '</span>';
    }
    html += '<div style="margin-top:6px;font-size:13px;color:var(--ka-muted)">标准答案：' + escHtml(exp) + '</div></div>';
    return html;
  };

  // ---------- Card / Note Actions ----------
  KotiyaAnkiApp.prototype.buryOrSuspend = function (cardIds, mode) {
    if (!this._guardEdit()) return;
    this.backend.call("bury_or_suspend_cards", { cardIds: cardIds, noteIds: [], mode: mode });
    // Buried/suspended cards revisited via prev/next must not be gradeable.
    var self = this;
    (cardIds || []).forEach(function (cid) { self._answeredCardIds[cid] = 1; });
    this._navFuture = [];
    this.toast("操作已生效");
    if (this.tab === "study") this.loadQueue();
    this.render();
  };

  KotiyaAnkiApp.prototype.setCardFlag = function (cardId, flag) {
    if (!this._guardEdit()) return;
    this.backend.call("set_flag", { cardIds: [cardId], flag: flag });
    this.toast("旗标已更新");
    if (this.tab === "study") this.renderStudy();
    else this.render();
  };

  KotiyaAnkiApp.prototype.toggleMark = function (noteId) {
    if (!this._guardEdit()) return;
    var note = this.backend.call("get_note", { nid: noteId });
    var tags = note.tags || [];
    var idx = tags.indexOf("marked");
    if (idx >= 0) tags.splice(idx, 1);
    else tags.push("marked");
    note.tags = tags;
    this.backend.call("update_notes", { notes: [note], skipUndoEntry: false });
    this.toast(idx >= 0 ? "已取消标记" : "已标记笔记");
    this.render();
  };

  // ---------- Render Shell (Official Anki Desktop Layout) ----------
  KotiyaAnkiApp.prototype.render = function () {
    if (!this.backend) return;
    this.mount.innerHTML = "";
    var rootEl = document.createElement("div");
    rootEl.className = "ka-root" +
      (document.body.classList.contains("ka-anki-fs") ? " ka-fs-active" : "");
    rootEl.id = "kotiyaAnkiRoot";

    rootEl.appendChild(this._buildMenubar());
    rootEl.appendChild(this._buildToolbar());
    if (this._tabReadOnly) {
      var selfRO = this;
      var roBar = document.createElement("div");
      roBar.className = "ka-readonly-bar";
      roBar.innerHTML = "<span>学习区已在另一个标签页打开，本页只读，避免两边互相覆盖。</span>";
      var takeBtn = document.createElement("button");
      takeBtn.type = "button";
      takeBtn.className = "ka-btn sm primary";
      takeBtn.textContent = "在本页接管";
      takeBtn.onclick = function () { selfRO._takeOverTab(); };
      roBar.appendChild(takeBtn);
      rootEl.appendChild(roBar);
    }

    var shell = document.createElement("div");
    shell.className = "ka-shell";

    var main = document.createElement("div");
    main.className = "ka-main" + (this.tab === "study" ? " ka-main-study" : "");
    main.id = "kaMain";

    shell.appendChild(main);
    rootEl.appendChild(shell);
    this.mount.appendChild(rootEl);

    try {
      if (this.tab === "decks") this._renderDecks(main, shell);
      else if (this.tab === "overview") this._renderDeckOverview(main, shell);
      else if (this.tab === "study") this._renderStudyView(main);
      else if (this.tab === "add") this._renderAddNote(main);
      else if (this.tab === "browse") this._renderBrowser(main);
      else if (this.tab === "stats") this._renderStats(main);
      else if (this.tab === "addons") this._renderAddons(main);
      else if (this.tab === "more") this._renderMore(main);
    } catch (err) {
      var self = this;
      main.innerHTML = "";
      var errCard = document.createElement("div");
      errCard.className = "ka-card";
      errCard.style.margin = "24px";
      errCard.innerHTML = "<h3>这一页显示出错</h3><p style=\"color:var(--ka-muted)\">" +
        escHtml(err && err.message ? err.message : String(err)) + "</p>";
      var backBtn = document.createElement("button");
      backBtn.className = "ka-btn primary";
      backBtn.textContent = "返回牌组列表";
      backBtn.onclick = function () {
        self.tab = "decks";
        self.cur = null;
        self.queue = [];
        self.render();
      };
      errCard.appendChild(backBtn);
      main.appendChild(errCard);
    }
  };

  KotiyaAnkiApp.prototype.renderTopAndNav = function () {
    this.render();
  };

  KotiyaAnkiApp.prototype.renderStudy = function () {
    var main = document.getElementById("kaMain");
    if (!main) return this.render();
    main.className = "ka-main ka-main-study";
    main.innerHTML = "";
    this._renderStudyView(main);
  };

  KotiyaAnkiApp.prototype._isFullscreenActive = function () {
    if (document.body && (document.body.classList.contains("study-fs") || document.body.classList.contains("ka-anki-fs"))) return true;
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) return true;
    var rootEl = this.mount && this.mount.querySelector(".ka-root");
    return !!(rootEl && rootEl.classList.contains("ka-fs-active"));
  };

  KotiyaAnkiApp.prototype._syncHostControls = function () {
    var rootEl = this.mount && this.mount.querySelector(".ka-root");
    if (!rootEl) return;
    var themeBtn = rootEl.querySelector("#kaThemeBtn");
    if (themeBtn) {
      if (isEmbeddedInMainSite()) {
        var dark = isDarkTheme();
        themeBtn.textContent = dark ? "🌙 深色" : "☀ 浅色";
        themeBtn.title = "跟随并切换主站深浅色主题";
      } else {
        themeBtn.textContent = this.prefs.theme === "dark" ? "🌙 深色" : this.prefs.theme === "light" ? "☀ 浅色" : "◐ 系统";
        themeBtn.title = "切换浅色/深色/跟随系统";
      }
    }
    var fsBtn = rootEl.querySelector("#kaFsBtn");
    if (fsBtn) {
      var active = this._isFullscreenActive();
      fsBtn.textContent = active ? "✕ 退出全屏" : "⛶ 全屏";
      fsBtn.title = active ? "退出全屏" : "全屏学习";
      fsBtn.classList.toggle("active", active);
    }
    // Keep reviewer card nightMode class synced with active theme
    var darkNow = isDarkTheme(this.prefs.theme);
    rootEl.querySelectorAll(".ka-card-scope, .ka-card-scope > .card").forEach(function (el) {
      el.classList.toggle("nightMode", darkNow);
      el.classList.toggle("night_mode", darkNow);
    });
  };

  KotiyaAnkiApp.prototype._toggleFullscreen = function () {
    var self = this;
    var rootEl = this.mount && this.mount.querySelector(".ka-root");
    var hostFsBtn = isEmbeddedInMainSite() ? document.getElementById("studyFsBtn") : null;
    if (hostFsBtn) {
      // If fallback mode was somehow active, clean it up first.
      if (rootEl) rootEl.classList.remove("ka-fs-active");
      document.body.classList.remove("ka-anki-fs");
      var wasActive = this._isFullscreenActive();
      hostFsBtn.click();
      // Safety net: if the host button failed to activate fullscreen in a restricted WebView,
      // fall back to in-app fixed-viewport fullscreen so the user is never stuck.
      setTimeout(function () {
        if (!wasActive && !self._isFullscreenActive() && rootEl) {
          rootEl.classList.add("ka-fs-active");
          document.body.classList.add("ka-anki-fs");
        }
        self._syncHostControls();
      }, 180);
      return;
    }
    if (!rootEl) return;
    var next = !rootEl.classList.contains("ka-fs-active");
    rootEl.classList.toggle("ka-fs-active", next);
    document.body.classList.toggle("ka-anki-fs", next);
    this._syncHostControls();
  };

  KotiyaAnkiApp.prototype._installHostObservers = function () {
    var self = this;
    if (this._hostObserversInstalled) return;
    this._hostObserversInstalled = true;

    if (typeof MutationObserver === "function") {
      try {
        var htmlObs = new MutationObserver(function () {
          if (isEmbeddedInMainSite()) {
            document.documentElement.removeAttribute("data-ka-theme");
          }
          self._syncHostControls();
        });
        htmlObs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-style", "data-ka-theme"] });
      } catch (_) {}

      try {
        var bodyObs = new MutationObserver(function () {
          self._syncHostControls();
        });
        bodyObs.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      } catch (_) {}
    }

    var onFsChange = function () { self._syncHostControls(); };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && document.body.classList.contains("ka-anki-fs")) {
        var rootEl = self.mount && self.mount.querySelector(".ka-root");
        if (rootEl) rootEl.classList.remove("ka-fs-active");
        document.body.classList.remove("ka-anki-fs");
        self._syncHostControls();
      }
    });
  };

  KotiyaAnkiApp.prototype._buildMenubar = function () {
    var self = this;
    var bar = document.createElement("div");
    bar.className = "ka-menubar";

    var left = document.createElement("div");
    left.className = "ka-menubar-group";

    var brand = document.createElement("span");
    brand.className = "ka-brand-tag";
    brand.textContent = "Anki";
    left.appendChild(brand);

    // Narrow screens: import/export/addons/tools collapse into one
    // "菜单" dropdown so the menubar stays a single row.
    var overflowWrap = document.createElement("div");
    overflowWrap.className = "ka-menu-overflow";
    var moreMenuBtn = document.createElement("button");
    moreMenuBtn.type = "button";
    moreMenuBtn.className = "ka-menu-item ka-menu-more-btn";
    moreMenuBtn.textContent = "☰ 菜单";
    moreMenuBtn.setAttribute("aria-haspopup", "true");
    moreMenuBtn.setAttribute("aria-expanded", "false");
    var overflowItems = document.createElement("div");
    overflowItems.className = "ka-menu-overflow-items";
    moreMenuBtn.onclick = function (e) {
      e.stopPropagation();
      var open = overflowWrap.classList.toggle("open");
      moreMenuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    };
    overflowItems.addEventListener("click", function () {
      overflowWrap.classList.remove("open");
      moreMenuBtn.setAttribute("aria-expanded", "false");
    });
    /* .341 单例监听：旧版每次 render 新增一个 document 监听且永不移除（真泄漏） */
    if (!this._menuDocClickInstalled) {
      this._menuDocClickInstalled = true;
      var selfMenu = this;
      document.addEventListener("click", function (e) {
        var w = selfMenu.mount && selfMenu.mount.querySelector(".ka-menu-overflow");
        if (w && !w.contains(e.target)) w.classList.remove("open");
      });
    }
    overflowWrap.appendChild(moreMenuBtn);
    overflowWrap.appendChild(overflowItems);
    left.appendChild(overflowWrap);

    var impLabel = document.createElement("label");
    impLabel.className = "ka-menu-item";
    impLabel.innerHTML = '导入<input type="file" accept=".apkg,.colpkg,.txt,.csv,.tsv" hidden>';
    impLabel.querySelector("input").onchange = function (e) {
      var f = e.target.files[0];
      if (f) self.handlePackageImport(f);
      e.target.value = "";
    };
    overflowItems.appendChild(impLabel);

    var expBtn = document.createElement("button");
    expBtn.type = "button";
    expBtn.className = "ka-menu-item";
    expBtn.textContent = "导出";
    expBtn.onclick = function () { self.openExportModal(); };
    overflowItems.appendChild(expBtn);

    var addonBtn = document.createElement("button");
    addonBtn.type = "button";
    addonBtn.className = "ka-menu-item" + (this.tab === "addons" ? " active" : "");
    addonBtn.textContent = "插件";
    addonBtn.onclick = function () { self.tab = "addons"; self.render(); };
    overflowItems.appendChild(addonBtn);

    var optBtn = document.createElement("button");
    optBtn.type = "button";
    optBtn.className = "ka-menu-item" + (this.tab === "more" ? " active" : "");
    optBtn.textContent = "工具与偏好";
    optBtn.onclick = function () { self.tab = "more"; self.render(); };
    overflowItems.appendChild(optBtn);

    if (this.toolsMenuActions.length) {
      var toolsBtn = document.createElement("button");
      toolsBtn.type = "button";
      toolsBtn.className = "ka-menu-item";
      toolsBtn.textContent = "插件菜单 (" + this.toolsMenuActions.length + ")";
      toolsBtn.onclick = function () { self._openToolsMenuModal(); };
      overflowItems.appendChild(toolsBtn);
    }

    var right = document.createElement("div");
    right.className = "ka-menubar-group";

    var undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "ka-menu-item";
    undoBtn.textContent = "↩ 撤销";
    undoBtn.onclick = function () { self.undo(); };
    right.appendChild(undoBtn);

    var hasHostFsBtn = isEmbeddedInMainSite() && !!document.getElementById("studyFsBtn");
    if (!hasHostFsBtn) {
      var fsBtn = document.createElement("button");
      fsBtn.type = "button";
      fsBtn.id = "kaFsBtn";
      var fsActive = this._isFullscreenActive();
      fsBtn.className = "ka-menu-item" + (fsActive ? " active" : "");
      fsBtn.title = fsActive ? "退出全屏" : "全屏学习";
      fsBtn.textContent = fsActive ? "✕ 退出全屏" : "⛶ 全屏";
      fsBtn.onclick = function () { self._toggleFullscreen(); };
      right.appendChild(fsBtn);
    }

    var themeBtn = document.createElement("button");
    themeBtn.type = "button";
    themeBtn.id = "kaThemeBtn";
    themeBtn.className = "ka-menu-item";
    if (isEmbeddedInMainSite()) {
      var isDark = isDarkTheme();
      themeBtn.title = "跟随并切换主站深浅色主题";
      themeBtn.textContent = isDark ? "🌙 深色" : "☀ 浅色";
      themeBtn.onclick = function () {
        var hostBtn = document.getElementById("themeBtn");
        if (hostBtn) {
          hostBtn.click();
        } else {
          var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
          document.documentElement.setAttribute("data-theme", next);
          self._syncHostControls();
        }
      };
    } else {
      themeBtn.title = "切换浅色/深色/跟随系统";
      themeBtn.textContent = this.prefs.theme === "dark" ? "🌙 深色" : this.prefs.theme === "light" ? "☀ 浅色" : "◐ 系统";
      themeBtn.onclick = function () {
        var order = ["auto", "light", "dark"];
        self.prefs.theme = order[(order.indexOf(self.prefs.theme) + 1) % 3];
        savePrefs(self.prefs);
        applyTheme(self.prefs.theme);
        self.toast("主题：" + ({ auto: "跟随系统", light: "浅色", dark: "深色" }[self.prefs.theme]));
        self.render();
      };
    }
    right.appendChild(themeBtn);

    bar.appendChild(left);
    bar.appendChild(right);
    return bar;
  };

  KotiyaAnkiApp.prototype._buildToolbar = function () {
    var self = this;
    var bar = document.createElement("nav");
    bar.className = "ka-toolbar";
    var items = [
      { id: "decks", label: "牌组", active: this.tab === "decks" || this.tab === "overview" || this.tab === "study" },
      { id: "add", label: "添加", active: this.tab === "add" },
      { id: "browse", label: "浏览", active: this.tab === "browse" },
      { id: "stats", label: "统计", active: this.tab === "stats" },
      { id: "sync", label: "同步", active: false }
    ];
    items.forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ka-tab-btn" + (it.active ? " active" : "");
      b.textContent = it.label;
      b.onclick = function () {
        if (it.id === "sync") {
          self.openCloudSyncModal();
          return;
        }
        self.tab = it.id;
        if (it.id === "browse" && !self.browserIds.length) self.runSearch();
        self.render();
      };
      bar.appendChild(b);
    });
    return bar;
  };

  // ---------- Decks View (Official Anki Desktop Table + Bottom Bar) ----------
  KotiyaAnkiApp.prototype._findDeckNode = function (node, deckId) {
    if (!node) return null;
    if (node.deckId === deckId) return node;
    var ch = node.children || [];
    for (var i = 0; i < ch.length; i++) {
      var found = this._findDeckNode(ch[i], deckId);
      if (found) return found;
    }
    return null;
  };

  KotiyaAnkiApp.prototype._renderDecks = function (host, shell) {
    var self = this;
    var page = document.createElement("div");
    page.className = "ka-deck-page";

    var table = document.createElement("div");
    table.className = "ka-deck-table";

    var thead = document.createElement("div");
    thead.className = "ka-deck-thead";
    thead.innerHTML = '<span>牌组</span><span>新</span><span>学</span><span>复</span><span></span>';
    table.appendChild(thead);

    var tree = this.backend.call("deck_tree", { now: Math.floor(Date.now() / 1000) });

    function renderNode(node, depth) {
      if (node.level > 0) {
        var row = document.createElement("div");
        row.className = "ka-deck-row" + (node.deckId === self.currentDeckId ? " current" : "");

        var nameCell = document.createElement("div");
        nameCell.className = "ka-deck-name-cell";
        nameCell.style.paddingLeft = Math.max(0, (depth - 1) * 18) + "px";

        if (node.children && node.children.length) {
          var tog = document.createElement("button");
          tog.type = "button";
          tog.className = "ka-deck-toggle";
          tog.textContent = node.collapsed ? "+" : "−";
          tog.title = node.collapsed ? "展开子牌组" : "折叠子牌组";
          tog.onclick = function (ev) {
            ev.stopPropagation();
            self.backend.call("set_deck_collapsed", { did: node.deckId, collapsed: !node.collapsed, scope: 0 });
            self.render();
          };
          nameCell.appendChild(tog);
        } else {
          var sp = document.createElement("span");
          sp.className = "ka-deck-spacer";
          nameCell.appendChild(sp);
        }

        var nm = document.createElement("div");
        nm.className = "ka-deck-name";
        nm.textContent = (node.filtered ? "🔎 " : "") + node.name;
        nameCell.appendChild(nm);
        row.appendChild(nameCell);

        var cNew = document.createElement("span");
        cNew.className = "ka-deck-num " + (node.newCount > 0 ? "ka-c-new" : "zero");
        cNew.textContent = node.newCount;
        row.appendChild(cNew);

        var cLrn = document.createElement("span");
        cLrn.className = "ka-deck-num " + (node.learnCount > 0 ? "ka-c-lrn" : "zero");
        cLrn.textContent = node.learnCount;
        row.appendChild(cLrn);

        var cRev = document.createElement("span");
        cRev.className = "ka-deck-num " + (node.reviewCount > 0 ? "ka-c-rev" : "zero");
        cRev.textContent = node.reviewCount;
        row.appendChild(cRev);

        var actWrap = document.createElement("div");
        actWrap.className = "ka-deck-actions";

        if (node.deckId !== 1) {
          var moveBtn = document.createElement("button");
          moveBtn.type = "button";
          moveBtn.className = "ka-icon-btn ka-deck-action-btn";
          moveBtn.title = "移动到文件夹";
          moveBtn.setAttribute("aria-label", "移动到文件夹");
          moveBtn.textContent = "📁";
          moveBtn.onclick = function (ev) {
            ev.stopPropagation();
            self._openMoveDeckModal(node);
          };
          actWrap.appendChild(moveBtn);
        }

        {
          var delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "ka-icon-btn ka-deck-action-btn danger";
          delBtn.title = "删除牌组";
          delBtn.setAttribute("aria-label", "删除牌组");
          delBtn.textContent = "🗑";
          delBtn.onclick = function (ev) {
            ev.stopPropagation();
            self._openConfirmDeleteDeckModal(node);
          };
          actWrap.appendChild(delBtn);
        }

        var optBtn = document.createElement("button");
        optBtn.type = "button";
        optBtn.className = "ka-icon-btn ka-deck-action-btn ka-deck-gear";
        optBtn.title = "牌组操作";
        optBtn.setAttribute("aria-label", "牌组操作");
        optBtn.textContent = "⚙";
        optBtn.onclick = function (ev) {
          ev.stopPropagation();
          self._openDeckActionsModal(node);
        };
        actWrap.appendChild(optBtn);
        row.appendChild(actWrap);

        row.onclick = function () { self.openDeckOverview(node.deckId, node.name); };
        table.appendChild(row);
      }
      if (!node.collapsed && node.children) {
        for (var i = 0; i < node.children.length; i++) {
          renderNode(node.children[i], depth + 1);
        }
      }
    }

    renderNode(tree, 0);
    page.appendChild(table);

    var todayLine = document.createElement("div");
    todayLine.className = "ka-studied-today";
    try {
      todayLine.textContent = this.backend.call("studied_today") || "今天还没开始复习";
    } catch (_) {
      todayLine.textContent = "";
    }
    page.appendChild(todayLine);
    host.appendChild(page);

    // Classic Anki Desktop Bottom Bar
    var bottom = document.createElement("div");
    bottom.className = "ka-bottom-bar";
    bottom.innerHTML =
      '<label class="ka-btn" style="cursor:pointer">导入文件<input type="file" id="kaQuickImport" accept=".apkg,.colpkg,.txt,.csv,.tsv" hidden></label>' +
      '<button type="button" class="ka-btn" id="kaNewDeckBtn">创建牌组</button>' +
      '<button type="button" class="ka-btn" id="kaFilteredBtn">筛选牌组</button>' +
      '<button type="button" class="ka-btn" id="kaBottomExportBtn">导出备份</button>';
    bottom.querySelector("#kaNewDeckBtn").onclick = function () {
      var name = window.prompt("新建牌组名称（支持 父::子 层级）：");
      if (!name || !name.trim()) return;
      try {
        self.getOrCreateDeck(name.trim());
        self.vfs.flush().catch(function () {});
        self.render();
      } catch (err) {
        self.toast("创建牌组失败：" + (err && err.message ? err.message : String(err)));
      }
    };
    bottom.querySelector("#kaFilteredBtn").onclick = function () { self._openFilteredDeckModal(); };
    bottom.querySelector("#kaBottomExportBtn").onclick = function () { self.exportColpkg(); };
    bottom.querySelector("#kaQuickImport").onchange = function (e) {
      var f = e.target.files[0];
      if (f) self.handlePackageImport(f);
      e.target.value = "";
    };
    if (shell) shell.appendChild(bottom);
  };

  // ---------- Deck Overview View (Official Anki Desktop Pre-Study Screen) ----------
  KotiyaAnkiApp.prototype._renderDeckOverview = function (host, shell) {
    var self = this;
    var tree = this.backend.call("deck_tree", { now: Math.floor(Date.now() / 1000) });
    var node = this._findDeckNode(tree, this.currentDeckId);
    var deckName = (node && node.name) || this.currentDeckName || "默认";
    var newCount = node ? node.newCount : 0;
    var learnCount = node ? node.learnCount : 0;
    var reviewCount = node ? node.reviewCount : 0;
    var totalDue = newCount + learnCount + reviewCount;

    var wrap = document.createElement("div");
    wrap.className = "ka-overview-wrap";

    var title = document.createElement("h2");
    title.className = "ka-overview-title";
    title.textContent = deckName;
    wrap.appendChild(title);

    if (totalDue > 0) {
      var box = document.createElement("div");
      box.className = "ka-overview-box";
      box.innerHTML =
        '<div class="ka-overview-stats">' +
        '<span>新卡片：</span><span class="num ka-c-new">' + newCount + '</span>' +
        '<span>学习中：</span><span class="num ka-c-lrn">' + learnCount + '</span>' +
        '<span>待复习：</span><span class="num ka-c-rev">' + reviewCount + '</span>' +
        '</div>' +
        '<div><button type="button" class="ka-btn primary ka-study-now-btn" id="kaStudyNowBtn">现在学习</button></div>';
      box.querySelector("#kaStudyNowBtn").onclick = function () {
        self.selectDeckAndStudy(self.currentDeckId, deckName);
      };
      wrap.appendChild(box);
    } else {
      var done = document.createElement("div");
      done.className = "ka-card";
      done.innerHTML =
        '<h3>恭喜！你已完成当前牌组今天的学习。</h3>' +
        '<p style="color:var(--ka-muted);font-size:13px;margin:8px 0 14px">如果想继续复习，可以点击下方「自定义学习」增加新卡或提前复习。</p>' +
        '<div class="ka-row" style="justify-content:center">' +
        '<button type="button" class="ka-btn primary" id="kaOvCustomBtn">自定义学习</button>' +
        '<button type="button" class="ka-btn" id="kaOvBackBtn">返回牌组</button>' +
        '</div>';
      done.querySelector("#kaOvCustomBtn").onclick = function () { self._openCustomStudyModal(self.currentDeckId, deckName); };
      done.querySelector("#kaOvBackBtn").onclick = function () { self.tab = "decks"; self.render(); };
      wrap.appendChild(done);
    }

    host.appendChild(wrap);

    var bottom = document.createElement("div");
    bottom.className = "ka-bottom-bar";
    bottom.innerHTML =
      '<button type="button" class="ka-btn" id="kaOvCustomBarBtn">自定义学习</button>' +
      '<button type="button" class="ka-btn" id="kaOvOptionsBarBtn">选项</button>' +
      '<button type="button" class="ka-btn" id="kaOvRenameBarBtn">重命名</button>' +
      '<button type="button" class="ka-btn" id="kaOvDecksBarBtn">返回牌组</button>';
    bottom.querySelector("#kaOvCustomBarBtn").onclick = function () { self._openCustomStudyModal(self.currentDeckId, deckName); };
    bottom.querySelector("#kaOvOptionsBarBtn").onclick = function () { self.tab = "more"; self.render(); };
    bottom.querySelector("#kaOvRenameBarBtn").onclick = function () {
      var n = window.prompt("新名称：", deckName);
      if (n && n.trim()) {
        try {
          self._renameDeckKeepParent(self.currentDeckId, n);
          self.vfs.flush().catch(function () {});
          self.render();
        } catch (err) {
          self.toast("重命名失败：" + (err && err.message ? err.message : String(err)));
        }
      }
    };
    bottom.querySelector("#kaOvDecksBarBtn").onclick = function () { self.tab = "decks"; self.render(); };
    if (shell) shell.appendChild(bottom);
  };

  KotiyaAnkiApp.prototype._renameDeckKeepParent = function (deckId, input) {
    if (!this._guardEdit()) return null;
    var name = String(input || "").trim();
    if (!name) return null;
    var fullName = name;
    try {
      var all = this.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || [];
      var cur = all.find(function (d) { return d.id === deckId; });
      if (cur && cur.name && name.indexOf("::") < 0) {
        var cut = cur.name.lastIndexOf("::");
        fullName = (cut >= 0 ? cur.name.slice(0, cut + 2) : "") + name;
      }
    } catch (_) {}
    this.backend.call("rename_deck", { deckId: deckId, newName: fullName });
    if (this.currentDeckId === deckId) {
      this.currentDeckName = fullName.split("::").pop();
    }
    return fullName;
  };

  KotiyaAnkiApp.prototype._openMoveDeckModal = function (node) {
    var self = this;
    var allDecks = [];
    try {
      allDecks = this.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: false }) || [];
    } catch (_) {}
    var curDeckObj = allDecks.find(function (d) { return d.id === node.deckId; });
    var fullName = (curDeckObj && curDeckObj.name) || node.fullName || node.name;
    var shortName = fullName.split("::").pop();
    var currentParent = fullName.indexOf("::") >= 0 ? fullName.slice(0, fullName.lastIndexOf("::")) : "";
    var candidates = allDecks.filter(function (d) {
      if (d.id === node.deckId) return false;
      if (d.name.indexOf(fullName + "::") === 0) return false;
      return true;
    });

    this._openModal("📁 移动到文件夹 · " + shortName, function (body, close) {
      var form = document.createElement("div");
      form.className = "ka-export-form";

      var selField = document.createElement("div");
      selField.className = "ka-export-field";
      var selLbl = document.createElement("div");
      selLbl.className = "ka-export-label";
      selLbl.textContent = "选择目标文件夹（上级牌组）";
      var sel = document.createElement("select");
      sel.className = "ka-export-select";
      sel.id = "kaMoveParentSelect";
      var topOpt = document.createElement("option");
      topOpt.value = "";
      topOpt.textContent = "（顶级牌组 · 移出文件夹）";
      sel.appendChild(topOpt);
      candidates.forEach(function (d) {
        var opt = document.createElement("option");
        opt.value = d.name;
        opt.textContent = d.name;
        sel.appendChild(opt);
      });
      sel.value = currentParent;
      selField.appendChild(selLbl);
      selField.appendChild(sel);
      form.appendChild(selField);

      var newField = document.createElement("div");
      newField.className = "ka-export-field";
      var newLbl = document.createElement("div");
      newLbl.className = "ka-export-label";
      newLbl.textContent = "或新建文件夹名称（填了此项优先）";
      var inp = document.createElement("input");
      inp.type = "text";
      inp.className = "ka-input";
      inp.id = "kaMoveNewFolder";
      inp.placeholder = "例如：高考日语 或 词汇::高频";
      newField.appendChild(newLbl);
      newField.appendChild(inp);
      form.appendChild(newField);

      var preview = document.createElement("div");
      preview.className = "ka-move-preview";
      function computeTarget() {
        var rawNew = inp.value.trim().replace(/^:+|:+$/g, "");
        var parent = rawNew || sel.value;
        return parent ? (parent + "::" + shortName) : shortName;
      }
      function updatePreview() {
        var target = computeTarget();
        preview.innerHTML = "目标位置：<b>" + escHtml(target) + "</b>";
      }
      sel.onchange = updatePreview;
      inp.oninput = updatePreview;
      updatePreview();
      form.appendChild(preview);

      var row = document.createElement("div");
      row.className = "ka-row";
      row.style.justifyContent = "flex-end";
      var cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "ka-btn";
      cancelBtn.textContent = "取消";
      cancelBtn.onclick = close;
      var okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "ka-btn primary";
      okBtn.id = "kaMoveConfirmBtn";
      okBtn.textContent = "确认移动";
      okBtn.onclick = function () {
        var target = computeTarget();
        if (target === fullName) { close(); return; }
        try {
          self.backend.call("rename_deck", { deckId: node.deckId, newName: target });
          if (self.currentDeckId === node.deckId) self.currentDeckName = target;
          self.vfs.flush().catch(function () {});
          self.toast("已移动到：" + target);
          close();
          self.render();
        } catch (err) {
          self.toast("移动失败：" + (err && err.message ? err.message : String(err)));
        }
      };
      row.appendChild(cancelBtn);
      row.appendChild(okBtn);
      form.appendChild(row);
      body.appendChild(form);
    });
  };

  KotiyaAnkiApp.prototype._openConfirmDeleteDeckModal = function (node) {
    if (!this._guardEdit()) return;
    var self = this;
    var cardCount = 0;
    var countFailed = false;
    try {
      var allDecks = this.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || [];
      var cur = allDecks.find(function (d) { return d.id === node.deckId; });
      var fullName = (cur && cur.name) || node.name;
      var cids = this.backend.call("search_cards", { search: '"deck:' + fullName.replace(/"/g, '\\"') + '"', order: { none: {} } }) || [];
      cardCount = cids.length;
    } catch (_) { countFailed = true; }

    var isDefault = node.deckId === 1;
    this._openModal(isDefault ? "🗑 清空牌组" : "🗑 确认删除牌组", function (body, close) {
      var warn = document.createElement("div");
      warn.className = "ka-sync-warn";
      warn.innerHTML = isDefault
        ? (countFailed
            ? '卡片数量统计失败，为避免误删，已禁止清空。请刷新后重试。'
            : '系统默认牌组不能删除，但可以清空里面全部 <b>' + cardCount + '</b> 张卡片。注意：同一笔记在其他牌组的卡片也会一并删除。确定清空吗？此操作无法撤销。')
        : '确定要删除牌组 <b>' + escHtml(node.name) + '</b>' +
          (countFailed ? '（卡片数量统计失败，数量未知）' : (cardCount > 0 ? '（含 <b>' + cardCount + '</b> 张卡片及其子牌组）' : '')) +
          ' 吗？此操作无法撤销。';
      body.appendChild(warn);

      var row = document.createElement("div");
      row.className = "ka-row";
      row.style.justifyContent = "flex-end";
      var cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "ka-btn";
      cancelBtn.textContent = "取消";
      cancelBtn.onclick = close;
      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "ka-btn danger";
      delBtn.id = "kaConfirmDeleteDeckBtn";
      delBtn.textContent = isDefault ? "确认清空" : "确认删除";
      if (isDefault && countFailed) delBtn.disabled = true;
      delBtn.onclick = function () {
        try {
          if (isDefault) {
            var allDecks2 = self.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || [];
            var cur2 = allDecks2.find(function (d) { return d.id === 1; });
            var fullName2 = (cur2 && cur2.name) || node.name;
            var cids2 = self.backend.call("search_cards", { search: '"deck:' + fullName2.replace(/"/g, '\\"') + '"', order: { none: {} } }) || [];
            var nids = [];
            cids2.forEach(function (cid) {
              var c = self.backend.call("get_card", { cid: cid });
              if (c && nids.indexOf(c.noteId) < 0) nids.push(c.noteId);
            });
            if (nids.length) self.backend.call("remove_notes", { noteIds: nids, cardIds: [] });
            self._resetNavState();
            self.cur = null;
            self.queue = [];
            self.vfs.flush().catch(function () {});
            self.toast("已清空牌组「" + node.name + "」");
            close();
            self.render();
            return;
          }
          self.backend.call("remove_decks", { dids: [node.deckId] });
          self._resetNavState();
          self.cur = null;
          self.queue = [];
          try {
            var remain = self.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || [];
            if (!remain.some(function (d) { return d.id === self.currentDeckId; })) {
              self.currentDeckId = remain.length ? remain[0].id : 1;
              self.currentDeckName = remain.length ? remain[0].name.split("::").pop() : "默认";
            }
          } catch (_) {
            self.currentDeckId = 1;
            self.currentDeckName = "默认";
          }
          self.vfs.flush().catch(function () {});
          self.toast("已删除牌组「" + node.name + "」");
          close();
          self.render();
        } catch (err) {
          self.toast("删除失败：" + (err && err.message ? err.message : String(err)));
        }
      };
      row.appendChild(cancelBtn);
      row.appendChild(delBtn);
      body.appendChild(row);
    });
  };

  KotiyaAnkiApp.prototype._openDeckActionsModal = function (node) {
    var self = this;
    this._openModal("牌组操作 · " + node.name, function (body, close) {
      var btns = [
        ["开始学习", function () { close(); self.selectDeckAndStudy(node.deckId, node.name); }],
        ["牌组概览", function () { close(); self.openDeckOverview(node.deckId, node.name); }],
        ["自定义学习 (Custom Study)", function () { close(); self._openCustomStudyModal(node.deckId, node.name); }],
        ["牌组选项 (FSRS / 每日上限)", function () { close(); self.currentDeckId = node.deckId; self.currentDeckName = node.name; self.tab = "more"; self.render(); }],
        ["重命名牌组", function () {
          var n = window.prompt("新名称：", node.name);
          if (n && n.trim()) {
            try {
              self._renameDeckKeepParent(node.deckId, n);
              self.vfs.flush().catch(function () {});
              close();
              self.render();
            } catch (err) {
              self.toast("重命名失败：" + (err && err.message ? err.message : String(err)));
            }
          }
        }],
        ["导出此牌组 (.apkg)", function () {
          close();
          self.exportApkg(node.deckId, node.name);
        }]
      ];
      if (node.deckId !== 1) {
        btns.splice(4, 0, ["📁 移动到文件夹…", function () {
          close();
          self._openMoveDeckModal(node);
        }]);
      }
      if (node.filtered) {
        btns.push(["重建筛选牌组", function () { self.backend.call("rebuild_filtered_deck", { did: node.deckId }); close(); self.render(); }]);
        btns.push(["清空筛选牌组", function () { self.backend.call("empty_filtered_deck", { did: node.deckId }); close(); self.render(); }]);
      }
      {
        btns.push([node.deckId === 1 ? "🗑 清空牌组卡片" : "🗑 删除牌组", function () {
          close();
          self._openConfirmDeleteDeckModal(node);
        }]);
      }
      btns.forEach(function (item) {
        var b = document.createElement("button");
        b.className = "ka-btn";
        b.textContent = item[0];
        b.onclick = item[1];
        body.appendChild(b);
      });
    });
  };

  // ---------- Reviewer View (Official Anki Desktop Canvas + Bottom Bar) ----------
  KotiyaAnkiApp.prototype._renderStudyView = function (host) {
    var self = this;
    if (!this.cur && !this.queue.length) this.loadQueue();

    var wrap = document.createElement("div");
    wrap.className = "ka-study-shell";

    var elapsedMin = Math.floor((Date.now() - this.sessionStartAt) / 60000);
    var meta = document.createElement("div");
    meta.className = "ka-study-meta";
    meta.innerHTML =
      '<span style="cursor:pointer" id="kaStudyDeckBack" title="返回牌组概览"><b>' + escHtml(this.currentDeckName) + '</b></span>' +
      '<span class="ka-counts">' +
      '<span class="ka-c-new" title="新卡">' + (this.queueCounts ? this.queueCounts.newCount : 0) + '</span>' +
      '<span class="ka-c-lrn" title="学习中">' + (this.queueCounts ? this.queueCounts.learningCount : 0) + '</span>' +
      '<span class="ka-c-rev" title="待复习">' + (this.queueCounts ? this.queueCounts.reviewCount : 0) + '</span>' +
      '</span>' +
      '<span>⏱ ' + elapsedMin + '/' + (this.prefs.timeboxMins || 30) + '分</span>';
    meta.querySelector("#kaStudyDeckBack").onclick = function () {
      self.openDeckOverview(self.currentDeckId, self.currentDeckName);
    };
    wrap.appendChild(meta);

    if (!this.cur) {
      var doneWrap = document.createElement("div");
      doneWrap.className = "ka-overview-wrap";
      doneWrap.innerHTML =
        '<div class="ka-card">' +
        '<h3>恭喜！你已完成当前牌组今天的学习。</h3>' +
        '<p style="color:var(--ka-muted);font-size:13px;margin:8px 0 14px">可以用「自定义学习」提前复习、增加新卡或复习错题。</p>' +
        '<div class="ka-row" style="justify-content:center">' +
        '<button class="ka-btn primary" id="kaCustomStudyBtn">自定义学习</button>' +
        '<button class="ka-btn" id="kaBackDecksBtn">返回牌组</button>' +
        (self._navHistory.length ? '<button class="ka-btn" id="kaDonePrevBtn">← 上一张</button>' : '') +
        '</div></div>';
      doneWrap.querySelector("#kaCustomStudyBtn").onclick = function () { self._openCustomStudyModal(self.currentDeckId, self.currentDeckName); };
      doneWrap.querySelector("#kaBackDecksBtn").onclick = function () { self.tab = "decks"; self.render(); };
      var donePrev = doneWrap.querySelector("#kaDonePrevBtn");
      if (donePrev) donePrev.onclick = function () { self.goPrevCard(); };
      wrap.appendChild(doneWrap);
      host.appendChild(wrap);
      return;
    }

    var rendered = this.backend.call("render_existing_card", {
      cardId: this.cur.card.id,
      browserMode: false,
      renderContext: 0
    });

    var dark = isDarkTheme(this.prefs.theme);
    var stage = document.createElement("div");
    stage.className = "ka-card-stage";
    var content = document.createElement("div");
    content.className = "card-content ka-card-scope" + (dark ? " nightMode night_mode" : "");

    if (rendered.css) {
      var st = document.createElement("style");
      st.textContent = scopeCardCss(rendered.css, ".ka-card-scope");
      content.appendChild(st);
    }

    var html = this._renderNodesToHtml(this.flipped ? rendered.answerNodes : rendered.questionNodes, !this.flipped);
    var inner = document.createElement("div");
    inner.className = "card" + (dark ? " nightMode night_mode" : "");
    inner.innerHTML = sanitizeCardHtml(html) || "(空白卡片)";
    content.appendChild(inner);
    stage.appendChild(content);

    // Interactive type box binding
    stage.querySelectorAll(".ka-type-box").forEach(function (typeBox) {
      typeBox.onclick = function (e) { e.stopPropagation(); };
      typeBox.oninput = function () { self.typedAnswer = typeBox.value; };
      typeBox.onkeydown = function (e) {
        if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); self.flipCard(); }
      };
    });

    // Sound buttons inside card
    stage.querySelectorAll(".ka-sound-btn").forEach(function (btn) {
      btn.onclick = function (e) {
        e.stopPropagation();
        self.playMediaFile(btn.getAttribute("data-sound"), btn);
      };
    });

    // Image occlusion overlay boxes if stored on card customData or note
    this._attachIoMasksIfAny(stage, this.cur.card.noteId);

    // Flip on tap + swipe gesture
    var ptr = null;
    stage.addEventListener("pointerdown", function (e) {
      if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) { ptr = null; return; }
      if (e.target.closest("button,a,input,summary,details,.ka-io-box")) { ptr = null; return; }
      ptr = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    stage.addEventListener("pointercancel", function () { ptr = null; });
    stage.addEventListener("pointerup", function (e) {
      if (ptr && e.pointerId === ptr.id && self.prefs.swipeScore && self.flipped) {
        var dx = e.clientX - ptr.x;
        var dy = e.clientY - ptr.y;
        ptr = null;
        var sel = window.getSelection && String(window.getSelection() || "");
        if (sel) return;
        if (Math.abs(dx) > 85 && Math.abs(dx) > Math.abs(dy) * 1.6) {
          self.answer(dx > 0 ? 3 : 1);
          return;
        }
      }
      ptr = null;
    });
    stage.onclick = function (e) {
      if (e.target.closest("button,a,input,summary,details,.ka-io-box")) return;
      var sel2 = window.getSelection && String(window.getSelection() || "");
      if (sel2) return;
      if (!self.flipped) self.flipCard();
    };
    wrap.appendChild(stage);

    // Collapsible Secondary Panel (toggled by bottom-right「更多 ▾」)
    var cardId = this.cur.card.id;
    var noteId = this.cur.card.noteId;
    var moreOpen = !!(this._reviewerMoreOpen || this.prefs.showWhiteboard);
    var morePanel = document.createElement("div");
    morePanel.className = "ka-more-panel";
    morePanel.style.display = moreOpen ? "grid" : "none";

    var actRow = document.createElement("div");
    actRow.className = "ka-row";
    var actions = [
      ["卡片信息", function () { self.openCardInfoModal(cardId); }],
      ["星标/取消", function () { self.toggleMark(noteId); }],
      ["搁置卡片", function () { self.buryOrSuspend([cardId], "BURY_CARD"); }],
      ["暂停卡片", function () { self.buryOrSuspend([cardId], "SUSPEND_CARD"); }],
      ["重设到期日", function () {
        var d = window.prompt("输入天数（如 0=今天，7=7天后，1-5=区间）：", "1");
        if (d) { self.backend.call("set_due_date", { cardIds: [cardId], days: d }); self.loadQueue(); self.render(); }
      }],
      ["重学(遗忘)", function () {
        self.backend.call("schedule_cards_as_new", { cardIds: [cardId], restoreOriginalPosition: true, resetCounts: false });
        self.loadQueue();
        self.render();
      }]
    ];
    actions.forEach(function (a) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ka-btn sm";
      b.textContent = a[0];
      b.onclick = a[1];
      actRow.appendChild(b);
    });
    morePanel.appendChild(actRow);

    // Flags row
    var flagRow = document.createElement("div");
    flagRow.className = "ka-row";
    FLAGS.forEach(function (fl) {
      var fb = document.createElement("button");
      fb.type = "button";
      fb.className = "ka-btn sm";
      fb.innerHTML = '<span class="ka-flag-swatch" style="background:' + fl.color + ';border:1px solid var(--ka-border)"></span>' + (fl.id === 0 ? "清旗" : fl.name);
      fb.onclick = function () { self.setCardFlag(cardId, fl.id); };
      flagRow.appendChild(fb);
    });
    morePanel.appendChild(flagRow);

    // Whiteboard inside「更多」panel
    var wbWrap = document.createElement("div");
    wbWrap.innerHTML =
      '<div class="ka-row" style="margin-bottom:6px;justify-content:space-between">' +
      '<span style="font-size:12px;font-weight:600;color:var(--ka-muted)">白板练字</span>' +
      '<div class="ka-row"><button type="button" class="ka-btn sm" id="kaWbPen">主笔</button><button type="button" class="ka-btn sm" id="kaWbRed">红笔</button><button type="button" class="ka-btn sm" id="kaWbErase">橡皮</button><button type="button" class="ka-btn sm" id="kaWbClear">清空</button></div>' +
      '</div><canvas class="ka-whiteboard" id="kaWbCanvas" width="660" height="200"></canvas>';
    morePanel.appendChild(wbWrap);

    var canvas = wbWrap.querySelector("#kaWbCanvas");
    var ctx = canvas.getContext("2d");
    if (!this._wbByCard) this._wbByCard = {};
    var wbSaved = this._wbByCard[cardId];
    if (wbSaved) {
      var wbImg = new Image();
      wbImg.onload = function () { ctx.drawImage(wbImg, 0, 0); };
      wbImg.src = wbSaved;
    }
    var wbSave = function () {
      try { self._wbByCard[cardId] = canvas.toDataURL(); } catch (_) {}
    };
    // Resolve pen colors lazily: at render time the panel is not yet in
    // the document, so theme vars would not resolve yet.
    function wbPenColor(name, fallback) {
      var v = (getComputedStyle(wbWrap).getPropertyValue(name) || "").trim();
      return v || fallback;
    }
    var penColor = null, penWidth = 3, erasing = false, drawing = false;
    wbWrap.querySelector("#kaWbPen").onclick = function () { erasing = false; penColor = wbPenColor("--ka-accent-text", "#B4532A"); penWidth = 3; };
    wbWrap.querySelector("#kaWbRed").onclick = function () { erasing = false; penColor = wbPenColor("--ka-again", "#B33A2B"); penWidth = 3; };
    wbWrap.querySelector("#kaWbErase").onclick = function () { erasing = true; penWidth = 18; };
    wbWrap.querySelector("#kaWbClear").onclick = function () {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (self._wbByCard) delete self._wbByCard[cardId];
    };
    function canvasPos(ev) {
      var r = canvas.getBoundingClientRect();
      return { x: (ev.clientX - r.left) * (canvas.width / r.width), y: (ev.clientY - r.top) * (canvas.height / r.height) };
    }
    canvas.addEventListener("pointerdown", function (ev) {
      if (!penColor) penColor = wbPenColor("--ka-accent-text", "#B4532A");
      drawing = true;
      try { canvas.setPointerCapture(ev.pointerId); } catch (_) {}
      var p = canvasPos(ev);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (!drawing) return;
      ev.preventDefault();
      var p = canvasPos(ev);
      ctx.globalCompositeOperation = erasing ? "destination-out" : "source-over";
      ctx.strokeStyle = penColor;
      ctx.lineWidth = penWidth;
      ctx.lineCap = "round";
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });
    canvas.addEventListener("pointerup", function () { drawing = false; wbSave(); });
    canvas.addEventListener("pointercancel", function () { drawing = false; wbSave(); });
    wrap.appendChild(morePanel);

    // Classic Official Anki Desktop Bottom Action Bar: Edit | Show Answer or Grades | More ▾
    var revBar = document.createElement("div");
    revBar.className = "ka-reviewer-bar";

    var revLeft = document.createElement("div");
    revLeft.className = "ka-reviewer-left";
    var editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "ka-btn sm";
    editBtn.textContent = "编辑";
    editBtn.title = "编辑当前笔记 (E)";
    editBtn.onclick = function () { self.openEditNoteModal(noteId); };
    revLeft.appendChild(editBtn);

    var revCenter = document.createElement("div");
    revCenter.className = "ka-reviewer-center";
    if (this.cur._readOnly || this._answeredCardIds[this.cur.card.id]) {
      var doneBtn = document.createElement("button");
      doneBtn.type = "button";
      doneBtn.className = "ka-btn primary ka-show-answer-btn";
      doneBtn.textContent = "已评分 · 下一张 →";
      doneBtn.onclick = function () { self.goNextCard(); };
      revCenter.appendChild(doneBtn);
    } else if (!this.flipped) {
      var showBtn = document.createElement("button");
      showBtn.type = "button";
      showBtn.className = "ka-btn primary ka-show-answer-btn";
      showBtn.textContent = "显示答案";
      showBtn.title = "快捷键：空格";
      showBtn.onclick = function () { self.flipCard(); };
      revCenter.appendChild(showBtn);
    } else {
      var grp = document.createElement("div");
      grp.className = "ka-grade-group";
      var btns = this.prefs.twoButtons
        ? [
            { ease: 1, label: "重来", cls: "again", ivl: this.nextLabels[0] || "" },
            { ease: 3, label: "良好", cls: "good", ivl: this.nextLabels[2] || "" }
          ]
        : [
            { ease: 1, label: "重来", cls: "again", ivl: this.nextLabels[0] || "" },
            { ease: 2, label: "困难", cls: "hard", ivl: this.nextLabels[1] || "" },
            { ease: 3, label: "良好", cls: "good", ivl: this.nextLabels[2] || "" },
            { ease: 4, label: "简单", cls: "easy", ivl: this.nextLabels[3] || "" }
          ];
      btns.forEach(function (b) {
        var col = document.createElement("div");
        col.className = "ka-grade-col";
        var ivlEl = document.createElement("span");
        ivlEl.className = "ka-grade-ivl";
        ivlEl.textContent = self.prefs.showIntervalHints && b.ivl ? b.ivl : "";
        var el = document.createElement("button");
        el.type = "button";
        el.className = "ka-btn ka-grade-btn " + b.cls;
        el.textContent = b.label;
        el.onclick = function () { self.answer(b.ease); };
        col.appendChild(ivlEl);
        col.appendChild(el);
        grp.appendChild(col);
      });
      revCenter.appendChild(grp);
    }

    var revRight = document.createElement("div");
    revRight.className = "ka-reviewer-right";
    var moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "ka-btn sm";
    moreBtn.id = "kaReviewerMoreBtn";
    moreBtn.textContent = moreOpen ? "更多 ▴" : "更多 ▾";
    moreBtn.onclick = function () {
      self._reviewerMoreOpen = !(morePanel.style.display !== "none");
      morePanel.style.display = self._reviewerMoreOpen ? "grid" : "none";
      moreBtn.textContent = self._reviewerMoreOpen ? "更多 ▴" : "更多 ▾";
    };
    revRight.appendChild(moreBtn);

    revBar.appendChild(revLeft);
    revBar.appendChild(revCenter);
    revBar.appendChild(revRight);

    // Prev/next merged into the grade bar: one row, no extra height.
    var prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "ka-btn sm ka-nav-btn";
    prevBtn.textContent = "← 上一张";
    prevBtn.title = "上一张（不影响排期）";
    prevBtn.disabled = !this._navHistory.length;
    prevBtn.onclick = function () { self.goPrevCard(); };
    revLeft.insertBefore(prevBtn, revLeft.firstChild);

    var nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "ka-btn sm ka-nav-btn";
    nextBtn.textContent = "下一张 →";
    nextBtn.title = "下一张（跳过不影响排期）";
    nextBtn.onclick = function () { self.goNextCard(); };
    revRight.appendChild(nextBtn);

    var posEl = document.createElement("span");
    posEl.className = "ka-reviewer-pos";
    var dueLeft = this.queueCounts
      ? (this.queueCounts.newCount + this.queueCounts.learningCount + this.queueCounts.reviewCount)
      : Math.max(0, this.queue.length - 1);
    posEl.textContent = "已看 " + (this._navHistory.length + 1) + " · 剩约 " + dueLeft;
    posEl.title = "已看 " + (this._navHistory.length + 1) + " 张 · 今日剩余约 " + dueLeft + " 张 · 跳过不影响排期";
    revBar.appendChild(posEl);
    wrap.appendChild(revBar);

    host.appendChild(wrap);
    activateCardScripts(inner, function (fname) { return self.getMediaUrl(fname); });
  };

  KotiyaAnkiApp.prototype._attachIoMasksIfAny = function (stage, noteId) {
    var self = this;
    try {
      var note = this.backend.call("get_note", { nid: noteId });
      var occField = note.fields.find(function (f) { return f.indexOf("kotiya-io:") >= 0; });
      if (!occField) return;
      var jsonPart = occField.split("kotiya-io:")[1];
      var payload = JSON.parse(jsonPart);
      var imgUrl = this.getMediaUrl(payload.image) || payload.image;
      var box = document.createElement("div");
      box.className = "ka-io-stage";
      var img = document.createElement("img");
      img.src = imgUrl;
      img.style.maxWidth = "100%";
      img.style.display = "block";
      box.appendChild(img);
      (payload.boxes || []).forEach(function (b, idx) {
        var mask = document.createElement("div");
        mask.className = "ka-io-box" + (self.flipped ? " revealed" : "");
        mask.style.left = b.x + "%";
        mask.style.top = b.y + "%";
        mask.style.width = b.w + "%";
        mask.style.height = b.h + "%";
        mask.textContent = "#" + (idx + 1);
        mask.onclick = function (e) {
          e.stopPropagation();
          mask.classList.toggle("revealed");
        };
        box.appendChild(mask);
      });
      stage.querySelector(".card-content").innerHTML = "";
      stage.querySelector(".card-content").appendChild(box);
    } catch (_) {}
  };

  // ---------- Add Note & Image Occlusion ----------
  KotiyaAnkiApp.prototype._renderAddNote = function (host) {
    var self = this;
    var decks = this.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true });
    var nts = this.backend.call("get_notetype_names") || [];
    if (!nts.length) {
      var createdNt = self._ensureBasicNotetype();
      if (createdNt) { self.render(); return; }
      host.innerHTML = '<div class="ka-card"><h3>添加笔记</h3><p style="color:var(--ka-muted)">牌库里还没有笔记类型，自动创建失败。可先导入 .apkg/.colpkg 牌组，或从云端恢复，之后即可添加卡片。</p>' +
        '<div class="ka-row"><button class="ka-btn primary" id="kaNoNtSync">从云端恢复</button></div></div>';
      var syncBtn = host.querySelector("#kaNoNtSync");
      if (syncBtn) syncBtn.onclick = function () { self.openCloudSyncModal(); };
      return;
    }
    if (!this.addNotetypeId || !nts.some(function (x) { return x.id === this.addNotetypeId; }.bind(this))) {
      var defNt = nts.find(function (x) { return x.name === "问答题"; }) || nts[0];
      this.addNotetypeId = defNt.id;
    }
    var ntObj = this.backend.call("get_notetype", { ntid: this.addNotetypeId }) || {};
    var fieldDefs = ntObj.fields || [];
    while (this.addFields.length < fieldDefs.length) this.addFields.push("");

    var card = document.createElement("div");
    card.className = "ka-card";
    card.innerHTML = '<h3>添加笔记 / 制卡</h3>';

    var row1 = document.createElement("div");
    row1.className = "ka-grid-2";

    var deckSel = document.createElement("select");
    deckSel.className = "ka-input";
    decks.forEach(function (d) {
      var o = document.createElement("option");
      o.value = String(d.id);
      o.textContent = d.name;
      if (d.id === self.addDeckId) o.selected = true;
      deckSel.appendChild(o);
    });
    deckSel.onchange = function () { self.addDeckId = Number(deckSel.value); };

    var ntSel = document.createElement("select");
    ntSel.className = "ka-input";
    nts.forEach(function (nt) {
      var o = document.createElement("option");
      o.value = String(nt.id);
      o.textContent = nt.name;
      if (nt.id === self.addNotetypeId) o.selected = true;
      ntSel.appendChild(o);
    });
    ntSel.onchange = function () {
      self.addNotetypeId = Number(ntSel.value);
      self.addFields = [];
      self.render();
    };

    var l1 = document.createElement("label");
    l1.className = "ka-field-label";
    l1.textContent = "目标牌组";
    l1.appendChild(deckSel);
    var l2 = document.createElement("label");
    l2.className = "ka-field-label";
    l2.textContent = "笔记类型";
    l2.appendChild(ntSel);
    row1.appendChild(l1);
    row1.appendChild(l2);
    card.appendChild(row1);

    // Formatting toolbar
    var tb = document.createElement("div");
    tb.className = "ka-row";
    tb.style.marginBottom = "10px";
    var activeFieldIdx = 0;
    [
      ["B", function () { wrapSelection("<b>", "</b>"); }],
      ["I", function () { wrapSelection("<i>", "</i>"); }],
      ["完形 {{c1::...}}", function () { wrapSelection("{{c1::", "}}"); }],
      ["Ruby 注音", function () { wrapSelection("<ruby>", "<rt></rt></ruby>"); }]
    ].forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ka-btn sm";
      b.textContent = it[0];
      b.onclick = it[1];
      tb.appendChild(b);
    });

    var mediaLbl = document.createElement("label");
    mediaLbl.className = "ka-btn sm";
    mediaLbl.style.cursor = "pointer";
    mediaLbl.innerHTML = '📎 插入图片/音频<input type="file" accept="image/*,audio/*" hidden>';
    mediaLbl.querySelector("input").onchange = function (e) {
      var f = e.target.files[0];
      if (!f) return;
      f.arrayBuffer().then(function (buf) {
        var safeName = Date.now() + "_" + f.name.replace(/[^\w.\-]/g, "_");
        self.vfs.writeFile("/data/collection.media/" + safeName, new Uint8Array(buf));
        var tag = f.type.indexOf("audio") === 0 ? "[sound:" + safeName + "]" : '<img src="' + safeName + '">';
        self.addFields[activeFieldIdx] = (self.addFields[activeFieldIdx] || "") + tag;
        self.render();
        self.toast("已添加到媒体库：" + safeName);
      });
    };
    tb.appendChild(mediaLbl);

    var ioBtn = document.createElement("button");
    ioBtn.type = "button";
    ioBtn.className = "ka-btn sm";
    ioBtn.textContent = "🖼 图片遮挡制作";
    ioBtn.onclick = function () { self._openImageOcclusionEditor(); };
    tb.appendChild(ioBtn);

    card.appendChild(tb);

    var textareas = [];
    function wrapSelection(pre, post) {
      var ta = textareas[activeFieldIdx];
      if (!ta) return;
      var s = ta.selectionStart || 0, e = ta.selectionEnd || 0;
      var v = ta.value;
      ta.value = v.slice(0, s) + pre + v.slice(s, e) + post + v.slice(e);
      self.addFields[activeFieldIdx] = ta.value;
      ta.focus();
    }

    fieldDefs.forEach(function (fd, idx) {
      var lbl = document.createElement("label");
      lbl.className = "ka-field-label";
      lbl.textContent = fd.name;
      var ta = document.createElement("textarea");
      ta.className = "ka-input";
      ta.rows = idx === 0 ? 3 : 2;
      ta.value = self.addFields[idx] || "";
      ta.onfocus = function () { activeFieldIdx = idx; };
      ta.oninput = function () { self.addFields[idx] = ta.value; };
      textareas.push(ta);
      lbl.appendChild(ta);
      card.appendChild(lbl);
    });

    var tagLbl = document.createElement("label");
    tagLbl.className = "ka-field-label";
    tagLbl.textContent = "标签（空格分隔）";
    var tagInp = document.createElement("input");
    tagInp.className = "ka-input";
    tagInp.value = this.addTags;
    tagInp.placeholder = "例如：高考 错词 N5";
    tagInp.oninput = function () { self.addTags = tagInp.value; };
    tagLbl.appendChild(tagInp);
    card.appendChild(tagLbl);

    var addBtn = document.createElement("button");
    addBtn.className = "ka-btn primary";
    addBtn.textContent = "添加到牌组";
    addBtn.onclick = function () {
      var note = self.backend.call("new_note", { ntid: self.addNotetypeId });
      note.fields = fieldDefs.map(function (_f, i) { return self.addFields[i] || ""; });
      note.tags = self.addTags.split(/\s+/).filter(Boolean);
      try {
        var res = self.backend.call("add_note", { note: note, deckId: self.addDeckId });
        self.addFields = fieldDefs.map(function () { return ""; });
        self.toast("已添加笔记 #" + res.noteId);
        self.render();
      } catch (err) {
        self.toast("添加失败：" + err.message);
      }
    };
    card.appendChild(addBtn);
    host.appendChild(card);
  };

  KotiyaAnkiApp.prototype._openImageOcclusionEditor = function () {
    var self = this;
    this._openModal("图片遮挡制卡编辑器", function (body, close) {
      var fileInp = document.createElement("input");
      fileInp.type = "file";
      fileInp.accept = "image/*";
      fileInp.className = "ka-input";
      var stage = document.createElement("div");
      stage.className = "ka-io-stage";
      var boxes = [];
      var imgName = "";
      var dragStart = null;

      fileInp.onchange = function (e) {
        var f = e.target.files[0];
        if (!f) return;
        f.arrayBuffer().then(function (buf) {
          imgName = "io_" + Date.now() + "_" + f.name.replace(/[^\w.\-]/g, "_");
          self.vfs.writeFile("/data/collection.media/" + imgName, new Uint8Array(buf));
          var url = self.getMediaUrl(imgName);
          stage.innerHTML = "";
          var img = document.createElement("img");
          img.src = url;
          img.style.maxWidth = "100%";
          img.style.display = "block";
          img.draggable = false;
          stage.appendChild(img);
        });
      };

      stage.onpointerdown = function (e) {
        if (!imgName) return;
        var r = stage.getBoundingClientRect();
        dragStart = { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
      };
      stage.onpointerup = function (e) {
        if (!dragStart) return;
        var r = stage.getBoundingClientRect();
        var x2 = ((e.clientX - r.left) / r.width) * 100;
        var y2 = ((e.clientY - r.top) / r.height) * 100;
        var x = Math.max(0, Math.min(dragStart.x, x2));
        var y = Math.max(0, Math.min(dragStart.y, y2));
        var w = Math.abs(x2 - dragStart.x);
        var h = Math.abs(y2 - dragStart.y);
        dragStart = null;
        if (w < 3 || h < 3) return;
        var b = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
        boxes.push(b);
        var div = document.createElement("div");
        div.className = "ka-io-box";
        div.style.left = b.x + "%";
        div.style.top = b.y + "%";
        div.style.width = b.w + "%";
        div.style.height = b.h + "%";
        div.textContent = "#" + boxes.length;
        stage.appendChild(div);
      };

      var saveBtn = document.createElement("button");
      saveBtn.className = "ka-btn primary";
      saveBtn.textContent = "生成遮挡卡片";
      saveBtn.onclick = function () {
        if (!imgName || !boxes.length) { self.toast("请先选图并拖拽画出至少一个遮挡框"); return; }
        var nts = self.backend.call("get_notetype_names");
        var basic = nts.find(function (x) { return x.name === "问答题"; }) || nts[0];
        var note = self.backend.call("new_note", { ntid: basic.id });
        note.fields = ['[图片遮挡] kotiya-io:' + JSON.stringify({ image: imgName, boxes: boxes }), "点击蓝色遮罩显示答案"];
        note.tags = ["图片遮挡"];
        self.backend.call("add_note", { note: note, deckId: self.addDeckId || 1 });
        self.toast("已生成图片遮挡卡（" + boxes.length + " 个遮罩）");
        close();
        self.render();
      };

      body.innerHTML = '<p style="font-size:13px;color:var(--ka-muted);margin:0">选图后，在图片上按住拖拽画出一个或多个遮挡区域：</p>';
      body.appendChild(fileInp);
      body.appendChild(stage);
      body.appendChild(saveBtn);
    });
  };

  // ---------- Card Browser ----------
  KotiyaAnkiApp.prototype.runSearch = function () {
    if (!this._browserColsReady) {
      try {
        var allCols = this.backend.call("all_browser_columns") || [];
        var keys = allCols.map(function (c) { return c.key; });
        var wanted = ["noteFld", "cardDue", "cardIvl", "deck", "noteTags"].filter(function (k) { return keys.indexOf(k) >= 0; });
        if (!wanted.length) wanted = keys.slice(0, 4);
        this.backend.call("set_active_browser_columns", { vals: wanted });
        this._browserColsReady = true;
      } catch (_) {}
    }
    try {
      this.browserIds = this.backend.call("search_cards", { search: this.browserQuery || "", order: { none: {} } }) || [];
    } catch (e) {
      this.browserIds = [];
      this.toast("搜索语法有误：" + (e && e.message ? e.message : e), 5000);
    }
    this.browserRows.clear();
  };

  KotiyaAnkiApp.prototype._renderBrowser = function (host) {
    var self = this;
    var card = document.createElement("div");
    card.className = "ka-card";

    var searchRow = document.createElement("div");
    searchRow.className = "ka-row";
    var inp = document.createElement("input");
    inp.className = "ka-input";
    inp.style.flex = "1";
    inp.placeholder = "搜索（支持 deck: tag: is:due is:new is:suspended flag:1 prop:ivl>7）";
    inp.value = this.browserQuery;
    var go = document.createElement("button");
    go.className = "ka-btn primary";
    go.textContent = "搜索";
    go.onclick = function () { self.browserQuery = inp.value; self.runSearch(); self.render(); };
    inp.onkeydown = function (e) { if (e.key === "Enter") go.click(); };
    searchRow.appendChild(inp);
    searchRow.appendChild(go);
    card.appendChild(searchRow);

    var chips = document.createElement("div");
    chips.className = "ka-row";
    chips.style.marginTop = "8px";
    [
      ["全部", ""],
      ["到期", "is:due"],
      ["新卡", "is:new"],
      ["学习中", "is:learn"],
      ["已暂停", "is:suspended"],
      ["已标记", "tag:marked"],
      ["错题(遗忘≥2)", "prop:lapses>=2"]
    ].forEach(function (c) {
      var b = document.createElement("button");
      b.className = "ka-btn sm" + (self.browserQuery === c[1] ? " primary" : "");
      b.textContent = c[0];
      b.onclick = function () { self.browserQuery = c[1]; self.runSearch(); self.render(); };
      chips.appendChild(b);
    });
    card.appendChild(chips);

    // Batch actions
    var batch = document.createElement("div");
    batch.className = "ka-row";
    batch.style.marginTop = "10px";
    var selCount = this.browserSelected.size;
    var batchBtns = [
      ["全选当前", function () {
        self.browserIds.slice(0, 120).forEach(function (id) { self.browserSelected.add(id); });
        self.render();
      }],
      ["清空选中", function () { self.browserSelected.clear(); self.render(); }],
      ["换牌组 (" + selCount + ")", function () {
        if (!self.browserSelected.size) return;
        var name = window.prompt("目标牌组名：");
        if (!name) return;
        var did = self.getOrCreateDeck(name.trim());
        self.backend.call("set_deck", { cardIds: Array.from(self.browserSelected), deckId: did });
        self.runSearch();
        self.render();
      }],
      ["暂停/恢复", function () {
        if (!self.browserSelected.size) return;
        self.buryOrSuspend(Array.from(self.browserSelected), "SUSPEND_CARD");
      }],
      ["重设到期日", function () {
        if (!self.browserSelected.size) return;
        var days = window.prompt("天数（0=今天, 1-7=范围）：", "0");
        if (!days) return;
        self.backend.call("set_due_date", { cardIds: Array.from(self.browserSelected), days: days });
        self.runSearch();
        self.render();
      }],
      ["查找替换", function () { self._openFindReplaceModal(); }],
      ["删除选中", function () {
        if (!self.browserSelected.size) return;
        if (!window.confirm("确定删除选中的 " + self.browserSelected.size + " 张卡片对应的笔记？")) return;
        var nids = [];
        Array.from(self.browserSelected).forEach(function (cid) {
          var c = self.backend.call("get_card", { cid: cid });
          if (nids.indexOf(c.noteId) < 0) nids.push(c.noteId);
        });
        self.backend.call("remove_notes", { noteIds: nids, cardIds: [] });
        self.browserSelected.clear();
        self.runSearch();
        self.render();
      }]
    ];
    batchBtns.forEach(function (x) {
      var b = document.createElement("button");
      b.className = "ka-btn sm";
      b.textContent = x[0];
      b.onclick = x[1];
      batch.appendChild(b);
    });
    card.appendChild(batch);

    var info = document.createElement("p");
    info.style.cssText = "font-size:12px;color:var(--ka-muted);margin:8px 0";
    info.textContent = "共匹配 " + this.browserIds.length + " 张卡片（显示前 120 条）";
    card.appendChild(info);

    var list = document.createElement("div");
    list.className = "ka-browser-list";
    if (!this.browserIds.length) {
      list.innerHTML = '<div style="padding:18px;text-align:center;color:var(--ka-muted);font-size:13px">没有匹配的卡片，换个关键词或检查搜索语法。</div>';
    }
    this.browserIds.slice(0, 120).forEach(function (cid) {
      var rowData = self.browserRows.get(cid);
      if (!rowData) {
        rowData = self.backend.call("browser_row_for_id", { val: cid });
        self.browserRows.set(cid, rowData);
      }
      var texts = (rowData.cells || []).map(function (cl) { return cl.text; }).filter(Boolean);
      var row = document.createElement("div");
      row.className = "ka-browser-row" + (self.browserSelected.has(cid) ? " selected" : "");
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = self.browserSelected.has(cid);
      cb.onchange = function () {
        if (cb.checked) self.browserSelected.add(cid);
        else self.browserSelected.delete(cid);
        /* .341 只更新本行选中态，不全表重建（保滚动/焦点） */
        row.classList.toggle("selected", cb.checked);
        var bar = self.mount && self.mount.querySelector(".ka-browser-batch-count");
        if (bar) bar.textContent = "已选 " + self.browserSelected.size + " 张";
      };
      var span = document.createElement("div");
      span.style.cssText = "flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer";
      span.textContent = texts.slice(0, 4).join(" · ");
      span.onclick = function () {
        var c = self.backend.call("get_card", { cid: cid });
        self.openEditNoteModal(c.noteId);
      };
      row.appendChild(cb);
      row.appendChild(span);
      list.appendChild(row);
    });
    card.appendChild(list);
    host.appendChild(card);
  };

  // ---------- Statistics ----------
  KotiyaAnkiApp.prototype._renderStats = function (host) {
    var self = this;
    var g = this.backend.call("graphs", { search: "", days: this.statsRangeDays });

    var headCard = document.createElement("div");
    headCard.className = "ka-card";
    headCard.innerHTML =
      '<div class="ka-row" style="justify-content:space-between">' +
      '<h3 style="margin:0">学习统计（Anki Rust 统计引擎）</h3>' +
      '<div class="ka-row">' +
      '<button class="ka-btn sm' + (this.statsRangeDays === 30 ? " primary" : "") + '" data-d="30">1 个月</button>' +
      '<button class="ka-btn sm' + (this.statsRangeDays === 90 ? " primary" : "") + '" data-d="90">3 个月</button>' +
      '<button class="ka-btn sm' + (this.statsRangeDays === 365 ? " primary" : "") + '" data-d="365">1 年</button>' +
      '</div></div>';
    headCard.querySelectorAll("[data-d]").forEach(function (b) {
      b.onclick = function () { self.statsRangeDays = Number(b.getAttribute("data-d")); self.render(); };
    });
    host.appendChild(headCard);

    // Today & Retention summary
    var today = g.today || {};
    var tr = (g.trueRetention && g.trueRetention.allTime) || {};
    var summary = document.createElement("div");
    summary.className = "ka-grid-2";
    summary.innerHTML =
      '<div class="ka-card"><h3>今日学习</h3>' +
      '<p>复习次数：<b>' + (today.answerCount || 0) + '</b> 次</p>' +
      '<p>用时：<b>' + Math.round((today.answerMillis || 0) / 1000) + '</b> 秒</p>' +
      '<p>正确率：<b>' + (today.answerCount ? Math.round((today.correctCount || 0) / today.answerCount * 100) : 0) + '%</b></p></div>' +
      '<div class="ka-card"><h3>真实保留率 (True Retention)</h3>' +
      '<p>总计：<b>' + (tr.trueRetention ? (tr.trueRetention * 100).toFixed(1) + "%" : "暂无") + '</b></p>' +
      '<p>年轻卡通过/遗忘：' + (tr.youngPass || 0) + ' / ' + (tr.youngFail || 0) + '</p>' +
      '<p>成熟卡通过/遗忘：' + (tr.maturePass || 0) + ' / ' + (tr.matureFail || 0) + '</p></div>';
    host.appendChild(summary);

    // Card counts
    var counts = (g.cardCounts && g.cardCounts.excludingInactive) || {};
    var cc = document.createElement("div");
    cc.className = "ka-card";
    cc.innerHTML =
      '<h3>卡片分布</h3>' +
      '<div class="ka-row">' +
      '<span class="ka-pill">新卡：' + (counts.new || 0) + '</span>' +
      '<span class="ka-pill">学习中：' + (counts.learning || 0) + '</span>' +
      '<span class="ka-pill">年轻卡(&lt;21天)：' + (counts.young || 0) + '</span>' +
      '<span class="ka-pill">成熟卡(≥21天)：' + (counts.mature || 0) + '</span>' +
      '<span class="ka-pill">暂停/搁置：' + ((counts.suspended || 0) + (counts.buried || 0)) + '</span>' +
      '</div>';
    host.appendChild(cc);

    // Future Due canvas chart
    var fdCard = document.createElement("div");
    fdCard.className = "ka-card";
    fdCard.innerHTML = '<h3>未来到期预测 (Future Due)</h3><canvas id="kaFutureCanvas" width="640" height="170" style="width:100%;height:170px"></canvas>';
    host.appendChild(fdCard);
    var entries = (g.futureDue && g.futureDue.futureDue) || [];
    var maxBar = 1;
    entries.slice(0, 30).forEach(function (e) { maxBar = Math.max(maxBar, (e.mature || 0) + (e.young || 0) + (e.learn || 0)); });
    // Draw after mount (rAF): theme vars only resolve in-document.
    requestAnimationFrame(function () {
      var fdVars = getComputedStyle(fdCard);
      var fdAccent = (fdVars.getPropertyValue("--ka-accent") || "").trim() || "#D97757";
      var fdMuted = (fdVars.getPropertyValue("--ka-muted") || "").trim() || "#6E675E";
      var fctx = fdCard.querySelector("#kaFutureCanvas").getContext("2d");
      entries.slice(0, 30).forEach(function (e, i) {
        var tot = (e.mature || 0) + (e.young || 0) + (e.learn || 0);
        var h = (tot / maxBar) * 130;
        fctx.fillStyle = fdAccent;
        fctx.fillRect(10 + i * 20, 145 - h, 14, h);
      });
      fctx.fillStyle = fdMuted;
      fctx.font = "11px sans-serif";
      fctx.fillText("未来 30 天每日到期量（峰值 " + maxBar + " 张）", 10, 164);
    });

    // 84-day heatmap from review logs (via search + card lastReviewTimeSecs)
    var heatCard = document.createElement("div");
    heatCard.className = "ka-card";
    heatCard.innerHTML = '<h3>近 84 天复习热力图</h3><div class="ka-heatmap" id="kaHeatGrid"></div>';
    host.appendChild(heatCard);
    var revCounts = {};
    var allCids = this.backend.call("search_cards", { search: "rated:84", order: { none: {} } }) || [];
    allCids.slice(0, 400).forEach(function (cid) {
      var c = self.backend.call("get_card", { cid: cid });
      if (c.lastReviewTimeSecs) {
        var d = new Date(c.lastReviewTimeSecs * 1000).toDateString();
        revCounts[d] = (revCounts[d] || 0) + 1;
      }
    });
    var hg = heatCard.querySelector("#kaHeatGrid");
    for (var i = 83; i >= 0; i--) {
      var dt = new Date(Date.now() - i * 864e5).toDateString();
      var cnt = revCounts[dt] || 0;
      var cell = document.createElement("div");
      cell.className = "ka-heat-cell";
      cell.title = dt + ": " + cnt;
      if (cnt > 0) cell.style.background = "color-mix(in srgb, var(--ka-accent) " + Math.round(Math.min(1, 0.25 + cnt * 0.15) * 100) + "%, transparent)";
      hg.appendChild(cell);
    }
  };

  // ---------- Add-ons + Gaokao Study Plan ----------
  KotiyaAnkiApp.prototype._renderAddons = function (host) {
    var self = this;

    var impCard = document.createElement("div");
    impCard.className = "ka-card";
    impCard.innerHTML =
      '<h3>桌面插件兼容导入 & 自动转换 (.ankiaddon / .zip / .py)</h3>' +
      '<p style="font-size:13px;color:var(--ka-muted)">导入原版 Anki 桌面插件后，自动运行 AST 转换器并加载到真实 pylib/anki + aqt/PyQt 网页兼容层中直接运行。</p>' +
      '<div class="ka-row">' +
      '<label class="ka-btn primary" style="cursor:pointer">导入并自动转换插件<input type="file" id="kaAddonFile" accept=".ankiaddon,.zip,.py" hidden></label>' +
      '<button class="ka-btn" id="kaBootPyBtn">初始化 Python 运行时</button>' +
      '</div><p id="kaAddonStatus" style="font-size:13px;color:var(--ka-muted);margin:8px 0 0"></p>';
    host.appendChild(impCard);

    impCard.querySelector("#kaBootPyBtn").onclick = function () {
      impCard.querySelector("#kaAddonStatus").textContent = "正在启动 Pyodide 与 pylib/anki…";
      self.pyHost.ensureReady().then(function () {
        self.addonsInstalled = self.pyHost.listAddons();
        self.toolsMenuActions = self.pyHost.getMenuActions();
        self.toast("Python 运行时已就绪");
        self.render();
      }).catch(function (err) {
        impCard.querySelector("#kaAddonStatus").textContent = "加载失败：" + err.message;
      });
    };

    impCard.querySelector("#kaAddonFile").onchange = function (e) {
      var f = e.target.files[0];
      if (!f) return;
      impCard.querySelector("#kaAddonStatus").textContent = "正在解包、AST 转换并加载 " + f.name + "…";
      f.arrayBuffer().then(function (buf) {
        return self.pyHost.importAddon(f.name, buf);
      }).then(function (rep) {
        self.addonReports.unshift(rep);
        self.addonsInstalled = self.pyHost.listAddons();
        self.toolsMenuActions = self.pyHost.getMenuActions();
        self.toast("插件「" + rep.name + "」转换并启用成功");
        self.render();
      }).catch(function (err) {
        impCard.querySelector("#kaAddonStatus").textContent = "导入报错：" + err.message;
      });
    };

    if (this.addonReports.length) {
      var repCard = document.createElement("div");
      repCard.className = "ka-card";
      repCard.innerHTML = '<h3>最近转换报告</h3>';
      this.addonReports.slice(0, 3).forEach(function (r) {
        var d = document.createElement("div");
        d.style.cssText = "padding:10px;border-radius:10px;background:var(--ka-surface-2);margin-bottom:8px;font-size:13px";
        d.innerHTML =
          '<b>' + escHtml(r.name) + '</b>（文件 ' + r.files + ' 个）<br>' +
          '钩子：' + escHtml((r.hooks || []).join(", ") || "无") + '<br>' +
          '自动改写：' + escHtml((r.rewrites || []).join("；") || "无需改写（原生兼容）") +
          ((r.warnings && r.warnings.length) ? '<br><span style="color:var(--ka-hard)">提示：' + escHtml(r.warnings.join("；")) + '</span>' : "") +
          ((r.errors && r.errors[r.id]) ? '<br><span style="color:var(--ka-again)">运行日志：' + escHtml(r.errors[r.id]) + '</span>' : "");
        repCard.appendChild(d);
      });
      host.appendChild(repCard);
    }

    var listCard = document.createElement("div");
    listCard.className = "ka-card";
    listCard.innerHTML = '<h3>已安装插件 (' + this.addonsInstalled.length + ')</h3>';
    if (!this.addonsInstalled.length) {
      listCard.innerHTML += '<p style="font-size:13px;color:var(--ka-muted)">暂无已安装插件。点击上方按钮即可导入 .ankiaddon 或 .py。</p>';
    } else {
      this.addonsInstalled.forEach(function (ad) {
        var row = document.createElement("div");
        row.className = "ka-browser-row";
        row.innerHTML = '<div style="flex:1"><b>' + escHtml(ad.name) + '</b> <span style="opacity:.6">(' + escHtml(ad.id) + ')</span>' + (ad.error ? '<div style="color:var(--ka-again);font-size:12px">' + escHtml(ad.error) + '</div>' : '') + '</div>';
        var tog = document.createElement("button");
        tog.className = "ka-btn sm";
        tog.textContent = ad.enabled ? "已启用" : "已禁用";
        tog.onclick = function () { self.pyHost.toggleAddon(ad.id, !ad.enabled); };
        var cfgBtn = document.createElement("button");
        cfgBtn.className = "ka-btn sm";
        cfgBtn.textContent = "配置";
        cfgBtn.onclick = function () {
          var txt = window.prompt("编辑 config.json：", JSON.stringify(ad.config || {}, null, 2));
          if (txt !== null) {
            try { self.pyHost.saveAddonConfig(ad.id, JSON.parse(txt)); self.toast("配置已保存"); }
            catch (e) { self.toast("JSON 格式错误"); }
          }
        };
        var delBtn = document.createElement("button");
        delBtn.className = "ka-btn sm danger";
        delBtn.textContent = "删除";
        delBtn.onclick = function () { self.pyHost.deleteAddon(ad.id); };
        row.appendChild(tog);
        row.appendChild(cfgBtn);
        row.appendChild(delBtn);
        listCard.appendChild(row);
      });
    }
    host.appendChild(listCard);

    // Gaokao 2027 plan card
    var planCard = document.createElement("div");
    planCard.className = "ka-card";
    planCard.innerHTML =
      '<h3>高考日语 2027 结合方案（约 170 天）</h3>' +
      '<p style="font-size:13px;line-height:1.7">每天 60–75 分钟（Anki 封顶 25–30 分 · 教材 25 分 · 听力/作文轮换 10–15 分 · 睡前错词卡 ≤5 张）。<br>' +
      '核心设置：FSRS-6 保留率 90%，仅按重来/良好两键，新卡 12 张/天（每周 6 天），学习步 10m，最大间隔 90 天。</p>' +
      '<div class="ka-row"><button class="ka-btn primary" id="kaApplyPreset">一键套用高考日语预设</button>' +
      (document.getElementById("view-study") ? '<a class="ka-btn" href="#/work/study-2027">打开主站学习计划</a>' : '') +
      '</div>';
    planCard.querySelector("#kaApplyPreset").onclick = function () { self._applyGaokaoPreset(false); };
    host.appendChild(planCard);
  };

  // ---------- More: Deck Options, FSRS, Note Types, Import/Export, Sync, Preferences ----------
  KotiyaAnkiApp.prototype._renderMore = function (host) {
    var self = this;

    // 1. Deck Options & Official Anki FSRS Panel
    var dcRes = this.backend.call("get_deck_configs_for_update", { did: this.currentDeckId });
    var allConfigs = dcRes.allConfig || [];
    var activeConfigId = dcRes.currentDeck && dcRes.currentDeck.configId;
    var curCfgWrap = allConfigs.find(function (x) { return x.config && x.config.id === activeConfigId; }) || allConfigs[0];
    var cfgWrap = curCfgWrap && curCfgWrap.config ? curCfgWrap.config : null;
    var cfg = cfgWrap ? cfgWrap.config : null;

    if (cfg && cfgWrap) {
      var presetName = cfgWrap.name || "默认";
      var defaultPresetSearch = 'preset:"' + presetName.replace(/"/g, '\\"') + '" -is:suspended';
      var defaultRetention = (dcRes.defaults && dcRes.defaults.config && dcRes.defaults.config.desiredRetention) || 0.9;
      var easyArr = (cfg.easyDaysPercentages && cfg.easyDaysPercentages.length === 7)
        ? cfg.easyDaysPercentages
        : [1, 1, 1, 1, 1, 1, 1];
      var dayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
      var easyHtml = dayNames.map(function (dn, di) {
        var pct = Math.round((easyArr[di] != null ? easyArr[di] : 1) * 100);
        return '<label style="display:flex;align-items:center;gap:8px;font-size:13px">' +
          '<span style="width:36px">' + dn + '</span>' +
          '<input type="range" class="ka-easy-day" data-day="' + di + '" min="0" max="100" value="' + pct + '" style="flex:1">' +
          '<span class="ka-easy-val" style="width:40px;text-align:right">' + pct + '%</span></label>';
      }).join("");

      var optCard = document.createElement("div");
      optCard.className = "ka-card";
      optCard.innerHTML =
        '<div class="ka-row" style="justify-content:space-between;margin-bottom:10px">' +
        '<h3 style="margin:0">牌组选项 · ' + escHtml(this.currentDeckName) + '</h3>' +
        '<span class="ka-pill">预设：' + escHtml(presetName) + '（' + (curCfgWrap.useCount || 1) + ' 个牌组共用）</span>' +
        '</div>' +
        '<div class="ka-grid-2">' +
        '<label class="ka-field-label">每日新卡上限<input class="ka-input" type="number" id="kaOptNew" value="' + cfg.newPerDay + '"></label>' +
        '<label class="ka-field-label">每日复习上限<input class="ka-input" type="number" id="kaOptRev" value="' + cfg.reviewsPerDay + '"></label>' +
        '<label class="ka-field-label">学习步（分钟，空格分隔）<input class="ka-input" id="kaOptSteps" value="' + (cfg.learnSteps || [10]).join(" ") + '"></label>' +
        '<label class="ka-field-label">重学步（分钟，空格分隔）<input class="ka-input" id="kaOptRelearn" value="' + (cfg.relearnSteps || [10]).join(" ") + '"></label>' +
        '<label class="ka-field-label">最大间隔（天）<input class="ka-input" type="number" id="kaOptMaxIvl" value="' + (cfg.maximumReviewInterval || 90) + '"></label>' +
        '<label class="ka-field-label">回答计时上限（秒）<input class="ka-input" type="number" id="kaOptTimerCap" value="' + (cfg.capAnswerTimeToSecs || 60) + '"></label>' +
        '<label class="ka-field-label">新卡/复习混合<select class="ka-input" id="kaOptNewMix">' +
          '<option value="0"' + (cfg.newMix === 0 ? " selected" : "") + '>混合显示</option>' +
          '<option value="1"' + (cfg.newMix === 1 ? " selected" : "") + '>复习优先（新卡在后）</option>' +
          '<option value="2"' + (cfg.newMix === 2 ? " selected" : "") + '>新卡优先（复习在后）</option></select></label>' +
        '<label class="ka-field-label">新卡收集顺序<select class="ka-input" id="kaOptGather">' +
          '<option value="0"' + (cfg.newCardGatherPriority === 0 ? " selected" : "") + '>牌组顺序</option>' +
          '<option value="1"' + (cfg.newCardGatherPriority === 1 ? " selected" : "") + '>升序位置</option>' +
          '<option value="3"' + (cfg.newCardGatherPriority === 3 ? " selected" : "") + '>随机笔记</option>' +
          '<option value="4"' + (cfg.newCardGatherPriority === 4 ? " selected" : "") + '>随机卡片</option></select></label>' +
        '<label class="ka-field-label">复习排序<select class="ka-input" id="kaOptRevOrder">' +
          '<option value="0"' + (cfg.reviewOrder === 0 ? " selected" : "") + '>到期日与随机</option>' +
          '<option value="7"' + (cfg.reviewOrder === 7 ? " selected" : "") + '>提取率升序 (FSRS)</option>' +
          '<option value="12"' + (cfg.reviewOrder === 12 ? " selected" : "") + '>相对超期优先</option>' +
          '<option value="8"' + (cfg.reviewOrder === 8 ? " selected" : "") + '>完全随机</option></select></label>' +
        '<label class="ka-field-label">自动前进 · 问题秒数 (0=关)<input class="ka-input" type="number" step="0.5" id="kaOptAutoQ" value="' + (cfg.secondsToShowQuestion || 0) + '"></label>' +
        '<label class="ka-field-label">自动前进 · 答案秒数 (0=关)<input class="ka-input" type="number" step="0.5" id="kaOptAutoA" value="' + (cfg.secondsToShowAnswer || 0) + '"></label>' +
        '</div>' +
        '<label class="ka-qt-check" style="margin:6px 0"><input type="checkbox" id="kaOptBuryNew" ' + (cfg.buryNew ? "checked" : "") + '> 搁置新关联卡</label>' +
        '<label class="ka-qt-check" style="margin:6px 0"><input type="checkbox" id="kaOptBuryRev" ' + (cfg.buryReviews ? "checked" : "") + '> 搁置复习关联卡</label>' +
        '<label class="ka-qt-check" style="margin:6px 0"><input type="checkbox" id="kaOptNoAudio" ' + (cfg.disableAutoplay ? "checked" : "") + '> 不自动播放音频</label>' +
        '<label class="ka-qt-check" style="margin:6px 0"><input type="checkbox" id="kaOptWaitAudio" ' + (cfg.waitForAudio ? "checked" : "") + '> 自动前进等待音频播完</label>' +
        '<details style="margin:8px 0"><summary style="cursor:pointer;font-size:13px;font-weight:600">轻松日（各天复习量比例）</summary><div style="display:grid;gap:6px;margin-top:8px">' + easyHtml + '</div></details>' +
        '<div class="ka-row" style="margin-top:8px;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="ka-btn" id="kaPresetKana">一键推荐参数 · 假名阶段（新卡 8/天）</button>' +
        '<button type="button" class="ka-btn" id="kaPresetVocab">一键推荐参数 · 词汇阶段（新卡 16/天）</button>' +
        '<button type="button" class="ka-btn primary" id="kaSaveDeckOpt">保存牌组选项</button></div>' +
        '<div style="font-size:13px;color:var(--ka-muted);margin:8px 0 0;line-height:1.9">' +
        '明天（12 月 21 日）正式开始，先点上面第一个按钮（假名阶段）。<br>' +
        '平假名最迟 <b>12 月 28 日</b>学完，片假名最迟 <b>1 月 4 日</b>学完。<br>' +
        '假名学完后，点第二个按钮（词汇阶段），<b>最迟 1 月 11 日</b>必须换。<br>' +
        '之后每天 16 张新卡，4 月 10 日前学完全部，剩下时间只复习。</div>';

      var selfOpt = this;
      var kanaBtn = optCard.querySelector("#kaPresetKana");
      if (kanaBtn) kanaBtn.onclick = function () { selfOpt._applyGaokaoPreset(false, 8, true); };
      var vocabBtn = optCard.querySelector("#kaPresetVocab");
      if (vocabBtn) vocabBtn.onclick = function () { selfOpt._applyGaokaoPreset(false, 16, true); };
      optCard.querySelectorAll(".ka-easy-day").forEach(function (rng) {
        rng.oninput = function () { rng.nextElementSibling.textContent = rng.value + "%"; };
      });
      host.appendChild(optCard);

      // 1b. Official Anki FSRS Card
      var globeSvg = '<span class="ka-globe-icon" title="全局或预设级配置"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10A10.01 10.01 0 0 0 12 2Zm6.93 9h-3.17a15.3 15.3 0 0 0-1.18-5A8.03 8.03 0 0 1 18.93 11ZM12 4.08A13.3 13.3 0 0 1 13.74 11h-3.48A13.3 13.3 0 0 1 12 4.08ZM9.42 6A15.3 15.3 0 0 0 8.24 11H5.07A8.03 8.03 0 0 1 9.42 6ZM5.07 13h3.17a15.3 15.3 0 0 0 1.18 5A8.03 8.03 0 0 1 5.07 13ZM12 19.92A13.3 13.3 0 0 1 10.26 13h3.48A13.3 13.3 0 0 1 12 19.92ZM14.58 18a15.3 15.3 0 0 0 1.18-5h3.17a8.03 8.03 0 0 1-4.35 5Z"/></svg></span>';
      var fsrsEnabled = !!dcRes.fsrs;
      var fsrsResched = false;
      var fsrsHealth = dcRes.fsrsHealthCheck !== false;
      var presetRetention = (cfg.desiredRetention && cfg.desiredRetention > 0) ? cfg.desiredRetention : defaultRetention;
      var deckLimits = dcRes.currentDeck && dcRes.currentDeck.limits ? dcRes.currentDeck.limits : {};
      var deckRetention = (deckLimits.desiredRetention != null && deckLimits.desiredRetention > 0) ? Number(deckLimits.desiredRetention) : null;
      var activeRetTab = deckRetention != null ? "deck" : "preset";

      function formatRetPct(val) {
        if (val == null || isNaN(val)) return "";
        var p = Math.round(val * 1000) / 10;
        return (Math.abs(p - Math.round(p)) < 0.05 ? String(Math.round(p)) : p.toFixed(1)) + "%";
      }
      function parseRetInput(raw) {
        var cleaned = String(raw || "").trim().replace(/[%％\s]/g, "");
        if (!cleaned) return null;
        var num = Number(cleaned);
        if (isNaN(num)) return NaN;
        if (num > 1) num = num / 100;
        return Math.min(0.99, Math.max(0.70, num));
      }
      function makeSwitch(id, checked) {
        return '<button type="button" class="ka-switch" id="' + id + '" role="switch" aria-checked="' + (checked ? "true" : "false") + '"><span class="ka-switch-thumb"></span></button>';
      }

      var fsrsCard = document.createElement("div");
      fsrsCard.className = "ka-card ka-fsrs-card";
      fsrsCard.innerHTML =
        '<div class="ka-fsrs-header">' +
          '<h3 class="ka-fsrs-title">FSRS</h3>' +
          '<button type="button" class="ka-help-btn" id="kaFsrsHelpBtn" title="关于 FSRS">?</button>' +
        '</div>' +
        '<hr class="ka-fsrs-hr">' +
        '<div class="ka-fsrs-row">' +
          '<span class="ka-fsrs-label">FSRS ' + globeSvg + '</span>' +
          '<div class="ka-fsrs-ctrl">' +
            makeSwitch("kaFsrsEnableSwitch", fsrsEnabled) +
            '<button type="button" class="ka-reset-btn" id="kaFsrsEnableReset" title="重置为开启">↺</button>' +
          '</div>' +
        '</div>' +
        '<div class="ka-fsrs-sub" id="kaFsrsSubBody">' +
          '<div class="ka-fsrs-row ka-fsrs-row-top">' +
            '<span class="ka-fsrs-label" style="padding-top:28px">期望的记忆保留率</span>' +
            '<div class="ka-fsrs-ret-block">' +
              '<div class="ka-fsrs-tabs">' +
                '<button type="button" class="ka-fsrs-tab' + (activeRetTab === "preset" ? " active" : "") + '" id="kaRetTabPreset">预设配置</button>' +
                '<button type="button" class="ka-fsrs-tab' + (activeRetTab === "deck" ? " active" : "") + '" id="kaRetTabDeck">当前牌组</button>' +
              '</div>' +
              '<div class="ka-fsrs-ctrl">' +
                '<div class="ka-fsrs-ret-wrap"><input class="ka-input" id="kaFsrsRetInput"></div>' +
                '<button type="button" class="ka-reset-btn" id="kaFsrsRetReset" title="重置保留率">↺</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="ka-fsrs-actions">' +
            '<button type="button" class="ka-fsrs-btn" id="kaFsrsHelpDecideBtn">帮我决定（实验性）</button>' +
          '</div>' +
          '<div class="ka-fsrs-row" style="padding-bottom:2px">' +
            '<span class="ka-fsrs-label">FSRS 参数</span>' +
            '<div class="ka-fsrs-ctrl">' +
              '<button type="button" class="ka-btn sm" id="kaEvalFsrs">评估参数</button>' +
              '<button type="button" class="ka-reset-btn" id="kaFsrsParamsReset" title="恢复默认参数">↺</button>' +
            '</div>' +
          '</div>' +
          '<div class="ka-fsrs-params-area">' +
            '<textarea class="ka-input ka-fsrs-textarea" id="kaFsrsParamsInput" rows="3" placeholder="Default parameters&#10;(Press &quot;Optimize Current Preset&quot; periodically to allow FSRS to better adjust to your memory)"></textarea>' +
            '<input class="ka-input" id="kaFsrsSearchInput">' +
          '</div>' +
          '<div class="ka-fsrs-row">' +
            '<span class="ka-fsrs-label">更改时将卡片重新排程 ' + globeSvg + '</span>' +
            '<div class="ka-fsrs-ctrl">' +
              makeSwitch("kaFsrsReschedSwitch", fsrsResched) +
              '<button type="button" class="ka-reset-btn hidden" aria-hidden="true">↺</button>' +
            '</div>' +
          '</div>' +
          '<div class="ka-fsrs-row">' +
            '<span class="ka-fsrs-label">优化时检查健康状况（较慢） ' + globeSvg + '</span>' +
            '<div class="ka-fsrs-ctrl">' +
              makeSwitch("kaFsrsHealthSwitch", fsrsHealth) +
              '<button type="button" class="ka-reset-btn" id="kaFsrsHealthReset" title="恢复默认（开启）">↺</button>' +
            '</div>' +
          '</div>' +
          '<div class="ka-fsrs-actions">' +
            '<button type="button" class="ka-fsrs-btn" id="kaFitFsrs">优化当前预设</button>' +
            '<button type="button" class="ka-fsrs-btn" id="kaFitAllFsrs">优化所有预设</button>' +
          '</div>' +
          '<div class="ka-fsrs-status" id="kaFsrsStatus" style="display:none"></div>' +
          '<hr class="ka-fsrs-hr">' +
          '<div class="ka-fsrs-footer">' +
            '<button type="button" class="ka-fsrs-btn" id="kaFsrsSimBtn">FSRS 模拟器（实验性）</button>' +
            '<button type="button" class="ka-btn primary" id="kaSaveFsrsOpt">保存牌组与 FSRS 设置</button>' +
          '</div>' +
        '</div>';
      host.appendChild(fsrsCard);

      var subBody = fsrsCard.querySelector("#kaFsrsSubBody");
      var enableSw = fsrsCard.querySelector("#kaFsrsEnableSwitch");
      var reschedSw = fsrsCard.querySelector("#kaFsrsReschedSwitch");
      var healthSw = fsrsCard.querySelector("#kaFsrsHealthSwitch");
      var retTabPreset = fsrsCard.querySelector("#kaRetTabPreset");
      var retTabDeck = fsrsCard.querySelector("#kaRetTabDeck");
      var retInput = fsrsCard.querySelector("#kaFsrsRetInput");
      var paramsInput = fsrsCard.querySelector("#kaFsrsParamsInput");
      var searchInput = fsrsCard.querySelector("#kaFsrsSearchInput");
      var statusBox = fsrsCard.querySelector("#kaFsrsStatus");

      paramsInput.value = (cfg.fsrsParams6 && cfg.fsrsParams6.length)
        ? cfg.fsrsParams6.map(function (x) { return Number(x).toFixed(4); }).join(", ")
        : "";
      searchInput.placeholder = defaultPresetSearch;
      searchInput.value = (cfg.paramSearch && cfg.paramSearch.trim()) ? cfg.paramSearch.trim() : defaultPresetSearch;

      function setStatus(msg, isWarn) {
        if (!msg) { statusBox.style.display = "none"; statusBox.textContent = ""; return; }
        statusBox.style.display = "block";
        statusBox.className = "ka-fsrs-status" + (isWarn ? " warn" : "");
        statusBox.textContent = msg;
      }

      function syncSwitchUi(btn, val) {
        btn.setAttribute("aria-checked", val ? "true" : "false");
      }

      function syncRetUi() {
        retTabPreset.className = "ka-fsrs-tab" + (activeRetTab === "preset" ? " active" : "");
        retTabDeck.className = "ka-fsrs-tab" + (activeRetTab === "deck" ? " active" : "");
        if (activeRetTab === "preset") {
          retInput.placeholder = formatRetPct(defaultRetention);
          retInput.value = formatRetPct(presetRetention);
        } else {
          retInput.placeholder = "跟随预设 (" + formatRetPct(presetRetention) + ")";
          retInput.value = deckRetention != null ? formatRetPct(deckRetention) : "";
        }
      }

      function commitCurrentRetInput() {
        var parsed = parseRetInput(retInput.value);
        if (activeRetTab === "preset") {
          if (parsed === null || isNaN(parsed)) {
            retInput.value = formatRetPct(presetRetention);
            return true;
          }
          presetRetention = parsed;
          retInput.value = formatRetPct(presetRetention);
        } else {
          if (parsed === null) {
            deckRetention = null;
            retInput.value = "";
            return true;
          }
          if (isNaN(parsed)) {
            retInput.value = deckRetention != null ? formatRetPct(deckRetention) : "";
            return true;
          }
          deckRetention = parsed;
          retInput.value = formatRetPct(deckRetention);
        }
        return true;
      }

      function syncFsrsEnabledUi() {
        syncSwitchUi(enableSw, fsrsEnabled);
        subBody.className = "ka-fsrs-sub" + (fsrsEnabled ? "" : " disabled");
      }

      syncRetUi();
      syncFsrsEnabledUi();

      enableSw.onclick = function () {
        fsrsEnabled = !fsrsEnabled;
        syncFsrsEnabledUi();
      };
      fsrsCard.querySelector("#kaFsrsEnableReset").onclick = function () {
        fsrsEnabled = true;
        syncFsrsEnabledUi();
      };

      reschedSw.onclick = function () {
        fsrsResched = !fsrsResched;
        syncSwitchUi(reschedSw, fsrsResched);
      };

      healthSw.onclick = function () {
        fsrsHealth = !fsrsHealth;
        syncSwitchUi(healthSw, fsrsHealth);
      };
      fsrsCard.querySelector("#kaFsrsHealthReset").onclick = function () {
        fsrsHealth = true;
        syncSwitchUi(healthSw, fsrsHealth);
      };

      retTabPreset.onclick = function () {
        commitCurrentRetInput();
        activeRetTab = "preset";
        syncRetUi();
      };
      retTabDeck.onclick = function () {
        commitCurrentRetInput();
        activeRetTab = "deck";
        syncRetUi();
      };
      retInput.onblur = function () { commitCurrentRetInput(); };
      fsrsCard.querySelector("#kaFsrsRetReset").onclick = function () {
        if (activeRetTab === "preset") {
          presetRetention = defaultRetention;
        } else {
          deckRetention = null;
        }
        syncRetUi();
      };
      fsrsCard.querySelector("#kaFsrsParamsReset").onclick = function () {
        paramsInput.value = "";
        cfg.fsrsParams6 = [];
        setStatus("已清空自定义参数，保存后将恢复 FSRS 默认参数。");
      };

      fsrsCard.querySelector("#kaFsrsHelpBtn").onclick = function () { self._openFsrsHelpModal(); };

      function getCurrentSearchStr() {
        return (searchInput.value || "").trim() || defaultPresetSearch;
      }

      function parseParamsText(strict) {
        var raw = paramsInput.value.trim();
        if (!raw) return [];
        var parts = raw.split(/[\s,，]+/).filter(Boolean);
        var nums = parts.map(Number);
        if (strict && (nums.some(function (n) { return isNaN(n) || !isFinite(n); }) || (nums.length !== 21 && nums.length !== 19 && nums.length !== 17))) {
          throw new Error("FSRS 参数需为空（默认）或 21 个有效数字（当前 " + nums.length + " 个）");
        }
        return nums.filter(function (n) { return !isNaN(n) && isFinite(n); });
      }

      function getSimDraftContext() {
        commitCurrentRetInput();
        var activeRet = (activeRetTab === "deck" && deckRetention != null)
          ? deckRetention
          : presetRetention;
        var stepsL = optCard.querySelector("#kaOptSteps").value.trim().split(/[\s,]+/).map(Number).filter(function (n) { return n > 0; });
        var stepsR = optCard.querySelector("#kaOptRelearn").value.trim().split(/[\s,]+/).map(Number).filter(function (n) { return n > 0; });
        var pArr = parseParamsText(false);
        return {
          params: pArr.length >= 17 ? pArr : [],
          desiredRetention: activeRet,
          newLimit: Math.max(0, Number(optCard.querySelector("#kaOptNew").value) || 0),
          reviewLimit: Math.max(1, Number(optCard.querySelector("#kaOptRev").value) || 200),
          maxInterval: Math.max(1, Number(optCard.querySelector("#kaOptMaxIvl").value) || 90),
          search: getCurrentSearchStr(),
          newCardsIgnoreReviewLimit: dcRes.newCardsIgnoreReviewLimit !== false,
          easyDaysPercentages: Array.prototype.map.call(optCard.querySelectorAll(".ka-easy-day"), function (r) { return Number(r.value) / 100; }),
          reviewOrder: Number(optCard.querySelector("#kaOptRevOrder").value) || 0,
          historicalRetention: cfg.historicalRetention || 0.9,
          learningStepCount: Math.max(1, stepsL.length),
          relearningStepCount: Math.max(1, stepsR.length)
        };
      }

      function saveAllDeckOptions(silentToast) {
        commitCurrentRetInput();
        var parsedParams;
        try {
          parsedParams = parseParamsText(true);
        } catch (err) {
          self.toast(err.message, 4000);
          return false;
        }
        cfg.newPerDay = Math.max(0, Number(optCard.querySelector("#kaOptNew").value) || 0);
        cfg.reviewsPerDay = Math.max(0, Number(optCard.querySelector("#kaOptRev").value) || 0);
        cfg.learnSteps = optCard.querySelector("#kaOptSteps").value.trim().split(/[\s,]+/).map(Number).filter(function (n) { return n > 0; });
        cfg.relearnSteps = optCard.querySelector("#kaOptRelearn").value.trim().split(/[\s,]+/).map(Number).filter(function (n) { return n > 0; });
        cfg.maximumReviewInterval = Math.max(1, Number(optCard.querySelector("#kaOptMaxIvl").value) || 90);
        cfg.capAnswerTimeToSecs = Math.max(5, Number(optCard.querySelector("#kaOptTimerCap").value) || 60);
        cfg.newMix = Number(optCard.querySelector("#kaOptNewMix").value);
        cfg.newCardGatherPriority = Number(optCard.querySelector("#kaOptGather").value);
        cfg.reviewOrder = Number(optCard.querySelector("#kaOptRevOrder").value);
        cfg.secondsToShowQuestion = Math.max(0, Number(optCard.querySelector("#kaOptAutoQ").value) || 0);
        cfg.secondsToShowAnswer = Math.max(0, Number(optCard.querySelector("#kaOptAutoA").value) || 0);
        cfg.buryNew = optCard.querySelector("#kaOptBuryNew").checked;
        cfg.buryReviews = optCard.querySelector("#kaOptBuryRev").checked;
        cfg.disableAutoplay = optCard.querySelector("#kaOptNoAudio").checked;
        cfg.waitForAudio = optCard.querySelector("#kaOptWaitAudio").checked;
        cfg.easyDaysPercentages = Array.prototype.map.call(optCard.querySelectorAll(".ka-easy-day"), function (r) { return Number(r.value) / 100; });
        cfg.desiredRetention = presetRetention;
        cfg.fsrsParams6 = parsedParams;
        var sVal = (searchInput.value || "").trim();
        cfg.paramSearch = (sVal && sVal !== defaultPresetSearch) ? sVal : "";

        var updatedLimits = Object.assign({}, deckLimits);
        if (deckRetention != null) updatedLimits.desiredRetention = deckRetention;
        else delete updatedLimits.desiredRetention;

        try {
          self.backend.call("update_deck_configs", {
            targetDeckId: self.currentDeckId,
            configs: allConfigs.map(function (x) { return x.config; }),
            removedConfigIds: [],
            mode: 0,
            cardStateCustomizer: dcRes.cardStateCustomizer || "",
            limits: updatedLimits,
            newCardsIgnoreReviewLimit: dcRes.newCardsIgnoreReviewLimit !== false,
            fsrs: fsrsEnabled,
            applyAllParentLimits: !!dcRes.applyAllParentLimits,
            fsrsReschedule: fsrsResched,
            fsrsHealthCheck: fsrsHealth
          });
        } catch (err) {
          self.toast("保存失败：" + (err && err.message ? err.message : String(err)), 4000);
          return false;
        }
        if (!silentToast) self.toast(fsrsResched ? "已保存并按新参数重新排程卡片" : "牌组与 FSRS 选项已保存");
        self.render();
        return true;
      }

      optCard.querySelector("#kaSaveDeckOpt").onclick = function () { saveAllDeckOptions(false); };
      fsrsCard.querySelector("#kaSaveFsrsOpt").onclick = function () { saveAllDeckOptions(false); };

      fsrsCard.querySelector("#kaFsrsHelpDecideBtn").onclick = function () {
        var ctx = getSimDraftContext();
        self._openOptimalRetentionModal(ctx, function (chosenRetention) {
          if (activeRetTab === "deck") {
            deckRetention = chosenRetention;
          } else {
            presetRetention = chosenRetention;
          }
          syncRetUi();
          setStatus("已填入推荐保留率 " + formatRetPct(chosenRetention) + "，请点击「保存牌组与 FSRS 设置」生效。");
        });
      };

      fsrsCard.querySelector("#kaEvalFsrs").onclick = function () {
        try {
          var pArr = parseParamsText(false);
          var searchStr = getCurrentSearchStr();
          var defaultWeights = (dcRes.defaults && dcRes.defaults.config && dcRes.defaults.config.fsrsParams6) || [];
          var evalParams = pArr.length >= 17 ? pArr : defaultWeights;
          if (!evalParams.length) {
            throw new Error("未读取到默认 FSRS 参数");
          }
          // Single-threaded WASM cannot safely run cross-validated evaluate_params;
          // evaluate_params_legacy evaluates the exact weights in milliseconds.
          var ev = self.backend.call("evaluate_params_legacy", { params: evalParams, search: searchStr, ignoreRevlogsBeforeMs: 0 });
          var label = pArr.length >= 17 ? "自定义参数评估" : "默认参数评估";
          var msg = label + "：Log Loss = " + Number(ev.logLoss).toFixed(4) + " · RMSE = " + (Number(ev.rmseBins) * 100).toFixed(2) + "%";
          setStatus(msg);
          self.toast(msg);
        } catch (err) {
          var em = err && err.message ? err.message : String(err);
          setStatus("无法评估参数：" + em, true);
          self.toast(em, 3600);
        }
      };

      function extractFsrsItems(searchStr) {
        var q = searchStr ? ("(" + searchStr + ") prop:reps>0") : "prop:reps>0";
        var cids = [];
        try {
          cids = self.backend.call("search_cards", { search: q, order: { none: {} } }) || [];
        } catch (_) {
          try { cids = self.backend.call("search_cards", { search: searchStr || "", order: { none: {} } }) || []; } catch (__) {}
        }
        var items = [];
        for (var i = 0; i < cids.length; i++) {
          var st;
          try { st = self.backend.call("card_stats", { cid: cids[i] }); } catch (_) { continue; }
          var revlog = st && st.revlog;
          if (!revlog || revlog.length < 2) continue;
          var sorted = revlog.slice().sort(function (a, b) { return Number(a.time) - Number(b.time); });
          var seq = [];
          var prevDay = null;
          var sameDayCount = 0;
          for (var j = 0; j < sorted.length; j++) {
            var e = sorted[j];
            var rating = Number(e.buttonChosen) || 0;
            if (rating < 1 || rating > 4) continue;
            // Skip manual rescheduling entries (reviewKind === 4)
            if (e.reviewKind === 4 || e.reviewKind === "MANUAL") continue;
            // Anki day rollover at 04:00 local time
            var day = Math.floor((Number(e.time) * 1000 - 4 * 3600 * 1000) / 86400000);
            if (prevDay === null) {
              seq.push([rating, 0]);
              prevDay = day;
              sameDayCount = 1;
            } else if (day === prevDay) {
              if (sameDayCount < 3) {
                seq.push([rating, 0]);
                sameDayCount++;
              }
            } else {
              seq.push([rating, Math.max(1, day - prevDay)]);
              prevDay = day;
              sameDayCount = 1;
            }
          }
          if (seq.length >= 2) items.push(seq);
        }
        return items;
      }

      function runFsrsWorker(items, onProgress) {
        return new Promise(function (resolve, reject) {
          if (typeof Worker === "undefined") {
            reject(new Error("当前浏览器不支持 Web Worker 后台计算"));
            return;
          }
          var workerUrl = self.baseUrl + "fsrs-worker.js";
          var blobUrl = null;
          var worker = null;

          function cleanup() {
            if (worker) {
              try { worker.terminate(); } catch (_) {}
              worker = null;
            }
            if (blobUrl) {
              try { URL.revokeObjectURL(blobUrl); } catch (_) {}
              blobUrl = null;
            }
          }

          function bindAndRun(url) {
            try {
              worker = new Worker(url);
            } catch (err) {
              cleanup();
              reject(err);
              return;
            }
            var jobId = Date.now() + "_" + Math.random().toString(36).slice(2);
            worker.onmessage = function (ev) {
              var msg = ev.data || {};
              if (msg.jobId !== jobId) return;
              if (msg.type === "progress" && typeof onProgress === "function") {
                onProgress(msg);
              } else if (msg.type === "done") {
                cleanup();
                resolve(msg.result);
              } else if (msg.type === "error") {
                cleanup();
                reject(new Error(msg.error || "优化计算失败"));
              }
            };
            worker.onerror = function (err) {
              cleanup();
              reject(new Error((err && err.message) || "后台 Worker 加载失败"));
            };
            worker.postMessage({ type: "optimize", jobId: jobId, items: items, opts: {} });
          }

          // Fetch through window.fetch so main-site Cache Storage interceptor can serve fsrs-worker.js offline
          if (typeof fetch === "function" && typeof Blob === "function" && typeof URL === "function" && URL.createObjectURL) {
            fetchWithTimeout(workerUrl, {}, 20000).then(function (r) {
              if (!r.ok) throw new Error("Worker 脚本加载失败: " + r.status);
              return r.text();
            }).then(function (code) {
              blobUrl = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
              bindAndRun(blobUrl);
            }).catch(function () {
              // Fallback to direct Worker URL if fetch/Blob creation fails
              if (blobUrl) {
                try { URL.revokeObjectURL(blobUrl); } catch (_) {}
                blobUrl = null;
              }
              bindAndRun(workerUrl);
            });
          } else {
            bindAndRun(workerUrl);
          }
        });
      }

      function verifyWithWasm(searchStr, fittedParams) {
        var defParams = (dcRes.defaults && dcRes.defaults.config && dcRes.defaults.config.fsrsParams6) || [];
        if (!defParams.length) return null;
        try {
          var before = self.backend.call("evaluate_params_legacy", { params: defParams, search: searchStr, ignoreRevlogsBeforeMs: 0 });
          var after = self.backend.call("evaluate_params_legacy", { params: fittedParams, search: searchStr, ignoreRevlogsBeforeMs: 0 });
          return { before: before, after: after };
        } catch (_) {
          return null;
        }
      }

      fsrsCard.querySelector("#kaFitFsrs").onclick = function () {
        var btn = fsrsCard.querySelector("#kaFitFsrs");
        btn.disabled = true;
        btn.textContent = "正在提取复习记录…";
        var searchStr = getCurrentSearchStr();
        setTimeout(function () {
          var items = extractFsrsItems(searchStr);
          var longReviews = 0;
          for (var i = 0; i < items.length; i++) {
            for (var j = 1; j < items[i].length; j++) {
              if (items[i][j][1] > 0) longReviews++;
            }
          }
          if (items.length < 10 || longReviews < 20) {
            var lowMsg = "当前预设有效复习记录不足（有效卡片 " + items.length + " 张 / 跨天复习 " + longReviews + " 次），暂无需优化，继续使用默认参数即可。";
            setStatus(lowMsg, false);
            self.toast(lowMsg, 3600);
            btn.disabled = false;
            btn.textContent = "优化当前预设";
            return;
          }

          btn.textContent = "后台优化中…";
          setStatus("正在后台线程拟合 FSRS-6 参数（" + items.length + " 张卡片 / " + longReviews + " 次跨天复习）…");
          runFsrsWorker(items, function (p) {
            var pct = Math.round((p.epoch / p.epochs) * 100);
            setStatus("正在后台线程优化 FSRS-6 参数：" + pct + "%（第 " + p.epoch + "/" + p.epochs + " 轮，Loss = " + Number(p.bestLoss).toFixed(4) + "）…");
          }).then(function (fit) {
            if (!fit || !fit.ok || !fit.params || fit.params.length !== 21) {
              setStatus("当前预设有效复习记录不足，均保持默认参数。", false);
              return;
            }
            var check = fsrsHealth ? verifyWithWasm(searchStr, fit.params) : null;
            var healthFailed = !!(check && check.after.logLoss > check.before.logLoss + 1e-4);

            cfg.fsrsParams6 = fit.params;
            paramsInput.value = fit.params.map(function (x) { return Number(x).toFixed(4); }).join(", ");

            var metricStr = "";
            if (check) {
              var bL = Number(check.before.logLoss);
              var aL = Number(check.after.logLoss);
              var pctDiff = bL > 0 ? ((aL - bL) / bL * 100) : 0;
              metricStr = " · 官方校验 Log Loss：" + bL.toFixed(4) + " → " + aL.toFixed(4) +
                "（" + (pctDiff <= 0 ? pctDiff.toFixed(1) : "+" + pctDiff.toFixed(1)) + "%）· RMSE：" +
                (Number(check.before.rmseBins) * 100).toFixed(2) + "% → " +
                (Number(check.after.rmseBins) * 100).toFixed(2) + "%";
            }
            var msg = "后台优化完成（耗时 " + fit.elapsedMs + "ms，" + fit.itemsCount + " 张卡 / " + fit.reviewCount + " 次跨天复习）" +
              metricStr +
              (healthFailed ? "（⚠ 健康检查未通过：拟合结果未优于默认参数，建议点 ↺ 恢复默认）" : (fsrsHealth ? "（健康检查通过 ✓）" : "")) +
              "。请点击「保存牌组与 FSRS 设置」生效。";
            setStatus(msg, healthFailed);
            self.toast(healthFailed ? "优化完成，但未优于默认参数" : "FSRS-6 后台优化完成 ✓", 4000);
          }).catch(function (err) {
            var em = err && err.message ? err.message : String(err);
            setStatus("优化失败：" + em, true);
            self.toast("优化失败：" + em, 3600);
          }).finally(function () {
            btn.disabled = false;
            btn.textContent = "优化当前预设";
          });
        }, 25);
      };

      fsrsCard.querySelector("#kaFitAllFsrs").onclick = function () {
        var btn = fsrsCard.querySelector("#kaFitAllFsrs");
        btn.disabled = true;
        btn.textContent = "正在检查所有预设…";
        setTimeout(function () {
          var idx = 0;
          var optimized = 0;
          var totalItems = 0;
          var totalReviews = 0;
          var failedHealth = 0;

          function stepNext() {
            if (idx >= allConfigs.length) {
              btn.disabled = false;
              btn.textContent = "优化所有预设";
              if (optimized > 0) {
                var okMsg = "已后台优化 " + optimized + " / " + allConfigs.length + " 个预设（共 " + totalItems + " 张卡 / " + totalReviews + " 次跨天复习" +
                  (failedHealth ? "，其中 " + failedHealth + " 个健康检查未通过" : "，健康检查全部通过 ✓") +
                  "）。点击「保存牌组与 FSRS 设置」即可写入。";
                setStatus(okMsg, failedHealth > 0);
                self.toast("已优化 " + optimized + " / " + allConfigs.length + " 个预设", 4000);
              } else {
                var noneMsg = "已检查全部 " + allConfigs.length + " 个预设（有效卡片 " + totalItems + " 张 / 跨天复习 " + totalReviews + " 次）：复习记录尚不足，均保持默认参数。";
                setStatus(noneMsg, false);
                self.toast(noneMsg, 3600);
              }
              return;
            }
            var w = allConfigs[idx++].config;
            if (!w || !w.config) { stepNext(); return; }
            var c = w.config;
            var q = (c.paramSearch && c.paramSearch.trim())
              ? c.paramSearch.trim()
              : ('preset:"' + String(w.name || "").replace(/"/g, '\\"') + '" -is:suspended');
            var items = extractFsrsItems(q);
            var longReviews = 0;
            for (var i = 0; i < items.length; i++) {
              for (var j = 1; j < items[i].length; j++) {
                if (items[i][j][1] > 0) longReviews++;
              }
            }
            totalItems += items.length;
            totalReviews += longReviews;
            if (items.length < 10 || longReviews < 20) {
              stepNext();
              return;
            }
            btn.textContent = "正在优化预设 " + idx + "/" + allConfigs.length + "…";
            setStatus("正在后台优化预设「" + (w.name || "默认") + "」（" + items.length + " 张卡 / " + longReviews + " 次跨天复习）…");
            runFsrsWorker(items).then(function (fit) {
              if (fit && fit.ok && fit.params && fit.params.length === 21) {
                var check = fsrsHealth ? verifyWithWasm(q, fit.params) : null;
                if (check && check.after.logLoss > check.before.logLoss + 1e-4) failedHealth++;
                c.fsrsParams6 = fit.params;
                if (w.id === cfgWrap.id) {
                  paramsInput.value = fit.params.map(function (x) { return Number(x).toFixed(4); }).join(", ");
                }
                optimized++;
              }
            }).catch(function () {}).finally(stepNext);
          }

          stepNext();
        }, 25);
      };

      fsrsCard.querySelector("#kaFsrsSimBtn").onclick = function () {
        var ctx = getSimDraftContext();
        self._openFsrsSimulatorModal(ctx, function (chosenRetention) {
          if (activeRetTab === "deck") deckRetention = chosenRetention;
          else presetRetention = chosenRetention;
          syncRetUi();
          setStatus("已将模拟器选定保留率 " + formatRetPct(chosenRetention) + " 填入，记得保存。");
        });
      };
    }

    // 2. AnkiDroid Preferences
    var prefCard = document.createElement("div");
    prefCard.className = "ka-card";
    prefCard.innerHTML =
      '<h3>偏好设置 (AnkiDroid)</h3>' +
      '<label class="ka-qt-check"><input type="checkbox" id="kaPrefTwo" ' + (this.prefs.twoButtons ? "checked" : "") + '> 两键评分（重来 / 良好，关闭则显示 4 键）</label>' +
      '<label class="ka-qt-check"><input type="checkbox" id="kaPrefTts" ' + (this.prefs.autoTts ? "checked" : "") + '> 翻卡自动朗读 (ja-JP)</label>' +
      '<label class="ka-qt-check"><input type="checkbox" id="kaPrefSwipe" ' + (this.prefs.swipeScore ? "checked" : "") + '> 左滑重来 / 右滑良好手势</label>' +
      '<label class="ka-qt-check"><input type="checkbox" id="kaPrefWb" ' + (this.prefs.showWhiteboard ? "checked" : "") + '> 默认展开白板</label>' +
      '<label class="ka-field-label" style="margin-top:8px">单次学习限时提醒（分钟）<input class="ka-input" type="number" id="kaPrefTimebox" value="' + (this.prefs.timeboxMins || 30) + '"></label>' +
      '<button class="ka-btn primary" id="kaSavePrefs" style="margin-top:6px">保存偏好</button>';
    prefCard.querySelector("#kaSavePrefs").onclick = function () {
      self.prefs.twoButtons = prefCard.querySelector("#kaPrefTwo").checked;
      self.prefs.autoTts = prefCard.querySelector("#kaPrefTts").checked;
      self.prefs.swipeScore = prefCard.querySelector("#kaPrefSwipe").checked;
      self.prefs.showWhiteboard = prefCard.querySelector("#kaPrefWb").checked;
      self.prefs.timeboxMins = Number(prefCard.querySelector("#kaPrefTimebox").value) || 30;
      savePrefs(self.prefs);
      self.toast("偏好设置已保存");
    };
    host.appendChild(prefCard);

    // 3. Tools, Import/Export, Cloud Sync, Note Types
    var toolCard = document.createElement("div");
    toolCard.className = "ka-card";
    toolCard.innerHTML =
      '<h3>同步、模板与集合维护</h3>' +
      '<div class="ka-row">' +
      '<button class="ka-btn" id="kaTplBtn">管理笔记类型与卡片模板</button>' +
      '<button class="ka-btn" id="kaCheckDbBtn">检查数据库</button>' +
      '<button class="ka-btn" id="kaCheckMediaBtn">检查媒体</button>' +
      '<button class="ka-btn" id="kaEmptyCardsBtn">检查空白卡片</button>' +
      '<button class="ka-btn" id="kaExportColBtn">导出完整备份 (.colpkg)</button>' +
      '<button class="ka-btn" id="kaSyncUpBtn">上传至 kotiya 云端</button>' +
      '<button class="ka-btn" id="kaSyncDownBtn">从云端恢复</button>' +
      '<button class="ka-btn" id="kaSyncManageBtn">🗂 管理云同步</button>' +
      '</div>';
    toolCard.querySelector("#kaTplBtn").onclick = function () { self._openNotetypesModal(); };
    toolCard.querySelector("#kaCheckDbBtn").onclick = function () {
      var probs = self.backend.call("check_database") || [];
      self.toast(probs.length ? "发现问题：" + probs.join("; ") : "数据库检查正常 ✓");
    };
    toolCard.querySelector("#kaCheckMediaBtn").onclick = function () {
      var res = self.backend.call("check_media");
      self.toast("检查完成：未使用 " + (res.unused ? res.unused.length : 0) + " 个，缺失 " + (res.missing ? res.missing.length : 0) + " 个");
    };
    toolCard.querySelector("#kaEmptyCardsBtn").onclick = function () {
      var rep = self.backend.call("get_empty_cards");
      self.toast("空白卡片：" + (rep.cards ? rep.cards.length : 0) + " 张");
    };
    toolCard.querySelector("#kaExportColBtn").onclick = function () { self.openExportModal(); };
    toolCard.querySelector("#kaSyncUpBtn").onclick = function () { self.syncCloudUp(); };
    toolCard.querySelector("#kaSyncDownBtn").onclick = function () { self.syncCloudDown(); };
    toolCard.querySelector("#kaSyncManageBtn").onclick = function () { self.openCloudSyncManagerModal(); };
    host.appendChild(toolCard);
  };

  // ---------- Import / Export / Sync ----------
  KotiyaAnkiApp.prototype.handlePackageImport = function (file) {
    var self = this;
    if (this._tabReadOnly) { this.toast("本页只读，请在原标签页导入或点顶部横幅接管", 3500); return; }
    if (this._syncBusy || this._opBusy) { this.toast("正在同步/导入中，请等当前操作完成后再导入"); return; }
    if (!file || !file.size) { this.toast("文件为空，无法导入"); return; }
    if (!/\.(apkg|colpkg|txt|csv|tsv)$/i.test(file.name)) {
      this.toast("不支持的文件类型，仅支持 .apkg / .colpkg / .txt / .csv / .tsv");
      return;
    }
    if (/\.colpkg$/i.test(file.name) && !this._colpkgImportConfirmed) {
      this._openModal("⚠ 导入 .colpkg 将替换整个牌库", function (body, close) {
        var warn = document.createElement("div");
        warn.className = "ka-sync-warn";
        warn.innerHTML = "文件 <b>" + escHtml(file.name) + "</b> 是完整牌库包，导入会<b>完全替换</b>当前本地全部卡片与媒体，无法撤销。建议先导出一份本地备份。";
        body.appendChild(warn);
        var row = document.createElement("div");
        row.className = "ka-row";
        row.style.marginTop = "8px";
        row.innerHTML =
          '<button class="ka-btn danger" id="kaColpkgImportOk">确认替换导入</button>' +
          '<button class="ka-btn" id="kaColpkgImportBackup">💾 先导本地备份</button>' +
          '<button class="ka-btn" id="kaColpkgImportCancel">取消</button>';
        row.querySelector("#kaColpkgImportOk").onclick = function () {
          close();
          self._colpkgImportConfirmed = true;
          try { self.handlePackageImport(file); } finally { self._colpkgImportConfirmed = false; }
        };
        row.querySelector("#kaColpkgImportBackup").onclick = function () { self.exportColpkg(); };
        row.querySelector("#kaColpkgImportCancel").onclick = close;
        body.appendChild(row);
      });
      return;
    }
    if (!this._acquireOp("import")) { this.toast("正在同步/导入中，请稍候…"); return; }
    var path = "/tmp/" + Date.now() + "-" + file.name.replace(/[^\w.\-]/g, "_");
    var isColpkg = /\.colpkg$/i.test(file.name);
    var ui = this._openSyncProgressModal("📥 正在导入文件", [
      "读取本地文件",
      isColpkg ? "校验并替换完整牌库 (.colpkg)" : "解析并导入笔记/媒体",
      "保存数据到本机缓存"
    ]);
    ui.setStep(0, "active", file.name + " · " + this._formatBytes(file.size));
    ui.setProgress(0, 0, 0, "正在读取文件…");

    var activeStep = 0;
    file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      ui.setStep(0, "done", file.name + " · " + self._formatBytes(bytes.byteLength));
      activeStep = 1;
      ui.setStep(1, "active", isColpkg ? "正在校验压缩包并恢复牌库…" : "正在导入（大文件约需 5～30 秒）…");
      ui.setProgress(0, 0, 0, "正在导入数据…");

      return new Promise(function (resolve) {
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(function () { setTimeout(resolve, 40); });
        } else {
          setTimeout(resolve, 40);
        }
      }).then(function () {
        if (isColpkg) {
          return self._restoreColpkgBytes(bytes).then(function (stats) {
            ui.setStep(1, "done", stats.cardCount + " 张卡 · 媒体 " + stats.mediaCount + " 个");
            activeStep = 2;
            ui.setStep(2, "done", "已保存并刷新界面");
            ui.finish(true, "已从 .colpkg 恢复完整牌库（" + stats.cardCount + " 张卡，媒体 " + stats.mediaCount + " 个）。");
          });
        }
        self.vfs.writeFile(path, bytes);
        var summaryMsg = "";
        try {
          if (/\.apkg$/i.test(file.name)) {
            var rep = self.backend.call("import_anki_package", { packagePath: path });
            var n = rep.log ? rep.log.foundNotes : 0;
            summaryMsg = "导入成功：新增/更新笔记 " + n + " 条。";
            ui.setStep(1, "done", "笔记 " + n + " 条");
          } else {
            var nts = self.backend.call("get_notetype_names") || [];
            var basicNt = nts.find(function (x) { return x.name === "问答题"; }) || nts[0];
            if (!basicNt) throw new Error("牌库里没有笔记类型，无法导入文本");
            var meta = self.backend.call("get_csv_metadata", { path: path, delimiter: 0, notetypeId: basicNt.id, deckId: self.currentDeckId || 1, isHtml: false });
            var res = self.backend.call("import_csv", { path: path, metadata: meta });
            var cn = res.log ? res.log.foundNotes : 0;
            summaryMsg = "导入文本成功：笔记 " + cn + " 条。";
            ui.setStep(1, "done", "笔记 " + cn + " 条");
          }
        } finally {
          self.vfs.deletePath(path);
        }
        activeStep = 2;
        ui.setStep(2, "active", "正在持久化到本地…");
        return self.vfs.flush().then(function () {
          self._resetNavState();
          self.loadQueue();
          self.render();
          ui.setStep(2, "done", "已保存");
          ui.finish(true, summaryMsg);
        });
      });
    }).catch(function (err) {
      var msg = err && err.message ? err.message : String(err);
      ui.setStep(activeStep, "error", msg);
      ui.finish(false, "导入失败：" + msg);
    }).then(function () { self._releaseOp("import"); });
  };

  KotiyaAnkiApp.prototype.exportApkg = function (deckId, name) {
    try {
      var bytes = this._exportApkgBytes({
        deckVal: deckId || "all",
        withScheduling: true,
        withDeckConfigs: false,
        withMedia: true,
        legacy: false
      });
      this._downloadBlob(bytes, (name || "deck") + ".apkg", "application/octet-stream");
    } catch (err) {
      this.toast("导出牌组失败：" + (err && err.message ? err.message : String(err)));
    }
  };

  KotiyaAnkiApp.prototype._exportColpkgBytes = function (opts) {
    opts = opts || {};
    var includeMedia = opts.includeMedia !== false;
    var legacy = !!opts.legacy;
    var out = "/tmp/collection-" + Date.now() + ".colpkg";
    try {
      this.backend.call("export_collection_package", { outPath: out, includeMedia: includeMedia, legacy: legacy });
      this.backend.collectionOpen = false;
      var bytes = this.vfs.readFile(out);
      if (!bytes || !bytes.byteLength) throw new Error("导出 .colpkg 为空");
      return bytes;
    } finally {
      this.vfs.deletePath(out);
      this.backend.collectionOpen = false;
      try {
        this.backend.openCollection();
      } catch (e) {
        console.warn("[kotiya-anki] reopen after export failed:", e);
      }
      if (this.pyHost && this.pyHost.py) {
        try {
          this.pyHost.py.runPython(
            "import aqt\n" +
            "if getattr(aqt, 'mw', None) is not None:\n" +
            "    aqt.mw.col = None\n" +
            "    aqt.mw.attach_collection()\n"
          );
        } catch (_) {}
      }
    }
  };

  KotiyaAnkiApp.prototype._exportLimitForDeck = function (deckVal) {
    if (!deckVal || deckVal === "all") return { wholeCollection: {} };
    var did = Number(deckVal);
    return isFinite(did) && did > 0 ? { deckId: did } : { wholeCollection: {} };
  };

  KotiyaAnkiApp.prototype._exportApkgBytes = function (opts) {
    opts = opts || {};
    var out = "/tmp/deck-" + Date.now() + ".apkg";
    try {
      this.backend.call("export_anki_package", {
        outPath: out,
        options: {
          withScheduling: opts.withScheduling !== false,
          withDeckConfigs: !!opts.withDeckConfigs,
          withMedia: opts.withMedia !== false,
          legacy: !!opts.legacy
        },
        limit: this._exportLimitForDeck(opts.deckVal)
      });
      var bytes = this.vfs.readFile(out);
      if (!bytes || !bytes.byteLength) throw new Error("导出 .apkg 为空");
      return bytes;
    } finally {
      this.vfs.deletePath(out);
    }
  };

  KotiyaAnkiApp.prototype._exportNoteTxtBytes = function (opts) {
    opts = opts || {};
    var out = "/tmp/notes-" + Date.now() + ".txt";
    try {
      this.backend.call("export_note_csv", {
        outPath: out,
        withHtml: opts.withHtml !== false,
        withTags: opts.withTags !== false,
        withDeck: !!opts.withDeck,
        withNotetype: !!opts.withNotetype,
        withGuid: !!opts.withGuid,
        limit: this._exportLimitForDeck(opts.deckVal)
      });
      var bytes = this.vfs.readFile(out);
      if (!bytes) throw new Error("导出笔记文本失败");
      return bytes;
    } finally {
      this.vfs.deletePath(out);
    }
  };

  KotiyaAnkiApp.prototype._exportCardTxtBytes = function (opts) {
    opts = opts || {};
    var out = "/tmp/cards-" + Date.now() + ".txt";
    try {
      this.backend.call("export_card_csv", {
        outPath: out,
        withHtml: opts.withHtml !== false,
        limit: this._exportLimitForDeck(opts.deckVal)
      });
      var bytes = this.vfs.readFile(out);
      if (!bytes) throw new Error("导出卡片文本失败");
      return bytes;
    } finally {
      this.vfs.deletePath(out);
    }
  };

  KotiyaAnkiApp.prototype.exportColpkg = function (opts) {
    try {
      var bytes = this._exportColpkgBytes(opts);
      this._downloadBlob(bytes, "kotiya-anki-backup.colpkg", "application/octet-stream");
    } catch (err) {
      this.toast("导出备份失败：" + (err && err.message ? err.message : String(err)));
    }
  };

  KotiyaAnkiApp.prototype.openExportModal = function () {
    var self = this;
    var decks = [];
    try {
      decks = this.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || [];
    } catch (_) {}

    var savedExport = {};
    try { savedExport = JSON.parse(localStorage.getItem("kotiya-anki-export-prefs") || "{}") || {}; } catch (_) {}
    var state = Object.assign({
      format: "colpkg",
      deckVal: "all",
      colMedia: true,
      colLegacy: false,
      apkgScheduling: true,
      apkgDeckConfigs: false,
      apkgMedia: true,
      apkgLegacy: false,
      noteHtml: true,
      noteTags: true,
      noteDeck: false,
      noteNotetype: false,
      noteGuid: false,
      cardHtml: true
    }, savedExport);
    function saveExportPrefs() {
      try {
        localStorage.setItem("kotiya-anki-export-prefs", JSON.stringify(state));
      } catch (_) {}
    }

    this._openModal("导出", function (body, close) {
      var form = document.createElement("div");
      form.className = "ka-export-form";

      // Format selector
      var fmtField = document.createElement("div");
      fmtField.className = "ka-export-field";
      var fmtLabel = document.createElement("div");
      fmtLabel.className = "ka-export-label";
      fmtLabel.textContent = "导出格式";
      var fmtSel = document.createElement("select");
      fmtSel.className = "ka-export-select";
      fmtSel.id = "kaExportFormat";
      [
        { v: "colpkg", t: "Anki 集合文件 (.colpkg)" },
        { v: "apkg", t: "Anki 牌组包 (.apkg)" },
        { v: "notes_txt", t: "纯文本格式的笔记 (.txt)" },
        { v: "cards_txt", t: "纯文本格式的卡片 (.txt)" }
      ].forEach(function (it) {
        var opt = document.createElement("option");
        opt.value = it.v;
        opt.textContent = it.t;
        fmtSel.appendChild(opt);
      });
      fmtSel.value = state.format || "colpkg";
      fmtField.appendChild(fmtLabel);
      fmtField.appendChild(fmtSel);
      form.appendChild(fmtField);

      // Deck selector (for apkg / txt)
      var deckField = document.createElement("div");
      deckField.className = "ka-export-field";
      var deckLabel = document.createElement("div");
      deckLabel.className = "ka-export-label";
      deckLabel.textContent = "包括";
      var deckSel = document.createElement("select");
      deckSel.className = "ka-export-select";
      deckSel.id = "kaExportDeck";
      var allOpt = document.createElement("option");
      allOpt.value = "all";
      allOpt.textContent = "全部牌组";
      deckSel.appendChild(allOpt);
      decks.forEach(function (d) {
        var opt = document.createElement("option");
        opt.value = String(d.id);
        opt.textContent = d.name;
        deckSel.appendChild(opt);
      });
      deckSel.value = String(state.deckVal || "all");
      if (deckSel.value !== String(state.deckVal || "all")) {
        state.deckVal = "all";
        deckSel.value = "all";
        saveExportPrefs();
      }
      deckField.appendChild(deckLabel);
      deckField.appendChild(deckSel);
      form.appendChild(deckField);

      // Dynamic options container
      var incField = document.createElement("div");
      incField.className = "ka-export-field";
      var incLabel = document.createElement("div");
      incLabel.className = "ka-export-label";
      incLabel.textContent = "包含：";
      var checksBox = document.createElement("div");
      checksBox.className = "ka-export-checks";
      incField.appendChild(incLabel);
      incField.appendChild(checksBox);
      form.appendChild(incField);

      function addCheck(key, labelText) {
        var lbl = document.createElement("label");
        lbl.className = "ka-export-check";
        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = !!state[key];
        cb.dataset.key = key;
        cb.onchange = function () { state[key] = cb.checked; saveExportPrefs(); };
        var span = document.createElement("span");
        span.textContent = labelText;
        lbl.appendChild(cb);
        lbl.appendChild(span);
        checksBox.appendChild(lbl);
      }

      function renderOptions() {
        checksBox.innerHTML = "";
        deckField.style.display = state.format === "colpkg" ? "none" : "grid";
        if (state.format === "colpkg") {
          addCheck("colMedia", "包含媒体文件");
          addCheck("colLegacy", "支持较旧的 Anki 版本 (较慢/导出文件较大)");
        } else if (state.format === "apkg") {
          addCheck("apkgScheduling", "包含学习进度信息");
          addCheck("apkgDeckConfigs", "包含牌组预设");
          addCheck("apkgMedia", "包含媒体文件");
          addCheck("apkgLegacy", "支持较旧的 Anki 版本 (较慢/导出文件较大)");
        } else if (state.format === "notes_txt") {
          addCheck("noteHtml", "包含 HTML 和媒体引用");
          addCheck("noteTags", "包含标签");
          addCheck("noteDeck", "包含牌组名称");
          addCheck("noteNotetype", "包含笔记类型名称");
          addCheck("noteGuid", "包含唯一标识符");
        } else if (state.format === "cards_txt") {
          addCheck("cardHtml", "包含 HTML 和媒体引用");
        }
      }

      fmtSel.onchange = function () {
        state.format = fmtSel.value;
        saveExportPrefs();
        renderOptions();
      };
      deckSel.onchange = function () {
        state.deckVal = deckSel.value;
        saveExportPrefs();
      };
      renderOptions();

      // Footer buttons matching AnkiDroid screenshot
      var actions = document.createElement("div");
      actions.className = "ka-export-actions";
      var cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "ka-export-text-btn";
      cancelBtn.textContent = "取消";
      cancelBtn.onclick = close;

      var exportBtn = document.createElement("button");
      exportBtn.type = "button";
      exportBtn.className = "ka-export-text-btn";
      exportBtn.id = "kaExportSubmitBtn";
      exportBtn.textContent = "导出";
      exportBtn.onclick = function () {
        var deckName = "collection";
        if (state.deckVal !== "all") {
          var found = decks.find(function (d) { return String(d.id) === String(state.deckVal); });
          if (found && found.name) deckName = found.name.replace(/[\\/:*?"<>|]/g, "_");
        }
        var formatLabelMap = {
          colpkg: "Anki 集合文件 (.colpkg)",
          apkg: "Anki 牌组包 (.apkg)",
          notes_txt: "纯文本格式的笔记 (.txt)",
          cards_txt: "纯文本格式的卡片 (.txt)"
        };
        var taskDesc = formatLabelMap[state.format] || state.format;
        if (state.format !== "colpkg") {
          taskDesc += " · " + (state.deckVal === "all" ? "全部牌组" : deckName);
        }

        close();
        var ui = self._openSyncProgressModal("📦 正在导出", [
          "准备导出参数",
          "生成导出文件（大牌库含媒体约需 5～30 秒）",
          "保存到本机"
        ]);
        ui.setStep(0, "done", taskDesc);
        ui.setStep(1, "active", "正在打包数据，请勿关闭页面…");
        ui.setProgress(0, 0, 0, "正在打包导出文件…");

        var doExport = function () {
          try {
            var bytes, filename, mime;
            if (state.format === "colpkg") {
              bytes = self._exportColpkgBytes({ includeMedia: state.colMedia, legacy: state.colLegacy });
              filename = "kotiya-anki-backup.colpkg";
              mime = "application/octet-stream";
            } else if (state.format === "apkg") {
              bytes = self._exportApkgBytes({
                deckVal: state.deckVal,
                withScheduling: state.apkgScheduling,
                withDeckConfigs: state.apkgDeckConfigs,
                withMedia: state.apkgMedia,
                legacy: state.apkgLegacy
              });
              filename = (state.deckVal === "all" ? "kotiya-all-decks" : deckName) + ".apkg";
              mime = "application/octet-stream";
            } else if (state.format === "notes_txt") {
              bytes = self._exportNoteTxtBytes({
                deckVal: state.deckVal,
                withHtml: state.noteHtml,
                withTags: state.noteTags,
                withDeck: state.noteDeck,
                withNotetype: state.noteNotetype,
                withGuid: state.noteGuid
              });
              filename = (state.deckVal === "all" ? "kotiya-notes" : deckName + "-notes") + ".txt";
              mime = "text/plain;charset=utf-8";
            } else {
              bytes = self._exportCardTxtBytes({
                deckVal: state.deckVal,
                withHtml: state.cardHtml
              });
              filename = (state.deckVal === "all" ? "kotiya-cards" : deckName + "-cards") + ".txt";
              mime = "text/plain;charset=utf-8";
            }

            var sizeText = self._formatBytes(bytes.byteLength);
            ui.setStep(1, "done", filename + " · " + sizeText);
            ui.setStep(2, "active", "正在触发浏览器下载…");

            var dlUrl = self._downloadBlob(bytes, filename, mime, 10 * 60 * 1000);
            ui.setStep(2, "done", "已发起下载");
            ui.finish(true, "已生成 " + filename + "（" + sizeText + "）。如果浏览器没有自动弹出保存提示，请点击下方「立即下载文件」。");

            // Add an explicit user-gesture download button inside the finished modal for WebViews/mobile Safari
            var modals = document.querySelectorAll("#kotiyaAnkiQtModals .ka-sync-progress");
            var wrap = modals.length ? modals[modals.length - 1] : null;
            if (wrap && dlUrl) {
              var manualRow = document.createElement("div");
              manualRow.className = "ka-row";
              manualRow.style.justifyContent = "flex-start";
              var manualA = document.createElement("a");
              manualA.className = "ka-btn primary";
              manualA.href = dlUrl;
              manualA.download = filename;
              manualA.rel = "noopener";
              manualA.textContent = "⬇ 立即下载文件（" + sizeText + "）";
              manualA.onclick = function (ev) {
                ev.preventDefault();
                self._downloadBlob(bytes, filename, mime, 10 * 60 * 1000);
              };
              manualRow.appendChild(manualA);
              var summaryEl = wrap.querySelector(".ka-sync-summary");
              if (summaryEl && summaryEl.parentNode) {
                summaryEl.parentNode.insertBefore(manualRow, summaryEl.nextSibling);
              } else {
                wrap.appendChild(manualRow);
              }
            }
          } catch (err) {
            var msg = err && err.message ? err.message : String(err);
            ui.setStep(1, "error", msg);
            ui.finish(false, "导出失败：" + msg);
          }
        };

        // Ensure progress modal paints before synchronous WASM export blocks the main thread
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(function () { setTimeout(doExport, 60); });
        } else {
          setTimeout(doExport, 60);
        }
      };

      actions.appendChild(cancelBtn);
      actions.appendChild(exportBtn);
      form.appendChild(actions);
      body.appendChild(form);
    });
  };

  KotiyaAnkiApp.prototype._downloadBlob = function (bytes, filename, mime, revokeAfterMs) {
    var url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    try { a.click(); } catch (_) {}
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1000);
    setTimeout(function () {
      try { URL.revokeObjectURL(url); } catch (_) {}
    }, revokeAfterMs || 120000);
    return url;
  };

  // Shared sync space: the owner's two identities (account-name login and
  // admin email) map to ONE cloud space (the kotiya account's prefix) so
  // either login syncs the same deck. The backend RPC my_sync_space()
  // decides the mapping; without it (older backend) each account keeps its
  // own space. Resolution is cached per login uid.
  KotiyaAnkiApp.prototype._syncSpaceCache = function () {
    try { return JSON.parse(localStorage.getItem("kotiya-sync-space") || "null"); }
    catch (_) { return null; }
  };

  KotiyaAnkiApp.prototype._resolveSyncSpace = function () {
    var self = this;
    var u = null;
    try { u = JSON.parse(localStorage.getItem("kotiya-user") || "null"); } catch (_) {}
    if (!u || !u.token) return Promise.resolve(null);
    var ownUid = this._decodeJwtSub(u.token);
    if (!ownUid) return Promise.resolve(null);
    var cached = this._syncSpaceCache();
    if (cached && cached.forUid === ownUid && cached.spaceUid && cached.spaceName) {
      return Promise.resolve(cached);
    }
    // No usable cache: the space MUST be confirmed before any sync touches
    // the bucket. Falling back to the login uid silently forked the shared
    // space when the RPC failed (expired token / network blip), so refresh
    // the token first and abort the sync if the RPC still fails.
    return this._ensureFreshSyncAuth(120).then(function (auth) {
      return self._fetchWithTimeout(SUPABASE_URL + "/rest/v1/rpc/my_sync_space", {
        method: "POST",
        headers: {
          "apikey": SUPABASE_KEY,
          "Authorization": "Bearer " + auth.token,
          "Content-Type": "application/json"
        },
        body: "{}"
      }, 10000);
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (rows) {
      var row = Array.isArray(rows) ? rows[0] : rows;
      if (!row || typeof row.space_uid !== "string" || !row.space_uid ||
          typeof row.space_name !== "string" || !row.space_name) {
        throw new Error("同步空间返回不完整");
      }
      var space = { forUid: ownUid, spaceUid: row.space_uid, spaceName: row.space_name };
      try { localStorage.setItem("kotiya-sync-space", JSON.stringify(space)); } catch (_) {}
      return space;
    }).catch(function (err) {
      throw new Error("无法确认同步空间（" + (err && err.message ? err.message : "网络错误") +
        "），已停止同步以防写错账号，请检查网络后重试");
    });
  };

  KotiyaAnkiApp.prototype._getSyncAccount = function () {
    try {
      var u = JSON.parse(localStorage.getItem("kotiya-user") || "null");
      if (!u || !u.name) return null;
      var ownUid = u.token ? this._decodeJwtSub(u.token) : null;
      var cached = this._syncSpaceCache();
      if (ownUid && cached && cached.forUid === ownUid && cached.spaceName) {
        return { name: cached.spaceName, loginName: u.name, token: u.token, sharedSpace: cached.spaceUid !== ownUid };
      }
      return u;
    } catch (_) {
      return null;
    }
  };

  KotiyaAnkiApp.prototype._decodeJwtSub = function (token) {
    if (!token || typeof token !== "string") return null;
    try {
      var parts = token.split(".");
      if (parts.length < 2) return null;
      var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      var payload = JSON.parse(atob(b64));
      return (payload && typeof payload.sub === "string" && payload.sub) ? payload.sub : null;
    } catch (_) {
      return null;
    }
  };

  KotiyaAnkiApp.prototype._getSyncAuth = function () {
    var u = this._getSyncAccount();
    if (!u || !u.token) return null;
    var ownUid = this._decodeJwtSub(u.token);
    if (!ownUid) return null;
    var cached = this._syncSpaceCache();
    var uid = (cached && cached.forUid === ownUid && cached.spaceUid && cached.spaceName) ? cached.spaceUid : ownUid;
    return { name: u.name, token: u.token, uid: uid, ownUid: ownUid, prefix: uid + "/anki/" };
  };

  KotiyaAnkiApp.prototype._requireSyncAuth = function () {
    var auth = this._getSyncAuth();
    if (!auth) {
      throw new Error("登录状态已失效或缺少授权令牌，请重新登录主站后再试");
    }
    try {
      var parts = auth.token.split(".");
      var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      var exp = Number(JSON.parse(atob(b64)).exp) || 0;
      if (exp && exp * 1000 < Date.now() + 30000) {
        throw new Error("登录令牌即将过期，请刷新页面或重新登录主站后再同步");
      }
    } catch (err) {
      if (err && /即将过期/.test(err.message || "")) throw err;
    }
    return auth;
  };

  KotiyaAnkiApp.prototype._jwtExpMs = function (token) {
    try {
      var parts = String(token || "").split(".");
      var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      return (Number(JSON.parse(atob(b64)).exp) || 0) * 1000;
    } catch (_) {
      return 0;
    }
  };

  // Access tokens live ~1h and the main site only refreshes on permission
  // checks, so a long study session silently expires. Before syncing, ask the
  // main site (single-flight owner of the refresh_token) to renew when the
  // token is close to expiry, then re-read the fresh token from localStorage.
  // The study module never refreshes the token itself (rotation conflicts).
  KotiyaAnkiApp.prototype._ensureFreshSyncAuth = function (minValidSec) {
    var self = this;
    var auth = this._getSyncAuth();
    if (!auth) {
      return Promise.reject(new Error("登录状态已失效或缺少授权令牌，请重新登录主站后再试"));
    }
    var needMs = (minValidSec || 300) * 1000;
    var exp = this._jwtExpMs(auth.token);
    if (exp && exp - Date.now() > needMs) return Promise.resolve(auth);
    var hook = (typeof window !== "undefined") ? window.__kotiyaRefreshUserToken : null;
    if (typeof hook !== "function") {
      if (exp && exp - Date.now() > 30000) return Promise.resolve(auth);
      return Promise.reject(new Error("登录令牌已过期，请刷新页面或重新登录主站后再同步"));
    }
    return Promise.resolve().then(function () { return hook(); }).then(function () {
      var fresh = self._getSyncAuth();
      if (!fresh) throw new Error("登录状态已失效，请重新登录主站后再同步");
      var fexp = self._jwtExpMs(fresh.token);
      if (fexp && fexp - Date.now() <= Math.max(30000, needMs - 30000)) {
        throw new Error("登录令牌刷新失败，请重新登录主站后再同步");
      }
      return fresh;
    });
  };

  KotiyaAnkiApp.prototype._getSyncHeaders = function (extra, auth) {
    var a = auth || this._requireSyncAuth();
    var h = {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + a.token
    };
    if (extra) {
      Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    }
    return h;
  };

  KotiyaAnkiApp.prototype._syncObjectPath = function (uid, filePath) {
    return encodeURIComponent(uid) + "/anki/" + filePath;
  };

  KotiyaAnkiApp.prototype._syncObjectUrl = function (uid, filePath, bustCache) {
    return SUPABASE_DRIVE_OBJ + this._syncObjectPath(uid, filePath) + (bustCache ? "?t=" + Date.now() : "");
  };

  // Supabase Storage often answers a missing object with HTTP 400 plus a JSON
  // body like {"statusCode":"404","error":"not_found"}. Only that explicit
  // not_found counts as "cloud is empty"; any other 400/401/403 must stop the
  // sync instead of being mistaken for an empty cloud and overwriting it.
  KotiyaAnkiApp.prototype._isStorageNotFound = function (r) {
    if (!r) return Promise.resolve(false);
    if (r.status === 404) return Promise.resolve(true);
    if (r.status !== 400) return Promise.resolve(false);
    var read = (typeof r.clone === "function" ? r.clone() : r);
    if (!read || typeof read.text !== "function") return Promise.resolve(false);
    return read.text().then(function (txt) {
      try {
        var obj = JSON.parse(txt || "{}");
        return String(obj.statusCode) === "404" ||
          obj.error === "not_found" ||
          obj.code === "NoSuchKey";
      } catch (_) {
        return false;
      }
    }).catch(function () { return false; });
  };

  KotiyaAnkiApp.prototype._listCloudAnkiFiles = function (auth) {
    var self = this;
    var a = auth || this._requireSyncAuth();
    var all = [];
    function page(offset) {
      return self._fetchWithTimeout(SUPABASE_DRIVE_LIST, {
        method: "POST",
        headers: self._getSyncHeaders({ "Content-Type": "application/json" }, a),
        body: JSON.stringify({
          prefix: a.uid + "/anki",
          limit: 100,
          offset: offset,
          sortBy: { column: "name", order: "asc" }
        })
      }, 12000).then(function (r) {
        if (r.status === 404 || r.status === 400) {
          return self._isStorageNotFound(r).then(function (nf) {
            if (nf) return all;
            throw new Error("列出云端文件失败 (" + r.status + ")，已停止同步以防误覆盖");
          });
        }
        if (!r.ok) {
          return r.text().catch(function () { return ""; }).then(function (txt) {
            throw new Error("列出云端文件失败 (" + r.status + (txt ? ": " + txt.slice(0, 120) : "") + ")");
          });
        }
        return r.json().then(function (arr) {
          var rows = Array.isArray(arr) ? arr : [];
          all = all.concat(rows);
          // A full page may hide the target file; keep paging (cap 20 pages).
          if (rows.length >= 100 && offset < 2000) return page(offset + 100);
          return all;
        });
      });
    }
    return page(0);
  };

  KotiyaAnkiApp.prototype._listCloudPrefix = function (auth, prefix) {
    var self = this;
    var a = auth || this._requireSyncAuth();
    var all = [];
    function page(offset) {
      return self._fetchWithTimeout(SUPABASE_DRIVE_LIST, {
        method: "POST",
        headers: self._getSyncHeaders({ "Content-Type": "application/json" }, a),
        body: JSON.stringify({
          prefix: prefix, limit: 100, offset: offset,
          sortBy: { column: "name", order: "asc" }
        })
      }, 12000).then(function (r) {
        if (!r.ok) {
          return self._isStorageNotFound(r).then(function (nf) {
            if (nf) return all;
            throw new Error("列出云端文件失败 (" + r.status + ")");
          });
        }
        return r.json().then(function (arr) {
          var rows = Array.isArray(arr) ? arr : [];
          all = all.concat(rows);
          if (rows.length >= 100 && offset < 5000) return page(offset + 100);
          return all;
        });
      });
    }
    return page(0);
  };

  KotiyaAnkiApp.prototype._getSyncDeviceId = function () {
    try {
      var id = localStorage.getItem("kotiya-anki-device-id");
      if (!id) {
        id = "dev-" + Math.random().toString(36).slice(2, 10) + "-" + Date.now().toString(36).slice(-4);
        localStorage.setItem("kotiya-anki-device-id", id);
      }
      return id;
    } catch (_) {
      return "dev-ephemeral";
    }
  };

  KotiyaAnkiApp.prototype._getSyncBaseline = function (accountName) {
    try {
      var raw = localStorage.getItem("kotiya-anki-sync-meta:" + accountName);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  };

  KotiyaAnkiApp.prototype._setSyncBaseline = function (accountName, meta) {
    if (!accountName || !meta) return;
    try {
      var saved = {
        version: Number(meta.version) || 3,
        lastSyncedAt: Number(meta.updatedAt) || Date.now(),
        updatedAt: Number(meta.updatedAt) || Date.now(),
        deviceId: meta.deviceId || this._getSyncDeviceId(),
        cardCount: Number(meta.cardCount) || 0,
        noteCount: Number(meta.noteCount) || 0,
        studiedToday: Number(meta.studiedToday) || 0,
        colpkgBytes: Number(meta.colpkgBytes) || 0
      };
      localStorage.setItem("kotiya-anki-sync-meta:" + accountName, JSON.stringify(saved));
    } catch (_) {}
  };

  KotiyaAnkiApp.prototype._formatSyncTime = function (ts) {
    if (!ts) return "未知";
    try {
      var d = new Date(Number(ts));
      if (isNaN(d.getTime())) return "未知";
      var pad = function (n) { return n < 10 ? "0" + n : String(n); };
      return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " +
        pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
    } catch (_) {
      return "未知";
    }
  };

  KotiyaAnkiApp.prototype._formatBytes = function (n) {
    var v = Number(n) || 0;
    if (v <= 0) return "未知";
    if (v < 1024) return v + " B";
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + " KB";
    return (v / (1024 * 1024)).toFixed(2) + " MB";
  };

  KotiyaAnkiApp.prototype._collectLocalSyncStats = function () {
    var cids = this.backend.call("search_cards", { search: "", order: { none: {} } }) || [];
    var nids = this.backend.call("search_notes", { search: "", order: { none: {} } }) || [];
    var studiedToday = 0;
    try {
      var g = this.backend.call("graphs", { search: "", days: 1 });
      studiedToday = (g && g.today && g.today.answerCount) || 0;
    } catch (_) {}
    var mediaCount = 0;
    try {
      var entries = this.vfs.listDir("/data/collection.media") || [];
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].type === "file") mediaCount++;
      }
    } catch (_) {}
    return {
      cardCount: cids.length,
      noteCount: nids.length,
      studiedToday: studiedToday,
      mediaCount: mediaCount
    };
  };

  KotiyaAnkiApp.prototype._clearVfsDir = function (dirPath) {
    var stack = [dirPath];
    var order = [];
    while (stack.length) {
      var dir = stack.pop();
      var entries = this.vfs.listDir(dir) || [];
      for (var i = 0; i < entries.length; i++) {
        var full = dir + "/" + entries[i].name;
        order.push(full);
        if (entries[i].type === "dir") stack.push(full);
      }
    }
    for (var j = order.length - 1; j >= 0; j--) this.vfs.deletePath(order[j]);
  };

  KotiyaAnkiApp.prototype._revokeMediaCache = function () {
    if (!this.mediaBlobCache) return;
    this.mediaBlobCache.forEach(function (url) {
      try { URL.revokeObjectURL(url); } catch (_) {}
    });
    this.mediaBlobCache.clear();
  };

  KotiyaAnkiApp.prototype._fetchWithTimeout = function (url, options, timeoutMs) {
    return fetchWithTimeout(url, options || {}, timeoutMs || 12000);
  };

  KotiyaAnkiApp.prototype._isValidZipBytes = function (bytes) {
    if (!bytes || bytes.byteLength < 22) return false;
    // Standard ZIP magic headers: PK\x03\x04, PK\x05\x06 (empty), PK\x07\x08 (spanned)
    return bytes[0] === 0x50 && bytes[1] === 0x4b &&
      ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
       (bytes[2] === 0x05 && bytes[3] === 0x06) ||
       (bytes[2] === 0x07 && bytes[3] === 0x08));
  };

  KotiyaAnkiApp.prototype._isSafeMediaName = function (name) {
    return typeof name === "string" && name.length > 0 && name.length <= 255 &&
      name.indexOf("/") < 0 && name.indexOf("\\") < 0 &&
      name !== "." && name !== ".." && name.indexOf("\0") < 0;
  };

  KotiyaAnkiApp.prototype._snapshotLocalLibrary = function (mediaNames) {
    // Iterative snapshot for restore rollback. Bytes are referenced, not
    // copied: vfs.writeFile copies on write and readFile returns a slice,
    // so snapshotted buffers are never mutated in place.
    // (v18 shipped this as an infinite self-call -> stack overflow on
    // every incremental restore at the merge step.)
    // mediaNames == null: full media snapshot (legacy full restore wipes
    // the media dir, so rollback needs every file).
    // Otherwise only the named files the restore may overwrite/delete are
    // snapshotted; names that do not exist yet are recorded in `added` so
    // rollback can remove them. Incremental restore touches a handful of
    // files, so copying all ~4400 media (~111MB) here was pure waste and
    // a memory spike on tablet WebViews.
    var self = this;
    var snapshot = { files: {}, media: {}, added: [], fullMedia: mediaNames == null };
    var dbPaths = ["/data/collection.anki2", "/data/collection.media.db2"];
    for (var i = 0; i < dbPaths.length; i++) {
      try {
        var b = self.vfs.readFile(dbPaths[i]);
        if (b) snapshot.files[dbPaths[i]] = b;
      } catch (_) {}
    }
    if (snapshot.fullMedia) {
      // Reference, do not copy: readFile() slices, so snapshotting ~4400
      // media files duplicated ~111MB on top of the VFS copy. Full restore
      // clears the media dir before import, so the old nodes leave the
      // tree and nothing can mutate their buffers in place (writeFile
      // copies on write; rollback writeFile copies again). Holding the
      // subarray keeps the bytes alive for rollback at zero extra copy.
      // DB files above stay copied: import may overwrite them in place.
      try {
        var entries = self.vfs.listDir("/data/collection.media") || [];
        for (var j = 0; j < entries.length; j++) {
          if (entries[j].type === "dir") continue;
          var mpath = "/data/collection.media/" + entries[j].name;
          try {
            var node = self.vfs.getNode ? self.vfs.getNode(mpath) : null;
            if (node && node.type === "file" && node.data) {
              snapshot.media[entries[j].name] = node.data.subarray(0, node.size);
            } else {
              var mb = self.vfs.readFile(mpath);
              if (mb) snapshot.media[entries[j].name] = mb;
            }
          } catch (_) {}
        }
      } catch (_) {}
    } else {
      var seen = {};
      for (var k = 0; k < mediaNames.length; k++) {
        var name = mediaNames[k];
        if (!name || seen[name]) continue;
        seen[name] = true;
        var bytes = null;
        try { bytes = self.vfs.readFile("/data/collection.media/" + name); } catch (_) {}
        if (bytes) snapshot.media[name] = bytes;
        else snapshot.added.push(name);
      }
    }
    return snapshot;
  };
  KotiyaAnkiApp.prototype._rollbackLocalLibrary = function (snapshot) {
    // Best-effort per step (one bad file must not skip the rest), but any
    // failure rejects: callers must never report "已回滚" on a rollback
    // that did not actually land (incl. the final IndexedDB flush).
    var self = this;
    var firstErr = null;
    var attempt = function (fn) {
      try { fn(); } catch (e) { if (!firstErr) firstErr = e; }
    };
    Object.keys(snapshot.files).forEach(function (fp) {
      attempt(function () { self.vfs.writeFile(fp, snapshot.files[fp]); });
    });
    if (snapshot.fullMedia) {
      attempt(function () { self._clearVfsDir("/data/collection.media"); });
    }
    Object.keys(snapshot.media).forEach(function (name) {
      attempt(function () {
        self.vfs.writeFile("/data/collection.media/" + name, snapshot.media[name]);
      });
    });
    (snapshot.added || []).forEach(function (name) {
      attempt(function () { self.vfs.deletePath("/data/collection.media/" + name); });
    });
    attempt(function () { self.vfs.deletePath("/data/collection.anki2.lock"); });
    attempt(function () { self.vfs.deletePath("/data/collection.anki2-wal"); });
    attempt(function () { self.vfs.deletePath("/data/collection.anki2-shm"); });
    attempt(function () { self._revokeMediaCache(); });
    return self.vfs.flush().then(function () {
      if (firstErr) throw firstErr;
    }, function (flushErr) {
      throw firstErr || flushErr;
    });
  };

  KotiyaAnkiApp.prototype._restoreColpkgBytes = function (colpkgBytes, opts) {
    var self = this;
    opts = opts || {};
    if (!this._isValidZipBytes(colpkgBytes)) {
      return Promise.reject(new Error("备份文件无效或已损坏（不是有效的 .colpkg 压缩包），已保留本地数据"));
    }
    var tmpPath = "/tmp/restore-" + Date.now() + ".colpkg";
    this.vfs.writeFile(tmpPath, colpkgBytes);
    // Snapshot local DB + ALL media so a corrupt package cannot destroy
    // them: full import wipes the media dir, so rollback needs everything.
    var snapshot = this._snapshotLocalLibrary(null);

    return this.backend.closeCollection(false).then(function () {
      try {
        self._clearVfsDir("/data/collection.media");
        self._revokeMediaCache();
        self.vfs.deletePath("/data/collection.anki2.lock");
        self.vfs.deletePath("/data/collection.anki2-wal");
        self.vfs.deletePath("/data/collection.anki2-shm");

        self.backend.call("import_collection_package", {
          colPath: "/data/collection.anki2",
          backupPath: tmpPath,
          mediaFolder: "/data/collection.media",
          mediaDb: "/data/collection.media.db2"
        });
      } finally {
        self.vfs.deletePath(tmpPath);
      }

      self.backend.openCollection();
      if (self._mediaHashCache) self._mediaHashCache.clear();
      return self.vfs.flush();
    }).catch(function (err) {
      var origMsg = err && err.message ? err.message : err;
      return self._rollbackLocalLibrary(snapshot).then(function () {
        try { self.backend.openCollection(); } catch (_) {}
        if (self._mediaHashCache) self._mediaHashCache.clear();
        throw new Error("恢复失败，已回滚到恢复前的本地数据：" + origMsg);
      }, function (rbErr) {
        try { self.backend.openCollection(); } catch (_) {}
        if (self._mediaHashCache) self._mediaHashCache.clear();
        throw new Error("恢复失败，且回滚失败，本地数据可能不完整，请重新从云端恢复。原错误：" +
          origMsg + "；回滚错误：" + (rbErr && rbErr.message ? rbErr.message : rbErr));
      });
    }).then(function () {
      snapshot = null; // release pre-restore media refs promptly
      self._resetNavState();
      if (self.pyHost && self.pyHost.py) {
        try {
          self.pyHost.py.runPython(
            "import aqt\n" +
            "if getattr(aqt, 'mw', None) is not None:\n" +
            "    aqt.mw.col = None\n" +
            "    aqt.mw.attach_collection()\n"
          );
        } catch (pyErr) {
          console.warn("[kotiya-anki] reconnect pyHost col failed:", pyErr);
        }
      }

      var decks = [];
      try { decks = self.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || []; } catch (_) {}
      var matched = decks.find(function (d) { return d.id === self.currentDeckId; });
      if (matched) {
        self.currentDeckName = matched.name;
      } else if (decks.length) {
        self.currentDeckId = decks[0].id;
        self.currentDeckName = decks[0].name;
      } else {
        self.currentDeckId = 1;
        self.currentDeckName = "默认";
      }

      self.cur = null;
      self.queue = [];
      self.flipped = false;
      self.typedAnswer = "";
      self.loadQueue();

      var stats = self._collectLocalSyncStats();
      if (opts.accountName) {
        var meta = opts.cloudMeta ? Object.assign({}, opts.cloudMeta) : {};
        meta.updatedAt = Number(meta.updatedAt) || Date.now();
        meta.cardCount = stats.cardCount;
        meta.noteCount = stats.noteCount;
        meta.studiedToday = stats.studiedToday;
        meta.colpkgBytes = colpkgBytes.byteLength;
        self._setSyncBaseline(opts.accountName, meta);
      }
      self.render();
      return stats;
    }).catch(function (err) {
      self.vfs.deletePath(tmpPath);
      if (!self.backend.collectionOpen) {
        try { self.backend.openCollection(); } catch (_) {}
      }
      throw err;
    });
  };

  KotiyaAnkiApp.prototype._fetchCloudMeta = function (accountName) {
    var self = this;
    return this._ensureFreshSyncAuth(300).then(function (auth) {
    var url = self._syncObjectUrl(auth.uid, encodeURIComponent(accountName) + ".meta.json", true);
    return self._fetchWithTimeout(url, { headers: self._getSyncHeaders(null, auth) }, 10000).then(function (r) {
      if (r.status === 404 || r.status === 400) {
        return self._isStorageNotFound(r).then(function (nf) {
          if (nf) return { exists: false, meta: null };
          throw new Error("读取云端存档信息失败 (" + r.status + ")，已停止同步以防误覆盖");
        });
      }
      if (r.status === 401 || r.status === 403) throw new Error("云端鉴权失败 (" + r.status + ")，请重新登录主站");
      if (!r.ok) throw new Error("读取云端存档信息失败 (" + r.status + ")");
      return r.json().then(function (meta) {
        if (!meta || typeof meta !== "object" || Array.isArray(meta) ||
            !isFinite(Number(meta.updatedAt)) || !isFinite(Number(meta.cardCount))) {
          throw new Error("云端存档清单损坏，已停止同步以防误覆盖");
        }
        return { exists: true, meta: meta };
      });
    });
    });
  };

  KotiyaAnkiApp.prototype._probeCloudColpkg = function (accountName) {
    var auth = this._getSyncAuth();
    if (!auth) return Promise.resolve({ exists: false, size: 0 });
    var targetName = accountName + ".colpkg";
    return this._listCloudAnkiFiles(auth).then(function (files) {
      var found = files.find(function (f) { return f && f.name === targetName; });
      if (found) {
        var sz = (found.metadata && Number(found.metadata.size)) || 0;
        return { exists: true, size: sz };
      }
      return { exists: false, size: 0 };
    });
  };

  KotiyaAnkiApp.prototype._fetchLegacyJson = function (accountName) {
    var self = this;
    var auth;
    try { auth = this._requireSyncAuth(); } catch (err) { return Promise.reject(err); }
    var url = this._syncObjectUrl(auth.uid, encodeURIComponent(accountName) + ".json", true);
    return this._fetchWithTimeout(url, { headers: this._getSyncHeaders(null, auth) }, 10000).then(function (r) {
      if (r.status === 404 || r.status === 400) {
        return self._isStorageNotFound(r).then(function (nf) {
          if (nf) return { exists: false, cards: null };
          throw new Error("读取旧版云端备份失败 (" + r.status + ")，已停止同步以防误覆盖");
        });
      }
      if (r.status === 401 || r.status === 403) throw new Error("云端鉴权失败 (" + r.status + ")，请重新登录主站");
      if (!r.ok) throw new Error("读取旧版云端备份失败 (" + r.status + ")");
      return r.json().then(function (arr) {
        if (!Array.isArray(arr)) return { exists: false, cards: null };
        return { exists: true, cards: arr };
      });
    });
  };

  // Conflict matrix (upload direction). extra: {residual:boolean} when
  // meta is missing but data objects remain in the cloud.
  KotiyaAnkiApp.prototype._detectUploadConflicts = function (localStats, cloudMeta, baseline, extra) {
    var reasons = [];
    extra = extra || {};
    if (!cloudMeta) {
      if (extra.residual) {
        reasons.push(baseline && baseline.lastSyncedAt
          ? "云端清单缺失但仍有存档数据文件（可能是上次上传中断或清单被删），直接上传会覆盖这份残留存档"
          : "云端有存档数据文件但缺少清单（可能是上次上传中断），本地又没有同步记录");
      }
      return reasons;
    }
    var cloudAt = Number(cloudMeta.updatedAt) || 0;
    var baseAt = baseline && Number(baseline.lastSyncedAt) || 0;
    var cloudNewer = !!(baseAt && cloudAt > baseAt);
    // Local changed since baseline? Baseline stores counts at last sync.
    var localChanged = false;
    if (baseline) {
      if (Number(baseline.cardCount) !== Number(localStats.cardCount) ||
          Number(baseline.noteCount) !== Number(localStats.noteCount) ||
          (baseline.mediaCount != null && Number(baseline.mediaCount) !== Number(localStats.mediaCount)) ||
          Number(localStats.studiedToday) > 0) localChanged = true;
    }
    if (!baseline || !baseAt) {
      reasons.push("当前设备还没有该账号的同步记录（可能是新设备或清过浏览器数据），无法判断本地与云端谁更新");
    } else if (cloudNewer && localChanged) {
      reasons.push("云端和本地在上次同步后都改动过（云端 " + this._formatSyncTime(cloudAt) +
        " 更新，本地卡数/复习也有变化），上传会丢掉另一边的进度");
    } else if (cloudNewer) {
      reasons.push("云端存档比你上次同步更新（可能有其他设备上传的新进度）");
    } else if (baseAt && cloudAt && cloudAt < baseAt) {
      reasons.push("云端存档比本地同步记录还旧（云端可能被回滚、删除后重建，或换了同步空间）");
    }
    if (baseline && baseline.deviceId && cloudMeta.deviceId &&
        baseline.deviceId !== cloudMeta.deviceId && cloudNewer) {
      reasons.push("云端最后一次上传来自另一台设备");
    }
    if (typeof cloudMeta.cardCount === "number" && localStats.cardCount < cloudMeta.cardCount) {
      reasons.push("本地总卡数（" + localStats.cardCount + " 张）少于云端（" + cloudMeta.cardCount + " 张）");
    }
    if (typeof cloudMeta.noteCount === "number" && localStats.noteCount < cloudMeta.noteCount) {
      reasons.push("本地笔记数（" + localStats.noteCount + " 条）少于云端（" + cloudMeta.noteCount + " 条）");
    }
    if (typeof cloudMeta.mediaCount === "number" && localStats.mediaCount < cloudMeta.mediaCount) {
      reasons.push("本地媒体数（" + localStats.mediaCount + " 个）少于云端（" + cloudMeta.mediaCount + " 个）");
    }
    if (localStats.cardCount === 0 && Number(cloudMeta.cardCount) > 0) {
      reasons.push("本地是空牌库，上传会清空云端存档");
    }
    return reasons;
  };
  // Download direction: warn when local has unsynced changes that a
  // restore would overwrite.
  KotiyaAnkiApp.prototype._detectDownloadConflicts = function (localStats, cloudMeta, baseline) {
    var reasons = [];
    if (!cloudMeta) return reasons;
    var baseAt = baseline && Number(baseline.lastSyncedAt) || 0;
    var localChanged = false;
    if (baseline) {
      if (Number(baseline.cardCount) !== Number(localStats.cardCount) ||
          Number(baseline.noteCount) !== Number(localStats.noteCount) ||
          Number(localStats.studiedToday) > 0) localChanged = true;
    }
    if (localChanged && baseAt && Number(cloudMeta.updatedAt) <= baseAt) {
      reasons.push("本地在上次同步后有新进度，而云端并不比上次同步更新，恢复会丢掉本地新进度");
    } else if (localChanged && baseAt) {
      reasons.push("本地和云端在上次同步后都改动过，恢复会丢掉本地这边的进度");
    }
    if (!baseAt && localStats.cardCount > 0 &&
        Number(localStats.cardCount) !== Number(cloudMeta.cardCount)) {
      reasons.push("本机没有同步记录且本地卡数与云端不同，恢复会完全替换本地牌库");
    }
    return reasons;
  };

  KotiyaAnkiApp.prototype._renderSyncCompareGrid = function (localStats, baseline, cloudMeta, cloudHint) {
    var grid = document.createElement("div");
    grid.className = "ka-sync-grid";

    var localBox = document.createElement("div");
    localBox.className = "ka-sync-box";
    localBox.innerHTML =
      '<div class="ka-sync-box-title">📱 本地当前牌库</div>' +
      '<div>卡片数：<b>' + (Number(localStats.cardCount) || 0) + '</b> 张（笔记 ' + (Number(localStats.noteCount) || 0) + ' 条）</div>' +
      '<div>今日复习：<b>' + (Number(localStats.studiedToday) || 0) + '</b> 次 · 媒体 ' + (Number(localStats.mediaCount) || 0) + ' 个</div>' +
      '<div style="color:var(--ka-muted)">上次同步：' + escHtml(baseline && baseline.lastSyncedAt ? this._formatSyncTime(baseline.lastSyncedAt) : "尚未同步过") + '</div>';

    var cloudBox = document.createElement("div");
    cloudBox.className = "ka-sync-box";
    if (cloudMeta) {
      cloudBox.innerHTML =
        '<div class="ka-sync-box-title">☁ 云端存档（增量）</div>' +
        '<div>卡片数：<b>' + (isFinite(Number(cloudMeta.cardCount)) ? Number(cloudMeta.cardCount) : "未知") + '</b> 张（笔记 ' + (isFinite(Number(cloudMeta.noteCount)) ? Number(cloudMeta.noteCount) : "未知") + ' 条）</div>' +
        '<div>今日复习：<b>' + (isFinite(Number(cloudMeta.studiedToday)) ? Number(cloudMeta.studiedToday) : "未知") + '</b> 次 · 体积 ' + escHtml(this._formatBytes(cloudMeta.colpkgBytes)) + '</div>' +
        '<div style="color:var(--ka-muted)">更新时间：' + escHtml(this._formatSyncTime(cloudMeta.updatedAt)) + '</div>';
    } else {
      cloudBox.innerHTML =
        '<div class="ka-sync-box-title">☁ 云端存档</div>' +
        '<div style="color:var(--ka-muted)">' + escHtml(cloudHint || "云端暂无存档") + '</div>';
    }

    grid.appendChild(localBox);
    grid.appendChild(cloudBox);
    return grid;
  };

  KotiyaAnkiApp.prototype.openCloudSyncModal = function () {
    var self = this;
    return this._resolveSyncSpace().then(function () { self._openCloudSyncModalNow(); })
      .catch(function (err) { self.toast(err.message, 5000); });
  };

  KotiyaAnkiApp.prototype._openCloudSyncModalNow = function () {
    var self = this;
    var u = this._getSyncAccount();
    var auth = this._getSyncAuth();
    if (!u || !auth) {
      this._openModal("☁ 云同步（增量同步 · 含媒体）", function (body, close) {
        var warn = document.createElement("div");
        warn.className = "ka-sync-warn";
        warn.innerHTML = u
          ? '<b>登录令牌已失效或缺失</b><br>请重新登录主站账号以获取授权令牌后再使用私有云同步。'
          : '<b>尚未登录主站账号</b><br>请先在主站登录后再使用云同步。存档保存在私有同步空间；你的两个管理员账号共用同一空间，普通账号各自隔离。';
        body.appendChild(warn);
        var row = document.createElement("div");
        row.className = "ka-row";
        if (typeof window.__kotiyaOpenAuth === "function") {
          var loginBtn = document.createElement("button");
          loginBtn.type = "button";
          loginBtn.className = "ka-btn primary";
          loginBtn.textContent = "前往登录";
          loginBtn.onclick = function () {
            close();
            try { window.__kotiyaOpenAuth(); } catch (_) {}
          };
          row.appendChild(loginBtn);
        }
        var expBtn = document.createElement("button");
        expBtn.type = "button";
        expBtn.className = "ka-btn";
        expBtn.textContent = "💾 先导本地备份 (.colpkg)";
        expBtn.onclick = function () { self.exportColpkg(); };
        row.appendChild(expBtn);
        var closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "ka-btn";
        closeBtn.textContent = "关闭";
        closeBtn.onclick = close;
        row.appendChild(closeBtn);
        body.appendChild(row);
      });
      return;
    }

    this._openModal("☁ 云同步（增量同步 · 含媒体）", function (body, close) {
      var info = document.createElement("div");
      info.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px";
      info.innerHTML = '<span>当前账号：<b>' + escHtml(u.loginName || u.name) + '</b>' + (u.sharedSpace ? ' · 同步空间 <b>' + escHtml(u.name) + '</b>（双账号共享）' : '') + '</span><span class="ka-pill" id="kaSyncStatusBadge">检查云端中…</span>';
      body.appendChild(info);

      var compareHost = document.createElement("div");
      body.appendChild(compareHost);

      var tip = document.createElement("div");
      tip.style.cssText = "font-size:12px;color:var(--ka-muted);line-height:1.5";
      tip.textContent = "增量同步包含牌组层级、自定义模板、复习历史和全部图片/音频媒体；首次上传媒体分包传输，之后只传变化的媒体。上传与恢复前都会自动对比，防止新旧存档误覆盖。";
      body.appendChild(tip);

      var actions = document.createElement("div");
      actions.className = "ka-row";
      actions.innerHTML =
        '<button class="ka-btn primary" id="kaModalSyncUp">⬆ 上传到云端</button>' +
        '<button class="ka-btn" id="kaModalSyncDown">⬇ 从云端恢复</button>' +
        '<button class="ka-btn" id="kaModalSyncManage">🗂 管理云同步</button>' +
        '<button class="ka-btn" id="kaModalExportLocal">💾 先导本地备份</button>' +
        '<button class="ka-btn sm" id="kaModalRefreshSync">刷新状态</button>';
      body.appendChild(actions);

      function refreshStatus() {
        var badge = info.querySelector("#kaSyncStatusBadge");
        var localStats = self._collectLocalSyncStats();
        var baseline = self._getSyncBaseline(u.name);
        badge.textContent = "检查云端中…";
        compareHost.innerHTML = "";
        compareHost.appendChild(self._renderSyncCompareGrid(localStats, baseline, null, "正在读取云端状态…"));

        self._fetchCloudMeta(u.name).then(function (res) {
          if (res.exists && res.meta) {
            var conflicts = self._detectUploadConflicts(localStats, res.meta, baseline);
            badge.textContent = conflicts.length ? "⚠ 需注意差异" : "✓ 已与云端对齐";
            compareHost.innerHTML = "";
            compareHost.appendChild(self._renderSyncCompareGrid(localStats, baseline, res.meta));
            return;
          }
          return self._probeCloudColpkg(u.name).then(function (pkg) {
            if (pkg.exists) {
              badge.textContent = "发现云端 .colpkg";
              compareHost.innerHTML = "";
              compareHost.appendChild(self._renderSyncCompareGrid(localStats, baseline, null, "云端已有 .colpkg 包（" + self._formatBytes(pkg.size) + "），缺少清单文件。"));
              return;
            }
            return self._fetchLegacyJson(u.name).then(function (leg) {
              compareHost.innerHTML = "";
              if (leg.exists) {
                badge.textContent = "仅旧版 .json 备份";
                compareHost.appendChild(self._renderSyncCompareGrid(localStats, baseline, null, "未找到新版 .colpkg，但存在旧版 .json 备份（共 " + leg.cards.length + " 张卡，恢复时可自动兼容导入）。"));
              } else {
                badge.textContent = "云端暂无存档";
                compareHost.appendChild(self._renderSyncCompareGrid(localStats, baseline, null, "该账号在云端还没有存档，点击上传即可创建完整备份。"));
              }
            });
          });
        }).catch(function (err) {
          badge.textContent = "检查失败";
          compareHost.innerHTML = "";
          compareHost.appendChild(self._renderSyncCompareGrid(localStats, baseline, null, "无法连接云端：" + (err && err.message ? err.message : "网络错误")));
        });
      }

      actions.querySelector("#kaModalSyncUp").onclick = function () {
        close();
        self.syncCloudUp();
      };
      actions.querySelector("#kaModalSyncDown").onclick = function () {
        close();
        self.syncCloudDown();
      };
      actions.querySelector("#kaModalSyncManage").onclick = function () {
        close();
        self.openCloudSyncManagerModal();
      };
      actions.querySelector("#kaModalExportLocal").onclick = function () {
        self.exportColpkg();
      };
      actions.querySelector("#kaModalRefreshSync").onclick = refreshStatus;

      refreshStatus();
    });
  };

  KotiyaAnkiApp.prototype.openCloudSyncManagerModal = function () {
    var self = this;
    return this._resolveSyncSpace().then(function () { self._openCloudSyncManagerModalNow(); })
      .catch(function (err) { self.toast(err.message, 5000); });
  };

  KotiyaAnkiApp.prototype._openCloudSyncManagerModalNow = function () {
    var self = this;
    var u = this._getSyncAccount();
    var auth = this._getSyncAuth();
    if (!u || !auth) {
      this.openCloudSyncModal();
      return;
    }

    var enc = encodeURIComponent(u.name);
    var KNOWN_FILES = [
      { key: "colpkg", label: "完整存档包 (.colpkg)", file: u.name + ".colpkg", path: enc + ".colpkg", downloadable: true },
      { key: "meta", label: "存档清单 (.meta.json)", file: u.name + ".meta.json", path: enc + ".meta.json", downloadable: true },
      { key: "dbColpkg", label: "增量数据库包 (.db.colpkg)", file: u.name + ".db.colpkg", path: enc + ".db.colpkg", downloadable: true },
      { key: "mediaJson", label: "媒体索引 (.media.json)", file: u.name + ".media.json", path: enc + ".media.json", downloadable: true },
      { key: "legacyJson", label: "旧版备份 (.json)", file: u.name + ".json", path: enc + ".json", downloadable: true }
    ];

    function formatHttpErr(r, text) {
      var detail = self._extractHttpErrorDetail({ status: r.status, responseText: text || "" });
      return "HTTP " + detail;
    }

    var pinnedUid = auth.uid;
    var pinnedOwnUid = auth.ownUid;
    function deleteCloudFile(path) {
      if (self._syncBusy) return Promise.reject(new Error("正在同步中，请等同步完成后再删除"));
      return self._ensureFreshSyncAuth(120).then(function (fresh) {
        if (fresh.uid !== pinnedUid || fresh.ownUid !== pinnedOwnUid) {
          throw new Error("登录账号已切换，已停止删除以防删错空间");
        }
        auth = fresh;
        return self._fetchWithTimeout(self._syncObjectUrl(fresh.uid, path, false), {
          method: "DELETE",
          headers: self._getSyncHeaders(null, fresh)
        }, 20000);
      }).then(function (r) {
        return r.text().catch(function () { return ""; }).then(function (txt) {
          if (!r.ok) {
            throw new Error(formatHttpErr(r, txt));
          }
          return true;
        });
      });
    }

    function triggerDownload(item, btn) {
      self.toast("正在鉴权下载：" + item.file + "…");
      if (btn) {
        btn.textContent = "✕ 取消下载";
        btn.onclick = function () {
          if (item._dlCtrl) { item._dlCtrl._kaCancelled = true; try { item._dlCtrl.abort(); } catch (_) {} }
        };
      }
      self._ensureFreshSyncAuth(120).then(function (fresh) {
        if (fresh.uid !== pinnedUid || fresh.ownUid !== pinnedOwnUid) {
          throw new Error("登录账号已切换，已停止下载");
        }
        auth = fresh;
        var dlCtrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
        if (dlCtrl) {
          if (!self._activeSyncDownloads) self._activeSyncDownloads = new Set();
          self._activeSyncDownloads.add(dlCtrl);
          item._dlCtrl = dlCtrl;
        }
        return fetchWithTimeout(self._syncObjectUrl(fresh.uid, item.path, true),
          { headers: self._getSyncHeaders(null, fresh), signal: dlCtrl ? dlCtrl.signal : undefined },
          120000).then(function (r) {
            if (dlCtrl && self._activeSyncDownloads) self._activeSyncDownloads.delete(dlCtrl);
            return r;
          }, function (err) {
            if (dlCtrl && self._activeSyncDownloads) self._activeSyncDownloads.delete(dlCtrl);
            throw err;
          });
      }).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.blob();
      }).then(function (blob) {
        var objUrl = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = objUrl;
        a.download = item.file;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
          if (a.parentNode) a.parentNode.removeChild(a);
          URL.revokeObjectURL(objUrl);
        }, 1000);
        self.toast("下载完成：" + item.file);
      }).catch(function (err) {
        self.toast(err && err._kaCancelled ? "已取消下载：" + item.file
          : "下载失败：" + (err && err.message ? err.message : "网络错误"));
      }).then(function () {
        if (btn) { btn.textContent = "⬇ 下载"; btn.onclick = function () { triggerDownload(item, btn); }; }
      });
    }

    function openConfirmModal(title, descHtml, confirmLabel, onConfirm) {
      self._openModal(title, function (cBody, cClose) {
        var box = document.createElement("div");
        box.className = "ka-sync-warn";
        box.innerHTML = descHtml;
        cBody.appendChild(box);
        var row = document.createElement("div");
        row.className = "ka-row";
        row.style.marginTop = "8px";
        var okBtn = document.createElement("button");
        okBtn.type = "button";
        okBtn.className = "ka-btn danger";
        okBtn.textContent = confirmLabel;
        var cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "ka-btn";
        cancelBtn.textContent = "取消";
        cancelBtn.onclick = cClose;
        okBtn.onclick = function () {
          cClose();
          onConfirm();
        };
        row.appendChild(okBtn);
        row.appendChild(cancelBtn);
        cBody.appendChild(row);
      });
    }

    this._openModal("🗂 管理云同步", function (body, close) {
      var head = document.createElement("div");
      head.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px";
      head.innerHTML =
        '<span>当前账号：<b>' + escHtml(u.name) + '</b></span>' +
        '<span class="ka-pill" id="kaCloudMgrBadge">扫描云端文件中…</span>';
      body.appendChild(head);

      var noticeHost = document.createElement("div");
      body.appendChild(noticeHost);

      var listHost = document.createElement("div");
      listHost.className = "ka-cloud-mgr-list";
      body.appendChild(listHost);

      var tip = document.createElement("div");
      tip.style.cssText = "font-size:12px;color:var(--ka-muted);line-height:1.5";
      tip.textContent = "提示：仅操作当前账号名下的云端存档与本地同步缓存，不会影响本地卡片与媒体文件。";
      body.appendChild(tip);

      var footer = document.createElement("div");
      footer.className = "ka-row";
      footer.style.marginTop = "6px";
      footer.innerHTML =
        '<button type="button" class="ka-btn sm" id="kaCloudMgrRefresh">↻ 刷新</button>' +
        '<button type="button" class="ka-btn sm" id="kaCloudMgrClearLocal">🧹 清理本地同步缓存与基线</button>' +
        '<button type="button" class="ka-btn danger sm" id="kaCloudMgrWipeAll">🗑 清空该账号云端存档</button>' +
        '<button type="button" class="ka-btn sm" id="kaCloudMgrBack">返回同步</button>';
      body.appendChild(footer);

      var lastResults = [];

      function showNotice(msg, isErr) {
        noticeHost.innerHTML = "";
        if (!msg) return;
        var el = document.createElement("div");
        el.className = "ka-sync-warn";
        if (!isErr) {
          el.style.borderColor = "var(--ka-accent)";
        }
        el.textContent = msg;
        noticeHost.appendChild(el);
      }

      function renderList(results) {
        lastResults = results;
        listHost.innerHTML = "";
        var existingCount = 0;
        var totalSize = 0;
        results.forEach(function (res) {
          if (res.exists) {
            existingCount++;
            totalSize += res.size || 0;
          }
          var row = document.createElement("div");
          row.className = "ka-cloud-mgr-item";

          var infoDiv = document.createElement("div");
          infoDiv.className = "ka-cloud-mgr-info";
          var metaText;
          if (res.exists) {
            metaText = "已存在 · " + (res.size > 0 ? self._formatBytes(res.size) : "未知大小");
            if (res.lastModified) {
              var d = new Date(res.lastModified);
              if (!isNaN(d.getTime())) metaText += " · " + self._formatSyncTime(d.getTime());
            }
          } else if (res.error) {
            metaText = "探测失败：" + res.error;
          } else {
            metaText = "不存在";
          }
          infoDiv.innerHTML =
            '<div class="ka-cloud-mgr-name">' + escHtml(res.item.label) + '</div>' +
            '<div class="ka-cloud-mgr-meta">' + escHtml(res.item.file) + " · " + escHtml(metaText) + '</div>';
          row.appendChild(infoDiv);

          var actDiv = document.createElement("div");
          actDiv.className = "ka-row";
          actDiv.style.gap = "6px";
          if (res.exists) {
            if (res.item.downloadable) {
              var dlBtn = document.createElement("button");
              dlBtn.type = "button";
              dlBtn.className = "ka-btn sm";
              dlBtn.textContent = "⬇ 下载";
              dlBtn.onclick = function () { triggerDownload(res.item, dlBtn); };
              actDiv.appendChild(dlBtn);
            }
            var delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "ka-btn danger sm";
            delBtn.textContent = "🗑 删除";
            delBtn.onclick = function () {
              openConfirmModal(
                "确认删除云端文件",
                "确定删除云端文件 <b>" + escHtml(res.item.file) + "</b> 吗？<br>此操作不会删除你的本地卡片与媒体。",
                "确认删除",
                function () {
                  showNotice("正在删除 " + res.item.file + "…", false);
                  deleteCloudFile(res.item.path).then(function () {
                    showNotice("已删除云端文件：" + res.item.file, false);
                    self.toast("已删除 " + res.item.file);
                    scanAll();
                  }).catch(function (err) {
                    var msg = "删除失败：" + (err && err.message ? err.message : "未知错误");
                    showNotice(msg, true);
                    self.toast(msg);
                  });
                }
              );
            };
            actDiv.appendChild(delBtn);
          }
          row.appendChild(actDiv);
          listHost.appendChild(row);
        });

        var badge = head.querySelector("#kaCloudMgrBadge");
        if (badge) {
          badge.textContent = existingCount
            ? ("共 " + existingCount + " 个云端文件 · " + self._formatBytes(totalSize))
            : "云端暂无文件";
        }
        var wipeBtn = footer.querySelector("#kaCloudMgrWipeAll");
        if (wipeBtn) wipeBtn.disabled = existingCount === 0;
      }

      function scanAll() {
        var badge = head.querySelector("#kaCloudMgrBadge");
        if (badge) badge.textContent = "扫描云端文件中…";
        listHost.innerHTML = '<div style="font-size:13px;color:var(--ka-muted);padding:8px 2px">正在检查云端文件状态…</div>';
        var listErr = "";
        self._ensureFreshSyncAuth(120).then(function (fresh) { auth = fresh; }).catch(function () {}).then(function () {
        return Promise.all([
          self._listCloudAnkiFiles(auth).catch(function (err) {
            listErr = (err && err.message) ? err.message : "列表读取失败";
            return [];
          }),
          self._fetchCloudMeta(u.name).catch(function () {
            return { exists: false, meta: null };
          })
        ]).then(function (pair) {
          var files = pair[0] || [];
          var metaRes = pair[1] || { exists: false, meta: null };
          var byName = {};
          files.forEach(function (f) {
            if (f && f.name) byName[f.name] = f;
          });
          var results = KNOWN_FILES.map(function (item) {
            var found = byName[item.file];
            if (found) {
              var sz = (found.metadata && Number(found.metadata.size)) || 0;
              var lm = found.updated_at || found.last_accessed_at || found.created_at || "";
              return { item: item, exists: true, size: sz, lastModified: lm, error: "" };
            }
            if (item.key === "meta" && metaRes.exists) {
              var lm2 = (metaRes.meta && metaRes.meta.updatedAt) ? new Date(Number(metaRes.meta.updatedAt)).toISOString() : "";
              return { item: item, exists: true, size: 0, lastModified: lm2, error: "" };
            }
            return { item: item, exists: false, size: 0, lastModified: "", error: listErr };
          });
          renderList(results);
          var hasMeta = results.some(function (r) { return r.item.key === "meta" && r.exists; });
          var hasData = results.some(function (r) {
            return r.exists && (r.item.key === "dbColpkg" || r.item.key === "mediaJson" || r.item.key === "colpkg");
          });
          if (!listErr && hasData && !hasMeta) {
            showNotice("⚠ 云端有存档数据但清单缺失（可能是上次上传中断的混合集）。恢复会因校验失败被拦下；请在有完整牌库的设备重新上传对齐，或确认无用后再清空。", true);
          } else if (!listErr && hasMeta && !hasData) {
            showNotice("⚠ 云端只有清单、没有数据库包（上传未完成）。请在有完整牌库的设备重新上传。", true);
          }
          if (listErr) {
            var badge2 = head.querySelector("#kaCloudMgrBadge");
            if (badge2) badge2.textContent = "扫描失败：" + listErr;
            var wipeBtn2 = footer.querySelector("#kaCloudMgrWipeAll");
            if (wipeBtn2) wipeBtn2.disabled = true;
            showNotice("云端文件列表读取失败，显示结果不可靠，已禁用清空。", true);
          }
        });
        });
      }

      footer.querySelector("#kaCloudMgrRefresh").onclick = function () {
        showNotice("", false);
        scanAll();
      };
      footer.querySelector("#kaCloudMgrClearLocal").onclick = function () {
        self._clearSyncTempCache();
        try {
          localStorage.removeItem("kotiya-anki-sync-meta:" + u.name);
        } catch (_) {}
        var msg = "已清理本地同步临时缓存与基线记录（本地卡片与媒体未受影响）。";
        showNotice(msg, false);
        self.toast("已清理本地同步缓存与基线");
      };
      footer.querySelector("#kaCloudMgrWipeAll").onclick = function () {
        var targets = lastResults.filter(function (r) { return r.exists; });
        if (!targets.length) {
          self.toast("云端暂无可删除文件");
          return;
        }
        var listText = targets.map(function (t) { return escHtml(t.item.file); }).join("、");
        openConfirmModal(
          "确认清空该账号云端存档",
          "确定删除账号 <b>" + escHtml(u.name) + "</b> 名下的全部 " + targets.length + " 个云端文件吗？<br><span style='font-size:12px'>" + listText + "</span><br>不会影响其他账号，也不会删除你的本地卡片与媒体。",
          "确认全部清空",
          function () {
            var okCount = 0;
            var failMsgs = [];
            showNotice("正在清空云端存档（含媒体分包）…", false);
            var paths = targets.map(function (t) { return { path: t.item.path, file: t.item.file }; });
            self._ensureFreshSyncAuth(120).then(function (fresh) {
              return Promise.all([
                self._listCloudPrefix(fresh, fresh.uid + "/anki/" + u.name + "/packs"),
                self._listCloudPrefix(fresh, fresh.uid + "/anki/" + u.name + "/media")
              ]).then(function (pair) {
                (pair[0] || []).forEach(function (f) {
                  if (f && f.name) paths.push({ path: enc + "/packs/" + encodeURIComponent(f.name), file: "packs/" + f.name });
                });
                (pair[1] || []).forEach(function (f) {
                  if (f && f.name) paths.push({ path: enc + "/media/" + encodeURIComponent(f.name), file: "media/" + f.name });
                });
              });
            }).catch(function (err) {
              failMsgs.push("枚举媒体分包失败：" + (err && err.message ? err.message : "网络错误"));
            }).then(function () {
              return Promise.all(paths.map(function (t) {
                return deleteCloudFile(t.path).then(function () {
                  okCount++;
                }).catch(function (err) {
                  failMsgs.push(t.file + "：" + (err && err.message ? err.message : "未知错误"));
                });
              }));
            }).then(function () {
              if (failMsgs.length) {
                showNotice("已删除 " + okCount + " 个，失败 " + failMsgs.length + " 个（" + failMsgs.join("；") + "）", true);
              } else {
                showNotice("已清空账号 " + u.name + " 的全部 " + okCount + " 个云端文件。", false);
                self.toast("云端存档已清空");
              }
              scanAll();
            });
          }
        );
      };
      footer.querySelector("#kaCloudMgrBack").onclick = function () {
        close();
        self.openCloudSyncModal();
      };

      scanAll();
    });
  };

  KotiyaAnkiApp.prototype._openUploadConflictModal = function (u, localStats, baseline, cloudMeta, reasons) {
    var self = this;
    this._openModal("⚠ 检测到云端存档差异，请确认操作", function (body, close) {
      var warn = document.createElement("div");
      warn.className = "ka-sync-warn";
      warn.innerHTML = '<b>为防止新设备空库或旧进度误覆盖云端，已暂停自动上传：</b><ul>' +
        reasons.map(function (r) { return "<li>" + escHtml(r) + "</li>"; }).join("") +
        '</ul>';
      body.appendChild(warn);

      body.appendChild(self._renderSyncCompareGrid(localStats, baseline, cloudMeta));

      var row = document.createElement("div");
      row.className = "ka-row";
      row.style.marginTop = "4px";
      row.innerHTML =
        '<button class="ka-btn primary" id="kaConfPullBtn">⬇ 改从云端下载到本地</button>' +
        '<button class="ka-btn danger" id="kaConfForcePushBtn">⬆ 仍用本地覆盖云端</button>' +
        '<button class="ka-btn" id="kaConfBackupBtn">💾 先导本地备份</button>' +
        '<button class="ka-btn" id="kaConfCancelBtn">取消</button>';
      row.querySelector("#kaConfPullBtn").onclick = function () {
        close();
        self.syncCloudDown();
      };
      row.querySelector("#kaConfForcePushBtn").onclick = function () {
        close();
        localStats._cloudMetaSnapshot = cloudMeta || null;
        self._doUploadColpkg(u, localStats);
      };
      row.querySelector("#kaConfBackupBtn").onclick = function () {
        self.exportColpkg();
      };
      row.querySelector("#kaConfCancelBtn").onclick = close;
      body.appendChild(row);
    });
  };

  KotiyaAnkiApp.prototype._formatSpeed = function (bps) {
    if (!isFinite(bps) || bps <= 0) return "";
    if (bps < 1024) return Math.round(bps) + " B/s";
    if (bps < 1024 * 1024) return (bps / 1024).toFixed(1) + " KB/s";
    return (bps / (1024 * 1024)).toFixed(2) + " MB/s";
  };

  KotiyaAnkiApp.prototype._hashBytesHex = function (bytes) {
    if (typeof crypto !== "undefined" && crypto.subtle && typeof crypto.subtle.digest === "function") {
      return crypto.subtle.digest("SHA-256", bytes).then(function (buf) {
        var u8 = new Uint8Array(buf);
        var hex = "";
        for (var i = 0; i < u8.length; i++) {
          hex += (u8[i] < 16 ? "0" : "") + u8[i].toString(16);
        }
        return hex;
      });
    }
    // Pure-JS fallback hash (dual 32-bit FNV-1a) if Web Crypto is unavailable
    var h1 = 0x811c9dc5;
    var h2 = 0x01000193;
    for (var i = 0; i < bytes.length; i++) {
      h1 ^= bytes[i];
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= bytes[i] ^ (i & 0xff);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return Promise.resolve(
      ("00000000" + (h1 >>> 0).toString(16)).slice(-8) +
      ("00000000" + (h2 >>> 0).toString(16)).slice(-8) +
      "-" + bytes.length.toString(16)
    );
  };

  KotiyaAnkiApp.prototype._exportDbOnlyPackageBytes = function () {
    var out = "/tmp/sync-db-" + Date.now() + ".colpkg";
    try {
      this.backend.call("export_collection_package", { outPath: out, includeMedia: false, legacy: false });
      this.backend.collectionOpen = false;
      var bytes = this.vfs.readFile(out);
      if (!bytes || !bytes.byteLength) throw new Error("导出数据库包为空");
      return bytes;
    } finally {
      this.vfs.deletePath(out);
      this.backend.collectionOpen = false;
      try {
        this.backend.openCollection();
      } catch (e) {
        console.error("[kotiya-anki] reopen collection failed after DB export:", e);
      }
    }
  };

  KotiyaAnkiApp.prototype._buildLocalMediaManifest = function (onProgress) {
    var self = this;
    if (!this._mediaHashCache) this._mediaHashCache = new Map();
    var entries = [];
    try {
      entries = (this.vfs.listDir("/data/collection.media") || []).filter(function (e) {
        return e && e.type === "file" && e.name;
      });
    } catch (err) {
      return Promise.reject(new Error("读取本地媒体目录失败，已停止上传以防云端媒体被误删"));
    }

    var files = {};
    var totalBytes = 0;
    var idx = 0;
    function next() {
      if (idx >= entries.length) {
        return Promise.resolve({ version: 1, count: entries.length, totalBytes: totalBytes, files: files });
      }
      var ent = entries[idx++];
      var path = "/data/collection.media/" + ent.name;
      var data;
      try { data = self.vfs.readFile(path); } catch (_) { data = null; }
      if (!data) {
        return Promise.reject(new Error("读取媒体文件失败：" + ent.name + "，已停止上传以防云端媒体被误删"));
      }
      var size = data.byteLength;
      totalBytes += size;
      var cacheKey = ent.name + ":" + size + ":" + String(ent.mtim || "");
      var cachedHash = self._mediaHashCache.get(cacheKey);
      var hashPromise = cachedHash ? Promise.resolve(cachedHash) : self._hashBytesHex(data).then(function (h) {
        self._mediaHashCache.set(cacheKey, h);
        return h;
      });
      return hashPromise.then(function (hash) {
        files[ent.name] = { size: size, hash: hash };
        if (typeof onProgress === "function" && (idx % 20 === 0 || idx === entries.length)) {
          onProgress(idx, entries.length);
        }
        return next();
      });
    }
    return next();
  };

  KotiyaAnkiApp.prototype._fetchCloudMediaManifest = function (accountName) {
    var self = this;
    var auth = this._getSyncAuth();
    if (!auth) return Promise.reject(new Error("登录状态已失效，请重新登录主站后再同步"));
    var enc = encodeURIComponent(accountName);
    var url = this._syncObjectUrl(auth.uid, enc + ".media.json", true);
    return this._fetchWithTimeout(url, { headers: this._getSyncHeaders(null, auth) }, 20000).then(function (r) {
      if (r.status === 404 || r.status === 400) {
        return self._isStorageNotFound(r).then(function (nf) {
          if (nf) return { exists: false, files: {}, count: 0, totalBytes: 0 };
          throw new Error("读取云端媒体清单失败 (" + r.status + ")，已停止同步以防数据不一致");
        });
      }
      if (r.status === 401 || r.status === 403) {
        throw new Error("云端鉴权失败 (" + r.status + ")，请重新登录主站");
      }
      if (!r.ok) throw new Error("读取云端媒体清单失败 (" + r.status + ")，已停止同步以防数据不一致");
      return r.json().then(function (data) {
        if (!data || typeof data !== "object" || !data.files || typeof data.files !== "object") {
          throw new Error("云端媒体清单损坏，已停止同步以防数据不一致");
        }
        return {
          exists: true,
          files: data.files,
          count: Number(data.count) || 0,
          totalBytes: Number(data.totalBytes) || 0
        };
      });
    });
  };

  KotiyaAnkiApp.prototype._extractHttpErrorDetail = function (r) {
    var status = r && r.status != null ? r.status : "?";
    var raw = r && r.responseText ? String(r.responseText).trim() : "";
    if (!raw) return "(" + status + ")";
    try {
      var obj = JSON.parse(raw);
      var msg = obj.message || obj.error || obj.error_description || obj.errorCode || "";
      if (msg) return "(" + status + ": " + String(msg).slice(0, 140) + ")";
    } catch (_) {}
    return "(" + status + ": " + raw.slice(0, 140) + ")";
  };

  KotiyaAnkiApp.prototype._clearSyncTempCache = function () {
    if (this._mediaHashCache && typeof this._mediaHashCache.clear === "function") {
      this._mediaHashCache.clear();
    }
    try {
      var tmpFiles = this.vfs.listDir("/tmp") || [];
      for (var i = 0; i < tmpFiles.length; i++) {
        var name = tmpFiles[i] && tmpFiles[i].name;
        if (name && /^(sync-|restore-|collection-|deck-|notes-|cards-)/.test(name)) {
          this.vfs.deletePath("/tmp/" + name);
        }
      }
    } catch (_) {}
  };

  KotiyaAnkiApp.prototype.cancelActiveSync = function () {
    this._syncCancelRequested = true;
    if (this._activeSyncXhrs) {
      this._activeSyncXhrs.forEach(function (xhr) {
        try { xhr.abort(); } catch (_) {}
      });
      this._activeSyncXhrs.clear();
    }
    if (this._activeSyncDownloads) {
      this._activeSyncDownloads.forEach(function (ctrl) {
        ctrl._kaCancelled = true;
        try { ctrl.abort(); } catch (_) {}
      });
      this._activeSyncDownloads.clear();
    }
    this._clearSyncTempCache();
  };

  KotiyaAnkiApp.prototype._runConcurrentPool = function (items, concurrency, workerFn) {
    var self = this;
    var idx = 0;
    var failed = null;
    var count = Math.max(1, Math.min(concurrency || 3, items.length || 1));
    var runners = [];
    for (var i = 0; i < count; i++) {
      runners.push((function run() {
        if (failed) return Promise.resolve();
        if (self._syncCancelRequested) {
          failed = new Error("已取消同步");
          return Promise.resolve();
        }
        if (idx >= items.length) return Promise.resolve();
        var item = items[idx++];
        return Promise.resolve().then(function () {
          return workerFn(item);
        }).then(run, function (err) {
          failed = err || new Error("传输失败");
        });
      })());
    }
    return Promise.all(runners).then(function () {
      if (failed) throw failed;
    });
  };

  KotiyaAnkiApp.prototype._withRetry = function (fn, maxRetries, onRetry) {
    var self = this;
    var tries = 0;
    var limit = maxRetries != null ? maxRetries : 2;
    function attempt() {
      if (self._syncCancelRequested) return Promise.reject(new Error("已取消同步"));
      return Promise.resolve().then(fn).catch(function (err) {
        if (self._syncCancelRequested) throw err;
        var msg = (err && err.message) ? err.message : "";
        // Do not retry 400/401/403/413 client errors, cancellation, or validation errors
        if (/\((400|401|403|413)[:\)]|已取消|不是有效|体积过大/.test(msg) || tries >= limit) throw err;
        tries++;
        if (typeof onRetry === "function") onRetry(tries, err);
        return new Promise(function (resolve) { setTimeout(resolve, 600 * tries); }).then(attempt);
      });
    }
    return attempt();
  };

  KotiyaAnkiApp.prototype._openSyncProgressModal = function (title, steps, options) {
    options = options || {};
    var staleToast = document.querySelector(".ka-toast");
    if (staleToast) staleToast.remove();
    var oldFloat = document.querySelector(".ka-sync-float");
    if (oldFloat) oldFloat.remove();
    document.querySelectorAll(".ka-modal-backdrop").forEach(function (el) {
      if (el.style.display === "none" && !el.dataset.kaTaskActive) el.remove();
    });

    var host = document.getElementById("kotiyaAnkiQtModals");
    if (!host) {
      host = document.createElement("div");
      host.id = "kotiyaAnkiQtModals";
      document.body.appendChild(host);
    }
    var back = document.createElement("div");
    back.className = "ka-modal-backdrop";
    var card = document.createElement("div");
    card.className = "ka-modal-card";
    var head = document.createElement("div");
    head.className = "ka-modal-head";
    head.innerHTML = "<strong></strong>";
    head.firstChild.textContent = title;

    var headActions = document.createElement("div");
    headActions.className = "ka-sync-head-actions";
    var minBtn = document.createElement("button");
    minBtn.type = "button";
    minBtn.className = "ka-btn sm";
    minBtn.textContent = "后台继续";
    minBtn.title = "最小化到右下角悬浮窗，后台继续同步";
    var x = document.createElement("button");
    x.type = "button";
    x.className = "ka-icon-btn";
    x.textContent = "✕";
    x.title = "最小化到后台";
    headActions.appendChild(minBtn);
    headActions.appendChild(x);
    head.appendChild(headActions);

    var body = document.createElement("div");
    body.className = "ka-modal-body";
    var wrap = document.createElement("div");
    wrap.className = "ka-sync-progress";

    var bar = document.createElement("div");
    bar.className = "ka-sync-bar";
    var fill = document.createElement("div");
    fill.className = "ka-sync-bar-fill indeterminate";
    bar.appendChild(fill);
    wrap.appendChild(bar);

    var meta = document.createElement("div");
    meta.className = "ka-sync-meta";
    var metaLeft = document.createElement("strong");
    metaLeft.textContent = "准备中…";
    var metaRight = document.createElement("span");
    metaRight.textContent = "";
    meta.appendChild(metaLeft);
    meta.appendChild(metaRight);
    wrap.appendChild(meta);

    var list = document.createElement("div");
    list.className = "ka-sync-steps";
    var stepEls = steps.map(function (st) {
      var row = document.createElement("div");
      row.className = "ka-sync-step";
      var main = document.createElement("div");
      main.className = "ka-sync-step-main";
      var stTitle = document.createElement("div");
      stTitle.className = "ka-sync-step-title";
      stTitle.textContent = st;
      var stDetail = document.createElement("div");
      stDetail.className = "ka-sync-step-detail";
      stDetail.textContent = "";
      main.appendChild(stTitle);
      main.appendChild(stDetail);
      var badge = document.createElement("span");
      badge.className = "ka-sync-step-badge";
      badge.textContent = "等待中";
      row.appendChild(main);
      row.appendChild(badge);
      list.appendChild(row);
      return { row: row, detail: stDetail, badge: badge };
    });
    wrap.appendChild(list);

    var activeBox = document.createElement("div");
    activeBox.className = "ka-sync-active-files";
    activeBox.style.display = "none";
    wrap.appendChild(activeBox);

    var summaryBox = document.createElement("div");
    summaryBox.className = "ka-sync-summary";
    summaryBox.style.display = "none";
    wrap.appendChild(summaryBox);

    var foot = document.createElement("div");
    foot.className = "ka-row";
    foot.style.justifyContent = "space-between";
    foot.style.marginTop = "4px";
    var bgBtn = document.createElement("button");
    bgBtn.type = "button";
    bgBtn.className = "ka-btn";
    bgBtn.textContent = "最小化到后台";
    var rightFoot = document.createElement("div");
    rightFoot.className = "ka-row";
    var cancelActionBtn = document.createElement("button");
    cancelActionBtn.type = "button";
    cancelActionBtn.className = "ka-btn danger";
    cancelActionBtn.textContent = options.cancelLabel || "取消上传";
    cancelActionBtn.style.display = typeof options.onCancel === "function" ? "inline-flex" : "none";
    var retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "ka-btn";
    retryBtn.textContent = "↻ 重试";
    retryBtn.style.display = "none";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ka-btn primary";
    closeBtn.textContent = "同步中…";
    closeBtn.disabled = true;
    rightFoot.appendChild(cancelActionBtn);
    rightFoot.appendChild(retryBtn);
    rightFoot.appendChild(closeBtn);
    foot.appendChild(bgBtn);
    foot.appendChild(rightFoot);
    wrap.appendChild(foot);

    body.appendChild(wrap);
    card.appendChild(head);
    card.appendChild(body);
    back.appendChild(card);
    host.appendChild(back);

    // Floating background widget (shown when minimized)
    var floatEl = document.createElement("button");
    floatEl.type = "button";
    floatEl.className = "ka-sync-float";
    floatEl.style.display = "none";
    floatEl.innerHTML =
      '<div class="ka-sync-float-top">' +
        '<span class="ka-sync-float-title"><span class="ka-sync-float-mark"></span><span class="ka-sync-float-label">同步中…</span></span>' +
        '<span class="ka-sync-float-hint">展开</span>' +
      '</div>' +
      '<div class="ka-sync-float-bar"><div class="ka-sync-bar-fill indeterminate"></div></div>' +
      '<div class="ka-sync-float-meta"><span class="ka-sync-float-left">准备中…</span><span class="ka-sync-float-right"></span></div>';
    var fLabel = floatEl.querySelector(".ka-sync-float-label");
    var fFill = floatEl.querySelector(".ka-sync-bar-fill");
    var fLeft = floatEl.querySelector(".ka-sync-float-left");
    var fRight = floatEl.querySelector(".ka-sync-float-right");
    host.appendChild(floatEl);

    var finished = false;
    var closed = false;
    var minimized = false;

    function onBeforeUnload(e) {
      if (!finished && !closed) {
        e.preventDefault();
        e.returnValue = "云同步正在进行中，确定要离开页面吗？";
        return e.returnValue;
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload);

    function setMinimized(m) {
      if (closed) return;
      minimized = !!m;
      back.style.display = minimized ? "none" : "flex";
      floatEl.style.display = minimized ? "grid" : "none";
    }
    function onKeyDown(e) {
      if (e.key === "Escape" && !closed) {
        var all = document.querySelectorAll(".ka-modal-backdrop");
        if (!all.length || all[all.length - 1] !== back) return;
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (finished) close();
        else setMinimized(true);
      }
    }
    function close() {
      if (!finished || closed) return;
      closed = true;
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("keydown", onKeyDown, true);
      back.remove();
      floatEl.remove();
    }
    minBtn.onclick = function () { setMinimized(true); };
    bgBtn.onclick = function () { setMinimized(true); };
    floatEl.onclick = function () { setMinimized(false); };
    x.onclick = function () { if (finished) close(); else setMinimized(true); };
    closeBtn.onclick = close;
    cancelActionBtn.onclick = function () {
      cancelActionBtn.disabled = true;
      cancelActionBtn.textContent = "正在取消…";
      if (typeof options.onCancel === "function") options.onCancel();
    };
    retryBtn.onclick = function () {
      if (typeof options.onRetry === "function") {
        close();
        options.onRetry();
      }
    };
    var downOnBack2 = false;
    back.addEventListener("pointerdown", function (e) { downOnBack2 = e.target === back; });
    back.onclick = function (e) {
      if (e.target === back && downOnBack2) {
        if (finished) close();
        else setMinimized(true);
      }
      downOnBack2 = false;
    };
    document.addEventListener("keydown", onKeyDown, true);

    var badgeTextMap = { pending: "等待中", active: "进行中", done: "已完成", error: "失败" };
    var self = this;

    return {
      setStep: function (idx, status, detail) {
        var el = stepEls[idx];
        if (!el) return;
        el.row.className = "ka-sync-step" + (status === "active" ? " active" : status === "error" ? " error" : "");
        el.badge.className = "ka-sync-step-badge" + (status === "active" ? " active" : status === "done" ? " done" : status === "error" ? " error" : "");
        el.badge.textContent = badgeTextMap[status] || status;
        if (detail != null) el.detail.textContent = detail;
      },
      setActiveFiles: function (entries) {
        if (!entries || !entries.length) {
          activeBox.style.display = "none";
          activeBox.innerHTML = "";
          return;
        }
        activeBox.style.display = "grid";
        activeBox.innerHTML = entries.map(function (it) {
          return '<div class="ka-sync-active-file"><span>' + escHtml(it.name) + '</span><span>' + escHtml(it.info || "") + '</span></div>';
        }).join("");
      },
      setProgress: function (loaded, total, speedBps, label) {
        if (label != null) {
          metaLeft.textContent = label;
          fLabel.textContent = label;
          fLeft.textContent = label;
        }
        if (total && total > 0) {
          var pct = Math.max(0, Math.min(100, Math.round((loaded / total) * 100)));
          fill.className = "ka-sync-bar-fill";
          fill.style.width = pct + "%";
          fFill.className = "ka-sync-bar-fill";
          fFill.style.width = pct + "%";
          var parts = [pct + "%", self._formatBytes(loaded) + " / " + self._formatBytes(total)];
          var spd = self._formatSpeed(speedBps);
          if (spd) parts.push(spd);
          metaRight.textContent = parts.join(" · ");
          fRight.textContent = pct + "% · " + (spd || (loaded > 0 ? self._formatBytes(loaded) : "准备中"));
        } else {
          fill.className = "ka-sync-bar-fill indeterminate";
          fill.style.width = "";
          fFill.className = "ka-sync-bar-fill indeterminate";
          fFill.style.width = "";
          var parts2 = [];
          if (loaded > 0) parts2.push(self._formatBytes(loaded));
          var spd2 = self._formatSpeed(speedBps);
          if (spd2) parts2.push(spd2);
          metaRight.textContent = parts2.join(" · ");
          fRight.textContent = parts2.join(" · ");
        }
      },
      finish: function (ok, summary) {
        finished = true;
        window.removeEventListener("beforeunload", onBeforeUnload);
        activeBox.style.display = "none";
        fill.className = "ka-sync-bar-fill " + (ok ? "done" : "error");
        fill.style.width = ok ? "100%" : (fill.style.width || "100%");
        fFill.className = "ka-sync-bar-fill " + (ok ? "done" : "error");
        fFill.style.width = ok ? "100%" : (fFill.style.width || "100%");
        floatEl.className = "ka-sync-float " + (ok ? "done" : "error");
        fLabel.textContent = ok ? "任务已完成" : "任务失败";
        fLeft.textContent = ok ? "100%" : "点击查看详情";
        fRight.textContent = "";
        metaLeft.textContent = ok ? "已完成" : "失败";
        if (ok) metaRight.textContent = "100%";
        summaryBox.style.display = "block";
        summaryBox.className = "ka-sync-summary " + (ok ? "ok" : "err");
        summaryBox.textContent = summary || (ok ? "已完成。" : "过程中出现错误。");
        minBtn.style.display = "none";
        bgBtn.style.display = "none";
        cancelActionBtn.style.display = "none";
        foot.style.justifyContent = "flex-end";
        x.title = "关闭";
        closeBtn.disabled = false;
        closeBtn.textContent = ok ? "完成" : "关闭";
        if (!ok && typeof options.onRetry === "function") {
          retryBtn.style.display = "inline-flex";
        }
        if (minimized) {
          self.toast(ok ? "✓ 任务完成" : "✕ 任务失败，点击右下角查看详情", 4000);
        }
      },
      minimize: function () { setMinimized(true); },
      close: close
    };
  };

  // Stall-based timeout: resets whenever bytes keep flowing (never kills a healthy large upload at 60s!)
  KotiyaAnkiApp.prototype._xhrUploadWithProgress = function (url, headers, body, stallTimeoutMs, onProgress, method) {
    var self = this;
    if (self._syncCancelRequested) {
      return Promise.reject(new Error("已取消同步"));
    }
    if (!self._activeSyncXhrs) self._activeSyncXhrs = new Set();
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      self._activeSyncXhrs.add(xhr);
      var startTs = Date.now();
      var stallMs = stallTimeoutMs || 45000;
      var stallTimer = null;
      var settled = false;
      function cleanupXhr() {
        if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
        if (self._activeSyncXhrs) self._activeSyncXhrs.delete(xhr);
      }
      function armStall() {
        if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
        stallTimer = setTimeout(function () {
          if (settled) return;
          settled = true;
          try { xhr.abort(); } catch (_) {}
          cleanupXhr();
          reject(new Error("连续 " + Math.round(stallMs / 1000) + " 秒无上传进度，网络可能已中断"));
        }, stallMs);
      }
      xhr.open(method || "POST", url, true);
      // Very generous upper bound (30 min) as final safety net; real detection is armStall()
      xhr.timeout = 30 * 60 * 1000;
      if (headers) {
        Object.keys(headers).forEach(function (k) {
          xhr.setRequestHeader(k, headers[k]);
        });
      }
      armStall();
      if (xhr.upload && typeof onProgress === "function") {
        xhr.upload.onprogress = function (e) {
          armStall();
          var loaded = e.loaded || 0;
          var total = e.lengthComputable ? e.total : 0;
          var elapsedSec = Math.max(0.05, (Date.now() - startTs) / 1000);
          onProgress(loaded, total, loaded / elapsedSec);
        };
      }
      xhr.onload = function () {
        cleanupXhr();
        if (settled) return;
        settled = true;
        resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, responseText: xhr.responseText });
      };
      xhr.onabort = function () {
        cleanupXhr();
        if (settled) return;
        settled = true;
        reject(new Error("已取消同步"));
      };
      xhr.onerror = function () {
        cleanupXhr();
        if (settled) return;
        settled = true;
        reject(new Error("网络连接失败"));
      };
      xhr.ontimeout = function () {
        cleanupXhr();
        if (settled) return;
        settled = true;
        reject(new Error("上传超时，请检查网络后重试"));
      };
      xhr.send(body);
    });
  };

  KotiyaAnkiApp.prototype._downloadWithProgress = function (url, stallTimeoutMs, onProgress, headers) {
    var self = this;
    if (this._syncCancelRequested) {
      var ce = new Error("已取消同步"); ce._kaCancelled = true;
      return Promise.reject(ce);
    }
    var stallMs = stallTimeoutMs || 45000;
    var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    if (ctrl) {
      if (!this._activeSyncDownloads) this._activeSyncDownloads = new Set();
      this._activeSyncDownloads.add(ctrl);
    }
    var opts = ctrl ? { signal: ctrl.signal } : {};
    if (headers) opts.headers = headers;
    var stallTimer = null;
    function clearStall() {
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
      if (ctrl && self._activeSyncDownloads) self._activeSyncDownloads.delete(ctrl);
    }
    function armStall() {
      clearStall();
      stallTimer = setTimeout(function () {
        if (ctrl) ctrl.abort();
      }, stallMs);
    }
    armStall();
    return fetch(url, opts).then(function (r) {
      armStall();
      if (!r.ok) {
        clearStall();
        if (r.status === 404 || r.status === 400) {
          return r.text().catch(function () { return ""; }).then(function (txt) {
            var nf = r.status === 404;
            if (!nf) {
              try {
                var obj = JSON.parse(txt || "{}");
                nf = String(obj.statusCode) === "404" || obj.error === "not_found" || obj.code === "NoSuchKey";
              } catch (_) {}
            }
            return { ok: false, status: r.status, bytes: null, notFound: nf };
          });
        }
        return { ok: false, status: r.status, bytes: null, notFound: false };
      }
      var contentLen = parseInt(r.headers.get("Content-Length") || "0", 10) || 0;
      if (!r.body || typeof r.body.getReader !== "function") {
        return r.arrayBuffer().then(function (buf) {
          clearStall();
          var u8 = new Uint8Array(buf);
          if (typeof onProgress === "function") onProgress(u8.byteLength, contentLen || u8.byteLength, 0);
          return { ok: true, status: r.status, bytes: u8 };
        });
      }
      var reader = r.body.getReader();
      var chunks = [];
      var received = 0;
      var startTs = Date.now();
      function pump() {
        return reader.read().then(function (res) {
          armStall();
          if (res.done) {
            clearStall();
            var out = new Uint8Array(received);
            var offset = 0;
            for (var i = 0; i < chunks.length; i++) {
              out.set(chunks[i], offset);
              offset += chunks[i].byteLength;
            }
            if (typeof onProgress === "function") {
              var elapsedEnd = Math.max(0.05, (Date.now() - startTs) / 1000);
              onProgress(received, contentLen || received, received / elapsedEnd);
            }
            return { ok: true, status: r.status, bytes: out };
          }
          if (res.value) {
            chunks.push(res.value);
            received += res.value.byteLength;
            if (typeof onProgress === "function") {
              var elapsed = Math.max(0.05, (Date.now() - startTs) / 1000);
              onProgress(received, contentLen, received / elapsed);
            }
          }
          return pump();
        });
      }
      return pump();
    }).catch(function (err) {
      clearStall();
      if (err && err.name === "AbortError") {
        if ((ctrl && ctrl._kaCancelled) || self._syncCancelRequested) {
          var ce2 = new Error("已取消同步"); ce2._kaCancelled = true;
          throw ce2;
        }
        throw new Error("连续 " + Math.round(stallMs / 1000) + " 秒无下载进度，网络可能已中断");
      }
      throw err;
    });
  };

  // Binary media pack format "KMP1": collapses thousands of tiny media files into ~4 MB HTTP uploads
  KotiyaAnkiApp.prototype._encodeMediaPack = function (entries) {
    var enc = new TextEncoder();
    var encoded = [];
    var total = 8; // "KMP1" (4) + count uint32 (4)
    for (var i = 0; i < entries.length; i++) {
      var hBytes = enc.encode(entries[i].hash);
      var dBytes = entries[i].data;
      encoded.push({ h: hBytes, d: dBytes });
      total += 2 + hBytes.byteLength + 4 + dBytes.byteLength;
    }
    var out = new Uint8Array(total);
    var dv = new DataView(out.buffer);
    out[0] = 0x4b; out[1] = 0x4d; out[2] = 0x50; out[3] = 0x31; // "KMP1"
    dv.setUint32(4, encoded.length, true);
    var off = 8;
    for (var j = 0; j < encoded.length; j++) {
      var e = encoded[j];
      dv.setUint16(off, e.h.byteLength, true); off += 2;
      out.set(e.h, off); off += e.h.byteLength;
      dv.setUint32(off, e.d.byteLength, true); off += 4;
      out.set(e.d, off); off += e.d.byteLength;
    }
    return out;
  };

  KotiyaAnkiApp.prototype._decodeMediaPack = function (bytes) {
    if (!bytes || bytes.byteLength < 8 ||
        bytes[0] !== 0x4b || bytes[1] !== 0x4d || bytes[2] !== 0x50 || bytes[3] !== 0x31) {
      throw new Error("媒体分包格式无效（缺少 KMP1 文件头）");
    }
    var dec = new TextDecoder();
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var count = dv.getUint32(4, true);
    var map = new Map();
    var off = 8;
    for (var i = 0; i < count; i++) {
      if (off + 2 > bytes.byteLength) throw new Error("媒体分包已截断");
      var hLen = dv.getUint16(off, true); off += 2;
      if (off + hLen + 4 > bytes.byteLength) throw new Error("媒体分包已截断");
      var hash = dec.decode(bytes.subarray(off, off + hLen)); off += hLen;
      var dLen = dv.getUint32(off, true); off += 4;
      if (off + dLen > bytes.byteLength) throw new Error("媒体分包已截断");
      map.set(hash, bytes.slice(off, off + dLen));
      off += dLen;
    }
    return map;
  };

  // Incremental upload: db-only package + hash-deduped media packs (KMP1,
  // ~8 MB each) + media manifest + meta v4. A full .colpkg with media easily
  // exceeds the 50 MB single-file limit of the storage plan, and re-uploading
  // unchanged media every sync wastes the user's bandwidth. The restore side
  // already speaks this format (syncMode "incremental", version 4).
  KotiyaAnkiApp.prototype._doUploadColpkg = function (u, localStats) {
    var self = this;
    if (this._syncBusy) { this.toast("正在同步中，请稍候…"); return Promise.resolve(); }
    this._syncBusy = true;
    this._syncCancelRequested = false;

    var enc = encodeURIComponent(u.name);
    var pinnedAuth = this._getSyncAuth();
    var cloudMetaAtStart = (localStats && localStats._cloudMetaSnapshot) || null;
    var ui = this._openSyncProgressModal("⬆ 增量上传到云端（" + u.name + "）", [
      "比对本地与云端媒体差异",
      "上传新增/变更媒体分包",
      "上传牌库数据库 (.db.colpkg)",
      "上传媒体清单与存档清单"
    ], {
      cancelLabel: "取消上传",
      onCancel: function () { self.cancelActiveSync(); },
      onRetry: function () { self._doUploadColpkg(u, localStats); }
    });

    var activeStep = 0;
    var meta = null;
    var PACK_TARGET = 8 * 1024 * 1024;
    var SINGLE_LIMIT = 45 * 1024 * 1024;

    function yieldPaint() {
      return new Promise(function (resolve) {
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(function () { setTimeout(resolve, 40); });
        } else {
          setTimeout(resolve, 40);
        }
      });
    }

    // Every object upload re-reads a fresh token first: packaging and media
    // hashing can take minutes, and a token captured at the start may expire
    // mid-sync ("exp" claim timestamp check failed).
    function uploadSingleObject(objectPath, payload, contentType, stallMs, onProgress, labelText) {
      function attemptOnce() {
        return self._ensureFreshSyncAuth(300).then(function (auth) {
          if (pinnedAuth && (auth.uid !== pinnedAuth.uid || auth.ownUid !== pinnedAuth.ownUid)) {
            throw new Error("同步期间登录账号已切换，已停止上传以防写错空间");
          }
          var targetUrl = self._syncObjectUrl(auth.uid, objectPath, false);
          var reqHeaders = self._getSyncHeaders({
            "Content-Type": contentType,
            "x-upsert": "true"
          }, auth);
          return self._xhrUploadWithProgress(
            targetUrl, reqHeaders, payload, stallMs, onProgress, "POST"
          ).then(function (r) {
            if (r.ok) return r;
            var bodyTxt = String(r.responseText || "");
            if (r.status === 400 && /already exists|duplicate/i.test(bodyTxt)) {
              return self._xhrUploadWithProgress(
                targetUrl, reqHeaders, payload, stallMs, onProgress, "PUT"
              ).then(function (r2) {
                if (r2.ok) return r2;
                throw new Error(labelText + "失败 " + self._extractHttpErrorDetail(r2));
              });
            }
            if (r.status === 413) {
              throw new Error(labelText + "失败：单文件体积过大（" + self._formatBytes(payload.byteLength || payload.length) + "），超出云端单文件限制");
            }
            var err = new Error(labelText + "失败 " + self._extractHttpErrorDetail(r));
            err._expFailed = /exp.*claim|timestamp check failed|jwt expired|token.*expired|invalid jwt/i.test(bodyTxt);
            throw err;
          });
        });
      }
      return self._withRetry(function () {
        return attemptOnce().catch(function (err) {
          if (err && err._expFailed) {
            // Token expired between the freshness check and the server:
            // renew once via the main site and retry this object.
            return self._ensureFreshSyncAuth(3600).then(attemptOnce);
          }
          throw err;
        });
      }, 2, function (attempt) {
        ui.setStep(activeStep, "active", "网络波动，正在第 " + attempt + " 次重试…");
      });
    }

    function assertCloudUnchanged() {
      return self._fetchCloudMeta(u.name).then(function (res) {
        var nowMeta = res.exists ? res.meta : null;
        var a = cloudMetaAtStart, b = nowMeta;
        var changed = (!!a !== !!b) ||
          (a && b && (Number(a.updatedAt) !== Number(b.updatedAt) || a.deviceId !== b.deviceId));
        if (changed) {
          throw new Error("上传期间云端已被其他设备更新，已停止本次上传，请重新同步");
        }
      });
    }

    var localManifest = null;
    var cloudFiles = {};
    var packsToUpload = []; // {name, entries:[{hash,data}], bytes}
    var newFileCount = 0;
    var newBytes = 0;

    return yieldPaint().then(function () {
      if (self._syncCancelRequested) throw new Error("已取消同步");
      ui.setStep(0, "active", "正在计算本地媒体指纹…");
      return self._ensureFreshSyncAuth(600);
    }).then(function () {
      return Promise.all([
        self._buildLocalMediaManifest(function (done, total) {
          ui.setStep(0, "active", "正在计算本地媒体指纹 " + done + "/" + total + "…");
        }),
        self._fetchCloudMediaManifest(u.name)
      ]);
    }).then(function (pair) {
      localManifest = pair[0];
      cloudFiles = (pair[1] && pair[1].exists && pair[1].files) ? pair[1].files : {};

      // hash -> existing pack (unchanged media stays where it already is)
      var cloudHashPack = {};
      Object.keys(cloudFiles).forEach(function (name) {
        var info = cloudFiles[name] || {};
        if (info.hash) cloudHashPack[info.hash] = info.pack || null;
      });

      var pendingByHash = {}; // hash -> {name, size}
      Object.keys(localManifest.files).forEach(function (name) {
        var info = localManifest.files[name];
        if (Object.prototype.hasOwnProperty.call(cloudHashPack, info.hash)) {
          info.pack = cloudHashPack[info.hash];
        } else if (!pendingByHash[info.hash]) {
          pendingByHash[info.hash] = { name: name, size: info.size };
        }
      });

      var pending = Object.keys(pendingByHash).map(function (hash) {
        return { hash: hash, name: pendingByHash[hash].name, size: pendingByHash[hash].size };
      });
      pending.sort(function (a, b) { return b.size - a.size; });
      newFileCount = pending.length;
      newBytes = pending.reduce(function (sum, it) { return sum + it.size; }, 0);

      // Greedy pack grouping, largest first; a single oversized media file
      // cannot be split by the KMP1 format and must fail loudly, not silently.
      var groups = [];
      pending.forEach(function (it) {
        if (it.size > SINGLE_LIMIT) {
          throw new Error("媒体文件 " + it.name + " 有 " + self._formatBytes(it.size) +
            "，超过云端单文件限制，无法同步；请先压缩或移除该文件");
        }
        var placed = false;
        for (var i = 0; i < groups.length; i++) {
          if (groups[i].bytes + it.size <= PACK_TARGET) {
            groups[i].items.push(it);
            groups[i].bytes += it.size;
            placed = true;
            break;
          }
        }
        if (!placed) groups.push({ items: [it], bytes: it.size });
      });

      // Deterministic pack names from content hashes: retries overwrite the
      // same object instead of littering the bucket.
      return Promise.all(groups.map(function (g) {
        var seed = g.items.map(function (it) { return it.hash; }).sort().join(",");
        return self._hashBytesHex(new TextEncoder().encode(seed)).then(function (h) {
          var packName = "p-" + h.slice(0, 20) + ".kmp";
          g.items.forEach(function (it) {
            Object.keys(localManifest.files).forEach(function (name) {
              if (localManifest.files[name].hash === it.hash) {
                localManifest.files[name].pack = packName;
              }
            });
          });
          packsToUpload.push({ name: packName, items: g.items, bytes: g.bytes });
        });
      }));
    }).then(function () {
      ui.setStep(0, "done", "本地媒体 " + localManifest.count + " 个 · 需上传 " +
        newFileCount + " 个（" + self._formatBytes(newBytes) + "）");
      activeStep = 1;
      if (!packsToUpload.length) {
        ui.setStep(1, "done", "媒体无变化，跳过");
        return;
      }
      var doneBytes = 0;
      var donePacks = 0;
      ui.setStep(1, "active", "正在上传媒体分包 0/" + packsToUpload.length + "…");
      ui.setProgress(0, newBytes, 0, "正在上传媒体");
      return self._runConcurrentPool(packsToUpload, 3, function (pack) {
        var entries = pack.items.map(function (it) {
          var data = self.vfs.readFile("/data/collection.media/" + it.name);
          if (!data) throw new Error("读取媒体文件失败：" + it.name);
          return { hash: it.hash, data: data };
        });
        var packBytes = self._encodeMediaPack(entries);
        var lastLoaded = 0;
        return uploadSingleObject(
          enc + "/packs/" + pack.name,
          packBytes,
          "application/octet-stream",
          45000,
          function (loaded) {
            doneBytes += Math.max(0, loaded - lastLoaded);
            lastLoaded = loaded;
            ui.setProgress(Math.min(doneBytes, newBytes), newBytes, 0,
              "正在上传媒体 " + donePacks + "/" + packsToUpload.length + " 包");
          },
          "上传媒体分包"
        ).then(function () {
          donePacks++;
          ui.setStep(1, "active", "正在上传媒体分包 " + donePacks + "/" + packsToUpload.length + "…");
        });
      }).then(function () {
        ui.setStep(1, "done", packsToUpload.length + " 个分包 · " + self._formatBytes(newBytes));
      });
    }).then(function () {
      if (self._syncCancelRequested) throw new Error("已取消同步");
      return assertCloudUnchanged();
    }).then(function () {
      activeStep = 2;
      ui.setStep(2, "active", "正在打包并上传牌库数据库…");
      var dbBytes = self._exportDbOnlyPackageBytes();
      ui.setProgress(0, dbBytes.byteLength, 0, "正在上传 .db.colpkg");
      return uploadSingleObject(
        enc + ".db.colpkg",
        dbBytes,
        "application/octet-stream",
        45000,
        function (loaded, total, speedBps) {
          ui.setProgress(loaded, total || dbBytes.byteLength, speedBps, "正在上传 .db.colpkg");
        },
        "上传数据库包"
      ).then(function () {
        ui.setStep(2, "done", self._formatBytes(dbBytes.byteLength));
        return dbBytes.byteLength;
      });
    }).then(function (dbSize) {
      activeStep = 3;
      ui.setStep(3, "active", "正在上传媒体清单与存档清单…");
      var mediaManifest = {
        version: 1,
        count: localManifest.count,
        totalBytes: localManifest.totalBytes,
        files: localManifest.files
      };
      return uploadSingleObject(
        enc + ".media.json",
        JSON.stringify(mediaManifest),
        "application/json",
        30000,
        null,
        "上传媒体清单"
      ).then(function () {
        // Meta goes last: it is the pointer other devices trust.
        meta = {
          version: 4,
          syncMode: "incremental",
          updatedAt: Date.now(),
          deviceId: self._getSyncDeviceId(),
          cardCount: localStats.cardCount,
          noteCount: localStats.noteCount,
          studiedToday: localStats.studiedToday,
          dbBytes: dbSize,
          colpkgBytes: dbSize,
          mediaCount: localManifest.count,
          mediaBytes: localManifest.totalBytes
        };
        return assertCloudUnchanged().then(function () {
          return uploadSingleObject(
          enc + ".meta.json",
          JSON.stringify(meta),
          "application/json",
          30000,
          null,
          "上传存档清单"
          );
        });
      });
    }).then(function () {
      ui.setStep(3, "done", "版本 v4 · 增量同步");
      self._setSyncBaseline(u.name, meta);
      ui.finish(true, "增量上传完成（" + meta.cardCount + " 张卡，媒体 " +
        meta.mediaCount + " 个，本次新传 " + newFileCount + " 个）。");
      return meta;
    }).catch(function (err) {
      if (self._syncCancelRequested) {
        self._clearSyncTempCache();
        ui.setStep(activeStep, "error", "已由用户取消");
        ui.finish(false, "已取消上传（本地未受影响；云端分包/数据库可能已部分更新，重新上传即可对齐）。");
        return;
      }
      var msg = err && err.message ? err.message : "网络错误";
      ui.setStep(activeStep, "error", msg);
      ui.finish(false, "上传失败：" + msg);
    }).finally(function () {
      self._syncBusy = false;
      self._syncCancelRequested = false;
    });
  };

  KotiyaAnkiApp.prototype.syncCloudUp = function (opts) {
    if (this._tabReadOnly) { this.toast("本页只读，请在原标签页同步或点顶部横幅接管", 3500); return Promise.resolve(); }
    var self = this;
    if (!this._acquireOp("sync")) { this.toast("正在同步/导入中，请稍候…"); return Promise.resolve(); }
    return this._resolveSyncSpace().then(function () { return self._syncCloudUpNow(opts); })
      .catch(function (err) { self.toast(err.message, 5000); })
      .then(function () { self._releaseOp("sync"); });
  };

  KotiyaAnkiApp.prototype._syncCloudUpNow = function (opts) {
    var self = this;
    opts = opts || {};
    var u = this._getSyncAccount();
    if (!u) { this.toast("请先在主站登录账号再同步"); return Promise.resolve(); }
    if (this._syncBusy) { this.toast("正在同步中，请稍候…"); return Promise.resolve(); }

    var localStats = this._collectLocalSyncStats();
    var baseline = this._getSyncBaseline(u.name);
    if (opts.force) {
      return this._fetchCloudMeta(u.name).then(function (res) {
        localStats._cloudMetaSnapshot = res.exists ? res.meta : null;
        return self._doUploadColpkg(u, localStats);
      }).catch(function () { return self._doUploadColpkg(u, localStats); });
    }

    this.toast("正在检查云端存档…", 2000);
    return this._fetchCloudMeta(u.name).then(function (res) {
      if (res.exists && res.meta) {
        localStats._cloudMetaSnapshot = res.meta;
        var reasons = self._detectUploadConflicts(localStats, res.meta, baseline);
        if (reasons.length) {
          self._openUploadConflictModal(u, localStats, baseline, res.meta, reasons);
          return;
        }
        return self._doUploadColpkg(u, localStats);
      }
      // Meta missing but data objects remain (interrupted upload / deleted
      // meta): never silently overwrite what may be the only copy.
      var auth = self._getSyncAuth();
      return self._listCloudAnkiFiles(auth).then(function (files) {
        var residual = (files || []).some(function (f) {
          return f && (f.name === u.name + ".db.colpkg" || f.name === u.name + ".media.json" ||
            f.name === u.name + ".colpkg");
        });
        if (residual) {
          self._openUploadConflictModal(u, localStats, baseline, null,
            self._detectUploadConflicts(localStats, null, baseline, { residual: true }));
          return;
        }
        return self._doUploadColpkg(u, localStats);
      });
    }).catch(function (err) {
      self.toast("无法检查云端状态，已取消上传：" + (err && err.message ? err.message : "网络错误"));
    });
  };

  KotiyaAnkiApp.prototype._doDownloadLegacyJson = function (u, preloadedCards) {
    var self = this;
    var p = Array.isArray(preloadedCards)
      ? Promise.resolve({ exists: true, cards: preloadedCards })
      : this._fetchLegacyJson(u.name);
    return p.then(function (leg) {
      if (!leg.exists || !leg.cards) {
        self.toast("云端暂无备份");
        return;
      }
      var nts = self.backend.call("get_notetype_names");
      var basic = nts.find(function (x) { return x.name === "问答题"; }) || nts[0];
      var clozeNt = nts.find(function (x) { return x.name === "填空题"; }) || basic;
      self._migrateLegacyCards(leg.cards, basic, clozeNt);
      return self.vfs.flush().then(function () {
        self.loadQueue();
        self.toast("已兼容导入旧版云端备份（" + leg.cards.length + " 张卡片）");
        self.render();
      });
    });
  };

  KotiyaAnkiApp.prototype._restoreIncrementalBytes = function (dbBytes, downloadedFiles, cloudFilesMap, opts) {
    var self = this;
    opts = opts || {};
    if (!this._isValidZipBytes(dbBytes)) {
      return Promise.reject(new Error("云端数据库包无效或已损坏，已保留本地数据"));
    }
    // Validate every incoming media name/size BEFORE touching local data.
    var dlNames = Object.keys(downloadedFiles || {});
    for (var vi = 0; vi < dlNames.length; vi++) {
      if (!this._isSafeMediaName(dlNames[vi])) {
        return Promise.reject(new Error("云端媒体清单含非法文件名，已停止恢复（本地未改动）：" + dlNames[vi]));
      }
      var expect = cloudFilesMap && cloudFilesMap[dlNames[vi]];
      if (expect && expect.size && downloadedFiles[dlNames[vi]].byteLength !== Number(expect.size)) {
        return Promise.reject(new Error("媒体文件大小校验失败：" + dlNames[vi] + "，已停止恢复（本地未改动）"));
      }
    }
    // Slim snapshot: DB + only media this restore may overwrite (downloaded)
    // or delete (orphans absent from the cloud manifest). Everything else
    // is untouched, so rollback never needs the whole media library.
    var snapshot;
    var tmpPath = "/tmp/restore-inc-" + Date.now() + ".colpkg";
    try {
      var touchNames = dlNames.slice();
      if (cloudFilesMap) {
        var existingNow = this.vfs.listDir("/data/collection.media") || [];
        for (var oi = 0; oi < existingNow.length; oi++) {
          if (existingNow[oi].type === "file" && !cloudFilesMap[existingNow[oi].name]) {
            touchNames.push(existingNow[oi].name);
          }
        }
      }
      snapshot = this._snapshotLocalLibrary(touchNames);
      this.vfs.writeFile(tmpPath, dbBytes);
    } catch (prepErr) {
      // Nothing local has been modified yet; say so instead of surfacing
      // a bare engine error (e.g. stack overflow) with no context.
      return Promise.reject(new Error("恢复准备失败（本地未改动）：" +
        (prepErr && prepErr.message ? prepErr.message : prepErr)));
    }

    return this.backend.closeCollection(false).then(function () {
      try {
        self.vfs.deletePath("/data/collection.anki2.lock");
        self.vfs.deletePath("/data/collection.anki2-wal");
        self.vfs.deletePath("/data/collection.anki2-shm");

        self.backend.call("import_collection_package", {
          colPath: "/data/collection.anki2",
          backupPath: tmpPath,
          mediaFolder: "/data/collection.media",
          mediaDb: "/data/collection.media.db2"
        });
      } finally {
        self.vfs.deletePath(tmpPath);
      }

      // Apply only newly downloaded media files (keep unchanged existing
      // media intact!), in batches with yields so 4400 files / 111MB
      // never monopolize the main thread or the JS stack on iOS Safari.
      var names = Object.keys(downloadedFiles || {});
      var writeBatch = function (start) {
        var end = Math.min(start + 200, names.length);
        for (var i = start; i < end; i++) {
          var fname = names[i];
          if (!self._isSafeMediaName(fname)) {
            throw new Error("云端媒体清单含非法文件名，已停止恢复：" + fname);
          }
          self.vfs.writeFile("/data/collection.media/" + fname, downloadedFiles[fname]);
        }
        if (end >= names.length) return Promise.resolve();
        return self.vfs.flush().then(function () {
          return new Promise(function (r) { setTimeout(r, 0); });
        }).then(function () { return writeBatch(end); });
      };
      return writeBatch(0).then(function () {
      // Remove orphaned local media files no longer in cloud manifest (only when manifest loaded)
      if (cloudFilesMap) {
        var existing = self.vfs.listDir("/data/collection.media") || [];
        for (var j = 0; j < existing.length; j++) {
          if (existing[j].type === "file" && !cloudFilesMap[existing[j].name]) {
            self.vfs.deletePath("/data/collection.media/" + existing[j].name);
          }
        }
      }
      self._revokeMediaCache();
      self.backend.openCollection();
      if (self._mediaHashCache) self._mediaHashCache.clear();
      return self.vfs.flush();
      });
    }).catch(function (err) {
      // Half-restored state must never survive: roll DB + media back to
      // the pre-restore snapshot, then surface the original error.
      var origMsg = err && err.message ? err.message : err;
      return self._rollbackLocalLibrary(snapshot).then(function () {
        try { self.backend.openCollection(); } catch (_) {}
        if (self._mediaHashCache) self._mediaHashCache.clear();
        throw new Error("恢复失败，已回滚到恢复前的本地数据：" + origMsg);
      }, function (rbErr) {
        try { self.backend.openCollection(); } catch (_) {}
        if (self._mediaHashCache) self._mediaHashCache.clear();
        throw new Error("恢复失败，且回滚失败，本地数据可能不完整，请重新从云端恢复。原错误：" +
          origMsg + "；回滚错误：" + (rbErr && rbErr.message ? rbErr.message : rbErr));
      });
    }).then(function () {
      snapshot = null;
      self._resetNavState();
      if (self.pyHost && self.pyHost.py) {
        try {
          self.pyHost.py.runPython(
            "import aqt\n" +
            "if getattr(aqt, 'mw', None) is not None:\n" +
            "    aqt.mw.col = None\n" +
            "    aqt.mw.attach_collection()\n"
          );
        } catch (_) {}
      }
      var decks = [];
      try { decks = self.backend.call("get_deck_names", { skipEmptyDefault: false, includeFiltered: true }) || []; } catch (_) {}
      var matched = decks.find(function (d) { return d.id === self.currentDeckId; });
      if (matched) self.currentDeckName = matched.name;
      else if (decks.length) { self.currentDeckId = decks[0].id; self.currentDeckName = decks[0].name; }
      else { self.currentDeckId = 1; self.currentDeckName = "默认"; }

      self.cur = null;
      self.queue = [];
      self.flipped = false;
      self.typedAnswer = "";
      self.loadQueue();

      var stats = self._collectLocalSyncStats();
      if (opts.accountName) {
        var meta = opts.cloudMeta ? Object.assign({}, opts.cloudMeta) : {};
        meta.updatedAt = Number(meta.updatedAt) || Date.now();
        meta.cardCount = stats.cardCount;
        meta.noteCount = stats.noteCount;
        meta.studiedToday = stats.studiedToday;
        self._setSyncBaseline(opts.accountName, meta);
      }
      self.render();
      return stats;
    });
  };

  KotiyaAnkiApp.prototype._doDownloadColpkg = function (u, cloudMeta) {
    var self = this;
    var auth = this._getSyncAuth();
    if (!auth) {
      this.toast("登录令牌已失效或缺失，请重新登录主站后再恢复");
      return Promise.resolve();
    }
    var pinnedUid = auth.uid;
    var pinnedOwnUid = auth.ownUid;
    function freshDownload(objectPath, bustCache, stallMs, onProgress) {
      return self._ensureFreshSyncAuth(300).then(function (fresh) {
        if (fresh.uid !== pinnedUid || fresh.ownUid !== pinnedOwnUid) {
          throw new Error("恢复期间登录账号已切换，已停止恢复以防混档");
        }
        return self._downloadWithProgress(
          self._syncObjectUrl(fresh.uid, objectPath, bustCache),
          stallMs, onProgress, self._getSyncHeaders(null, fresh)
        );
      });
    }
    if (this._syncBusy) { this.toast("正在同步中，请稍候…"); return Promise.resolve(); }
    this._syncBusy = true;
    this._syncCancelRequested = false;

    var enc = encodeURIComponent(u.name);
    var isIncremental = !!(cloudMeta && (cloudMeta.syncMode === "incremental" || cloudMeta.version >= 4));
    var ui = this._openSyncProgressModal(
      isIncremental ? "⬇ 增量恢复（" + u.name + "）" : "⬇ 正在从云端恢复（" + u.name + "）",
      isIncremental
        ? ["下载牌库数据库 (.db.colpkg)", "比对本地与云端媒体差异", "并发下载缺失/变更媒体", "合并写入本地牌库并刷新"]
        : ["下载 " + u.name + ".colpkg", "校验压缩包完整性（ZIP 文件头）", "替换本地牌库与媒体并持久化", "更新本地同步基线与界面"],
      {
        cancelLabel: "取消恢复",
        onCancel: function () { self.cancelActiveSync(); },
        onRetry: function () { self._doDownloadColpkg(u, cloudMeta); }
      }
    );
    var activeStep = 0;

    if (isIncremental) {
      var dbBytes;
      var cloudManifest;
      var downloadedFiles = {};
      var skippedCount = 0;
      ui.setStep(0, "active", "正在下载数据库…");
      ui.setProgress(0, cloudMeta.dbBytes || 0, 0, "正在下载数据库");

      return self._withRetry(function () {
        return freshDownload(enc + ".db.colpkg", true, 45000,
          function (loaded, total, speedBps) {
            var eff = total || cloudMeta.dbBytes || 0;
            ui.setProgress(loaded, eff, speedBps, "正在下载数据库");
          });
      }, 2).then(function (dl) {
        if (!dl.ok) throw new Error("下载数据库失败 (" + dl.status + ")");
        if (!self._isValidZipBytes(dl.bytes)) throw new Error("云端数据库包已损坏，已取消恢复");
        if (cloudMeta.dbBytes && dl.bytes.byteLength !== Number(cloudMeta.dbBytes)) {
          throw new Error("云端数据库大小与清单不一致（可能上传未完成），已取消恢复");
        }
        dbBytes = dl.bytes;
        ui.setStep(0, "done", self._formatBytes(dbBytes.byteLength));
        activeStep = 1;
        ui.setStep(1, "active", "正在比对媒体差异…");
        return Promise.all([
          self._fetchCloudMediaManifest(u.name),
          self._buildLocalMediaManifest()
        ]);
      }).then(function (pair) {
        cloudManifest = pair[0];
        var localManifest = pair[1];
        if (!cloudManifest.exists && Number(cloudMeta.mediaCount) > 0) {
          throw new Error("云端媒体清单缺失但存档显示有媒体，已取消恢复以防媒体丢失");
        }
        var cloudFiles = cloudManifest.exists ? (cloudManifest.files || {}) : null;
        if (cloudFiles) {
          var manifestCount = Object.keys(cloudFiles).length;
          if (Number(cloudMeta.mediaCount) > 0 && manifestCount !== Number(cloudMeta.mediaCount)) {
            throw new Error("云端媒体清单与存档清单不一致（可能上传未完成），已取消恢复");
          }
          Object.keys(cloudFiles).forEach(function (fname) {
            if (!self._isSafeMediaName(fname)) {
              throw new Error("云端媒体清单含非法文件名，已取消恢复：" + fname);
            }
            var ci = cloudFiles[fname] || {};
            if (ci.pack && !/^p-[a-z0-9-]+\.kmp$/i.test(ci.pack)) {
              throw new Error("云端媒体清单含非法分包名，已取消恢复");
            }
          });
        }
        var toDownload = [];
        if (cloudFiles) {
          Object.keys(cloudFiles).forEach(function (fname) {
            var cInfo = cloudFiles[fname];
            var lInfo = localManifest.files[fname];
            if (lInfo && lInfo.hash === cInfo.hash) {
              skippedCount++;
              return;
            }
            toDownload.push({ name: fname, hash: cInfo.hash, size: cInfo.size || 0, pack: cInfo.pack || null });
          });
        }
        var dlBytesTotal = toDownload.reduce(function (s, x) { return s + x.size; }, 0);
        ui.setStep(1, "done", "需下载 " + toDownload.length + " 个（" + self._formatBytes(dlBytesTotal) + "），跳过已有 " + skippedCount + " 个");

        activeStep = 2;
        if (!toDownload.length) {
          ui.setStep(2, "done", "本地媒体已齐全，无需下载");
          return cloudFiles;
        }
        var doneBytes = 0;
        var doneCount = 0;
        var activeMap = {};
        var startTs = Date.now();
        function renderDl() {
          var elapsed = Math.max(0.05, (Date.now() - startTs) / 1000);
          ui.setProgress(doneBytes, dlBytesTotal, doneBytes / elapsed, "下载媒体 " + doneCount + "/" + toDownload.length);
          ui.setStep(2, "active", doneCount + " / " + toDownload.length + " 个 · " + self._formatBytes(doneBytes) + " / " + self._formatBytes(dlBytesTotal));
          ui.setActiveFiles(Object.keys(activeMap).map(function (k) { return activeMap[k]; }));
        }

        // Group packed items by packName; keep legacy (unpacked) items for per-file fallback
        var packGroups = {};
        var looseItems = [];
        toDownload.forEach(function (it) {
          if (it.pack) {
            if (!packGroups[it.pack]) packGroups[it.pack] = [];
            packGroups[it.pack].push(it);
          } else {
            looseItems.push(it);
          }
        });
        var packNames = Object.keys(packGroups);

        renderDl();
        return self._runConcurrentPool(packNames, 3, function (packName) {
          var items = packGroups[packName];
          activeMap[packName] = { name: "媒体分包 (" + items.length + " 文件)", info: "下载中…" };
          renderDl();
          return self._withRetry(function () {
            return freshDownload(enc + "/packs/" + encodeURIComponent(packName), false, 45000, null);
          }, 2, function (attempt) {
            activeMap[packName] = { name: "媒体分包 (" + items.length + " 文件)", info: "重试 #" + attempt };
            renderDl();
          }).then(function (res) {
            if (!res.ok) {
              throw new Error(res.notFound
                ? "云端媒体分包缺失：" + packName + "（可能上次上传中断），已取消恢复且本地未改动；请在有完整牌库的设备重新上传后再恢复，或点重试"
                : "下载媒体分包 " + packName + " 失败 (" + res.status + ")，可点重试");
            }
            var map = self._decodeMediaPack(res.bytes);
            for (var i = 0; i < items.length; i++) {
              var it = items[i];
              var fileBytes = map.get(it.hash);
              if (fileBytes && it.size && fileBytes.byteLength !== it.size) {
                throw new Error("媒体文件大小校验失败：" + it.name + "，已取消恢复");
              }
              if (fileBytes) {
                downloadedFiles[it.name] = fileBytes;
                doneBytes += fileBytes.byteLength;
                doneCount++;
              } else {
                // Fallback if a specific hash wasn't found inside the pack
                looseItems.push(it);
              }
            }
            delete activeMap[packName];
            renderDl();
          });
        }).then(function () {
          if (!looseItems.length) return;
          return self._runConcurrentPool(looseItems, 3, function (item) {
            activeMap[item.name] = { name: item.name, info: "下载中…" };
            renderDl();
            return self._withRetry(function () {
              return freshDownload(enc + "/media/" + encodeURIComponent(item.hash), false, 45000, null);
            }, 2, function (attempt) {
              activeMap[item.name] = { name: item.name, info: "重试 #" + attempt };
              renderDl();
            }).then(function (res) {
              if (!res.ok) {
                throw new Error(res.notFound
                  ? "云端媒体缺失：" + item.name + "（可能上次上传中断），已取消恢复且本地未改动；请在有完整牌库的设备重新上传后再恢复，或点重试"
                  : "下载媒体 " + item.name + " 失败 (" + res.status + ")，可点重试");
              }
              if (item.size && res.bytes.byteLength !== item.size) {
                throw new Error("媒体文件大小校验失败：" + item.name + "，已取消恢复");
              }
              downloadedFiles[item.name] = res.bytes;
              delete activeMap[item.name];
              doneBytes += res.bytes.byteLength;
              doneCount++;
              renderDl();
            });
          });
        }).then(function () {
          ui.setActiveFiles([]);
          ui.setStep(2, "done", "新增/更新 " + doneCount + " 个");
          return cloudFiles;
        });
      }).then(function (cloudFiles) {
        return self._fetchCloudMeta(u.name).then(function (res) {
          var nowMeta = res.exists ? res.meta : null;
          if (!nowMeta || Number(nowMeta.updatedAt) !== Number(cloudMeta.updatedAt) ||
              nowMeta.deviceId !== cloudMeta.deviceId) {
            throw new Error("恢复期间云端已被其他设备更新，已取消恢复，请重新同步");
          }
          return cloudFiles;
        });
      }).then(function (cloudFiles) {
        activeStep = 3;
        ui.setStep(3, "active", "正在合并本地牌库…");
        ui.setProgress(0, 0, 0, "正在应用更新…");
        return self._restoreIncrementalBytes(dbBytes, downloadedFiles, cloudFiles, {
          accountName: u.name,
          cloudMeta: cloudMeta
        });
      }).then(function (stats) {
        ui.setStep(3, "done", stats.cardCount + " 张卡 · 媒体 " + stats.mediaCount + " 个");
        ui.finish(true, "增量恢复完成（" + stats.cardCount + " 张卡，媒体 " + stats.mediaCount + " 个，跳过已有 " + skippedCount + " 个）");
        return stats;
      }).catch(function (err) {
        if (self._syncCancelRequested || (err && err._kaCancelled)) {
          ui.setStep(activeStep, "error", "已由用户取消");
          ui.finish(false, "已取消恢复，本地数据未改动。可随时重新从云端恢复。");
          return;
        }
        var msg = err && err.message ? err.message : "网络错误";
        ui.setStep(activeStep, "error", msg);
        ui.finish(false, "恢复失败：" + msg);
      }).finally(function () {
        self._syncBusy = false;
        self._syncCancelRequested = false;
      });
    }

    // Legacy v3 full .colpkg restore fallback
    ui.setStep(0, "active", "正在连接云端…");
    ui.setProgress(0, cloudMeta && cloudMeta.colpkgBytes ? cloudMeta.colpkgBytes : 0, 0, "正在下载 .colpkg");

    return freshDownload(enc + ".colpkg", true, 45000,
      function (loaded, total, speedBps) {
        var effTotal = total || (cloudMeta && cloudMeta.colpkgBytes) || 0;
        ui.setProgress(loaded, effTotal, speedBps, "正在下载 .colpkg");
        var detail = self._formatBytes(loaded);
        if (effTotal > 0) detail += " / " + self._formatBytes(effTotal);
        if (speedBps > 0) detail += " · " + self._formatSpeed(speedBps);
        ui.setStep(0, "active", detail);
      }
    ).then(function (dl) {
      if (!dl.ok && dl.notFound) {
        ui.finish(true, "未找到新版 .colpkg，正在切换旧版 .json 兼容导入…");
        ui.close();
        return self._doDownloadLegacyJson(u);
      }
      if (!dl.ok) throw new Error("下载 .colpkg 失败 (" + dl.status + ")");
      var bytes = dl.bytes;
      ui.setStep(0, "done", self._formatBytes(bytes.byteLength));
      activeStep = 1;
      ui.setStep(1, "active", "正在校验文件头…");
      ui.setProgress(0, 0, 0, "正在校验压缩包…");
      if (!self._isValidZipBytes(bytes)) {
        throw new Error("云端文件不是有效的 .colpkg 压缩包，已取消覆盖本地数据");
      }
      ui.setStep(1, "done", "校验通过");
      activeStep = 2;
      ui.setStep(2, "active", "正在导入牌库与媒体…");
      ui.setProgress(0, 0, 0, "正在写入本地牌库…");
      return self._restoreColpkgBytes(bytes, {
        accountName: u.name,
        cloudMeta: cloudMeta || { updatedAt: Date.now() }
      }).then(function (stats) {
        ui.setStep(2, "done", stats.cardCount + " 张卡 · 媒体 " + stats.mediaCount + " 个");
        activeStep = 3;
        ui.setStep(3, "done", "已刷新界面");
        ui.finish(true, "已从云端完整恢复（" + stats.cardCount + " 张卡，媒体 " + stats.mediaCount + " 个）");
        return stats;
      });
    }).catch(function (err) {
      if (self._syncCancelRequested || (err && err._kaCancelled)) {
        ui.setStep(activeStep, "error", "已由用户取消");
        ui.finish(false, "已取消恢复，本地数据未改动。可随时重新从云端恢复。");
        return;
      }
      var msg = err && err.message ? err.message : "网络错误";
      ui.setStep(activeStep, "error", msg);
      ui.finish(false, "恢复失败：" + msg);
    }).finally(function () {
      self._syncBusy = false;
      self._syncCancelRequested = false;
    });
  };

  KotiyaAnkiApp.prototype.syncCloudDown = function (opts) {
    if (this._tabReadOnly) { this.toast("本页只读，请在原标签页同步或点顶部横幅接管", 3500); return Promise.resolve(); }
    var self = this;
    if (!this._acquireOp("sync")) { this.toast("正在同步/导入中，请稍候…"); return Promise.resolve(); }
    return this._resolveSyncSpace().then(function () { return self._syncCloudDownNow(opts); })
      .catch(function (err) { self.toast(err.message, 5000); })
      .then(function () { self._releaseOp("sync"); });
  };

  KotiyaAnkiApp.prototype._syncCloudDownNow = function (opts) {
    var self = this;
    opts = opts || {};
    var u = this._getSyncAccount();
    if (!u) { this.toast("请先在主站登录账号再恢复"); return Promise.resolve(); }
    if (this._syncBusy) { this.toast("正在同步中，请稍候…"); return Promise.resolve(); }

    var localStats = this._collectLocalSyncStats();
    var baseline = this._getSyncBaseline(u.name);

    this.toast("正在检查云端备份…", 2000);
    return this._fetchCloudMeta(u.name).then(function (metaRes) {
      if (metaRes.exists && metaRes.meta) {
        if (opts.skipConfirm) return self._doDownloadColpkg(u, metaRes.meta);
        self._openModal("⬇ 确认从云端恢复完整牌库", function (body, close) {
          var warn = document.createElement("div");
          warn.className = "ka-sync-warn";
          var dlReasons = self._detectDownloadConflicts(localStats, metaRes.meta, baseline);
          warn.innerHTML = '<b>注意：全量恢复会完全替换当前本地牌库和媒体文件。</b>如本地有尚未上传的复习进度，建议先点下方按钮导出一份本地 <code>.colpkg</code> 备份。' +
            (dlReasons.length ? "<ul>" + dlReasons.map(function (r) { return "<li>" + escHtml(r) + "</li>"; }).join("") + "</ul>" : "");
          body.appendChild(warn);

          body.appendChild(self._renderSyncCompareGrid(localStats, baseline, metaRes.meta));

          var row = document.createElement("div");
          row.className = "ka-row";
          row.style.marginTop = "4px";
          row.innerHTML =
            '<button class="ka-btn primary" id="kaPullConfirmBtn">确认恢复（替换本地）</button>' +
            '<button class="ka-btn" id="kaPullBackupBtn">💾 先下载本地 .colpkg 备份</button>' +
            '<button class="ka-btn" id="kaPullCancelBtn">取消</button>';
          row.querySelector("#kaPullConfirmBtn").onclick = function () {
            close();
            self._doDownloadColpkg(u, metaRes.meta);
          };
          row.querySelector("#kaPullBackupBtn").onclick = function () {
            self.exportColpkg();
          };
          row.querySelector("#kaPullCancelBtn").onclick = close;
          body.appendChild(row);
        });
        return;
      }

      return self._probeCloudColpkg(u.name).then(function (pkg) {
        if (pkg.exists) {
          if (opts.skipConfirm) return self._doDownloadColpkg(u, null);
          self._openModal("⬇ 确认从云端恢复完整牌库", function (body, close) {
            var warn = document.createElement("div");
            warn.className = "ka-sync-warn";
            warn.innerHTML = '<b>云端发现 .colpkg 完整存档（' + escHtml(self._formatBytes(pkg.size)) + '），全量恢复会完全替换当前本地牌库和媒体文件。</b>';
            body.appendChild(warn);
            body.appendChild(self._renderSyncCompareGrid(localStats, baseline, null, "云端存在 .colpkg 存档（体积 " + self._formatBytes(pkg.size) + "），暂无清单信息。"));
            var row = document.createElement("div");
            row.className = "ka-row";
            row.innerHTML =
              '<button class="ka-btn primary" id="kaPullConfirmBtn">确认恢复（替换本地）</button>' +
              '<button class="ka-btn" id="kaPullBackupBtn">💾 先下载本地 .colpkg 备份</button>' +
              '<button class="ka-btn" id="kaPullCancelBtn">取消</button>';
            row.querySelector("#kaPullConfirmBtn").onclick = function () { close(); self._doDownloadColpkg(u, null); };
            row.querySelector("#kaPullBackupBtn").onclick = function () { self.exportColpkg(); };
            row.querySelector("#kaPullCancelBtn").onclick = close;
            body.appendChild(row);
          });
          return;
        }

        return self._fetchLegacyJson(u.name).then(function (leg) {
          if (!leg.exists) {
            self.toast("云端暂无备份");
            return;
          }
          if (opts.skipConfirm) return self._doDownloadLegacyJson(u, leg.cards);
          self._openModal("⬇ 发现旧版云端备份 (.json)", function (body, close) {
            var warn = document.createElement("div");
            warn.className = "ka-sync-warn";
            warn.innerHTML = '云端尚未上传新版 <code>.colpkg</code> 完整包，但找到旧版 <code>.json</code> 备份（共 <b>' + leg.cards.length + '</b> 张卡，不含音频/图片）。确认后将自动兼容导入到当前牌库。';
            body.appendChild(warn);
            var row = document.createElement("div");
            row.className = "ka-row";
            row.innerHTML =
              '<button class="ka-btn primary" id="kaLegPullBtn">确认导入旧版备份</button>' +
              '<button class="ka-btn" id="kaLegCancelBtn">取消</button>';
            row.querySelector("#kaLegPullBtn").onclick = function () {
              close();
              self._doDownloadLegacyJson(u, leg.cards);
            };
            row.querySelector("#kaLegCancelBtn").onclick = close;
            body.appendChild(row);
          });
        });
      });
    }).catch(function (err) {
      self.toast("检查云端备份失败：" + (err && err.message ? err.message : "网络错误"));
    });
  };

  // ---------- Modals ----------
  KotiyaAnkiApp.prototype._openModal = function (title, buildFn) {
    var host = document.getElementById("kotiyaAnkiQtModals");
    if (!host) {
      host = document.createElement("div");
      host.id = "kotiyaAnkiQtModals";
      document.body.appendChild(host);
    }
    var back = document.createElement("div");
    back.className = "ka-modal-backdrop";
    var card = document.createElement("div");
    card.className = "ka-modal-card";
    var head = document.createElement("div");
    head.className = "ka-modal-head";
    head.innerHTML = "<strong></strong>";
    head.firstChild.textContent = title;
    var x = document.createElement("button");
    x.className = "ka-icon-btn";
    x.textContent = "✕";
    var closed = false;
    function isTopModal() {
      var all = document.querySelectorAll(".ka-modal-backdrop");
      return all.length && all[all.length - 1] === back;
    }
    function onKeyDown(e) {
      if (e.key === "Escape" && !closed && isTopModal()) {
        e.stopPropagation();
        e.stopImmediatePropagation();
        close();
      }
    }
    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKeyDown, true);
      back.remove();
      if (!document.querySelector(".ka-modal-backdrop")) {
        document.body.style.overflow = "";
      }
    }
    x.onclick = close;
    head.appendChild(x);
    var body = document.createElement("div");
    body.className = "ka-modal-body";
    card.appendChild(head);
    card.appendChild(body);
    var downOnBack = false;
    back.addEventListener("pointerdown", function (e) { downOnBack = e.target === back; });
    back.onclick = function (e) { if (e.target === back && downOnBack) close(); downOnBack = false; };
    back.appendChild(card);
    host.appendChild(back);
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown, true);
    try {
      buildFn(body, close, card);
    } catch (err) {
      body.innerHTML = "";
      var errBox = document.createElement("div");
      errBox.className = "ka-sync-warn";
      errBox.textContent = "弹窗内容加载失败：" + (err && err.message ? err.message : String(err));
      var okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "ka-btn primary";
      okBtn.textContent = "关闭";
      okBtn.onclick = close;
      body.appendChild(errBox);
      body.appendChild(okBtn);
      console.error("[kotiya-anki] modal build failed:", err);
    }
  };

  KotiyaAnkiApp.prototype._openToolsMenuModal = function () {
    var self = this;
    this._openModal("插件工具菜单", function (body, close) {
      self.toolsMenuActions.forEach(function (act) {
        var b = document.createElement("button");
        b.className = "ka-btn";
        b.textContent = "[" + act.menu + "] " + act.text;
        b.onclick = function () {
          close();
          self.pyHost.triggerMenuAction(act.id);
        };
        body.appendChild(b);
      });
    });
  };

  KotiyaAnkiApp.prototype._openCustomStudyModal = function (deckId, deckName) {
    var self = this;
    this._openModal("自定义学习 · " + deckName, function (body, close) {
      [
        ["增加今日新卡上限 (+10)", { deckId: deckId, newLimitDelta: 10 }],
        ["增加今日复习上限 (+50)", { deckId: deckId, reviewLimitDelta: 50 }],
        ["复习最近 3 天忘记的卡片", { deckId: deckId, forgotDays: 3 }],
        ["提前复习未来 3 天的卡片", { deckId: deckId, reviewAheadDays: 3 }],
        ["预览最近 3 天的新卡片", { deckId: deckId, previewDays: 3 }]
      ].forEach(function (item) {
        var b = document.createElement("button");
        b.className = "ka-btn";
        b.textContent = item[0];
        b.onclick = function () {
          try {
            self.backend.call("custom_study", item[1]);
          } catch (e) {
            self.toast("自定义学习失败：" + (e && e.message ? e.message : e), 5000);
            return;
          }
          close();
          self.currentDeckId = deckId;
          self.currentDeckName = deckName;
          self.tab = "study";
          self.loadQueue();
          self.render();
        };
        body.appendChild(b);
      });
    });
  };

  KotiyaAnkiApp.prototype._openFilteredDeckModal = function () {
    var self = this;
    this._openModal("新建筛选牌组 (Filtered Deck)", function (body, close) {
      body.innerHTML =
        '<label class="ka-field-label">牌组名称<input class="ka-input" id="kaFdName" value="自定义筛选"></label>' +
        '<label class="ka-field-label">搜索条件<input class="ka-input" id="kaFdSearch" value="is:due"></label>' +
        '<label class="ka-field-label">最大卡片数<input class="ka-input" type="number" id="kaFdLimit" value="50"></label>' +
        '<label class="ka-qt-check"><input type="checkbox" id="kaFdResched" checked> 根据回答重设排期</label>' +
        '<button class="ka-btn primary" id="kaFdCreate">创建并学习</button>';
      body.querySelector("#kaFdCreate").onclick = function () {
        var res = self.backend.call("add_or_update_filtered_deck", {
          id: 0,
          name: body.querySelector("#kaFdName").value.trim() || "自定义筛选",
          config: {
            searchTerms: [{ search: body.querySelector("#kaFdSearch").value, limit: Number(body.querySelector("#kaFdLimit").value) || 50, order: 0 }],
            reschedule: body.querySelector("#kaFdResched").checked,
            delays: []
          },
          allowEmpty: true
        });
        close();
        self.selectDeckAndStudy(res.id, body.querySelector("#kaFdName").value);
      };
    });
  };

  KotiyaAnkiApp.prototype.openEditNoteModal = function (noteId) {
    if (!this._guardEdit()) return;
    var self = this;
    var note = this.backend.call("get_note", { nid: noteId });
    var nt = this.backend.call("get_notetype", { ntid: note.notetypeId });
    this._openModal("编辑笔记 #" + noteId, function (body, close) {
      var inputs = [];
      (nt.fields || []).forEach(function (fd, idx) {
        var lbl = document.createElement("label");
        lbl.className = "ka-field-label";
        lbl.textContent = fd.name;
        var ta = document.createElement("textarea");
        ta.className = "ka-input";
        ta.rows = 3;
        ta.value = note.fields[idx] || "";
        inputs.push(ta);
        lbl.appendChild(ta);
        body.appendChild(lbl);
      });
      var tagInp = document.createElement("input");
      tagInp.className = "ka-input";
      tagInp.value = (note.tags || []).join(" ");
      body.appendChild(tagInp);

      var saveBtn = document.createElement("button");
      saveBtn.className = "ka-btn primary";
      saveBtn.textContent = "保存修改";
      saveBtn.onclick = function () {
        note.fields = inputs.map(function (el) { return el.value; });
        note.tags = tagInp.value.split(/\s+/).filter(Boolean);
        self.backend.call("update_notes", { notes: [note], skipUndoEntry: false });
        self.toast("笔记已更新");
        close();
        self.render();
      };
      body.appendChild(saveBtn);
    });
  };

  KotiyaAnkiApp.prototype.openCardInfoModal = function (cardId) {
    var st = this.backend.call("card_stats", { cid: cardId });
    this._openModal("卡片统计信息 #" + cardId, function (body) {
      var pre = document.createElement("div");
      pre.style.cssText = "font-size:13px;line-height:1.7;white-space:pre-wrap";
      pre.textContent =
        "牌组：" + (st.deck || "-") + " · 卡型：" + (st.notetype || "-") + "\n" +
        "复习次数：" + (st.reviews || 0) + " · 遗忘：" + (st.lapses || 0) + "\n" +
        "当前间隔：" + (st.interval || 0) + " 天\n" +
        "FSRS 稳定性：" + (st.memoryState ? Number(st.memoryState.stability).toFixed(2) : "-") + " 天\n" +
        "FSRS 难度：" + (st.memoryState ? Number(st.memoryState.difficulty).toFixed(2) : "-");
      body.appendChild(pre);
    });
  };

  KotiyaAnkiApp.prototype._openFindReplaceModal = function () {
    var self = this;
    this._openModal("批量查找与替换", function (body, close) {
      body.innerHTML =
        '<label class="ka-field-label">查找内容<input class="ka-input" id="kaFrFind"></label>' +
        '<label class="ka-field-label">替换为<input class="ka-input" id="kaFrRep"></label>' +
        '<label class="ka-qt-check"><input type="checkbox" id="kaFrRegex"> 使用正则表达式</label>' +
        '<button class="ka-btn primary" id="kaFrGo">执行替换</button>';
      body.querySelector("#kaFrGo").onclick = function () {
        var nids = [];
        Array.from(self.browserSelected).forEach(function (cid) {
          var c = self.backend.call("get_card", { cid: cid });
          if (nids.indexOf(c.noteId) < 0) nids.push(c.noteId);
        });
        var res = self.backend.call("find_and_replace", {
          nids: nids,
          search: body.querySelector("#kaFrFind").value,
          replacement: body.querySelector("#kaFrRep").value,
          regex: body.querySelector("#kaFrRegex").checked,
          matchCase: false,
          fieldName: ""
        });
        self.toast("替换了 " + (res.count || 0) + " 条笔记");
        close();
        self.runSearch();
        self.render();
      };
    });
  };

  KotiyaAnkiApp.prototype._openNotetypesModal = function () {
    var self = this;
    var nts = this.backend.call("get_notetype_names");
    this._openModal("笔记类型与卡片模板编辑器", function (body) {
      var sel = document.createElement("select");
      sel.className = "ka-input";
      nts.forEach(function (n) {
        var o = document.createElement("option");
        o.value = String(n.id);
        o.textContent = n.name;
        sel.appendChild(o);
      });
      body.appendChild(sel);
      var box = document.createElement("div");
      body.appendChild(box);

      function loadNt(id) {
        var nt = self.backend.call("get_notetype", { ntid: Number(id) });
        var tpl = (nt.templates || [])[0];
        if (!tpl) return;
        box.innerHTML =
          '<label class="ka-field-label" style="margin-top:8px">正面模板 (Front)<textarea class="ka-input" rows="4" id="kaTplQ"></textarea></label>' +
          '<label class="ka-field-label">背面模板 (Back)<textarea class="ka-input" rows="4" id="kaTplA"></textarea></label>' +
          '<label class="ka-field-label">样式 (CSS)<textarea class="ka-input" rows="4" id="kaTplCss"></textarea></label>' +
          '<button class="ka-btn primary" id="kaTplSave">保存模板</button>';
        box.querySelector("#kaTplQ").value = tpl.config.qFormat || "";
        box.querySelector("#kaTplA").value = tpl.config.aFormat || "";
        box.querySelector("#kaTplCss").value = nt.config.css || "";
        box.querySelector("#kaTplSave").onclick = function () {
          tpl.config.qFormat = box.querySelector("#kaTplQ").value;
          tpl.config.aFormat = box.querySelector("#kaTplA").value;
          nt.config.css = box.querySelector("#kaTplCss").value;
          self.backend.call("update_notetype", nt);
          self.toast("模板已保存");
        };
      }
      sel.onchange = function () { loadNt(sel.value); };
      if (nts.length) loadNt(nts[0].id);
    });
  };

  KotiyaAnkiApp.prototype._openFsrsHelpModal = function () {
    this._openModal("FSRS 功能说明", function (body, close) {
      var box = document.createElement("div");
      box.style.cssText = "font-size:13px;line-height:1.65;display:grid;gap:8px";
      box.innerHTML =
        '<div><b>1. FSRS 总开关：</b>基于记忆稳定性与难度的现代间隔重复调度算法，整体比传统 SM-2 更省复习次数。</div>' +
        '<div><b>2. 期望的记忆保留率（预设配置 / 当前牌组）：</b>设定到期复习时希望记住的概率（推荐 85%–95%）。可在「当前牌组」为单个牌组覆盖专属保留率，留空或点 ↺ 恢复跟随预设。</div>' +
        '<div><b>3. 帮我决定（实验性）：</b>根据你的牌库规模、学习天数、每日上限与耗时成本，用官方引擎模拟计算出在投入产出比下最合适的保留率。</div>' +
        '<div><b>4. FSRS 参数与评估：</b>留空即使用官方内置 FSRS-6 默认参数；当积累足够复习历史后，可用「优化当前预设 / 优化所有预设」为你个性化拟合 21 个参数，并可用「评估参数」查看 Log Loss 与 RMSE。</div>' +
        '<div><b>5. 更改时将卡片重新排程：</b>开启后在保存选项时会按新参数立即重算现有卡片的下次到期时间（通常不建议频繁开启）。</div>' +
        '<div><b>6. 优化时检查健康状况（较慢）：</b>优化前检查复习历史是否存在异常，避免过拟合。</div>' +
        '<div><b>7. FSRS 模拟器（实验性）：</b>在真实改变计划前，模拟未来每天的新卡/复习量、预计用时、记住量以及不同保留率下的复习负担曲线。</div>';
      body.appendChild(box);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ka-btn primary";
      btn.textContent = "知道了";
      btn.onclick = close;
      body.appendChild(btn);
    });
  };

  KotiyaAnkiApp.prototype._openOptimalRetentionModal = function (ctx, onApply) {
    var self = this;
    this._openModal("帮我决定期望记忆保留率（实验性）", function (body, close) {
      var actualCards = 0;
      try {
        var cids = self.backend.call("search_cards", { search: ctx.search || "", order: { none: {} } }) || [];
        actualCards = cids.length;
      } catch (_) {}
      var optInfo = {};
      try {
        optInfo = self.backend.call("get_optimal_retention_parameters", { search: ctx.search || "" }) || {};
      } catch (_) {}

      var defDeckSize = actualCards > 0 ? 0 : 300;
      var defSpan = optInfo.learnSpan || 365;

      body.innerHTML =
        '<div style="font-size:13px;color:var(--ka-muted);line-height:1.5">根据当前匹配卡片（<b>' + actualCards + '</b> 张）与每日上限，用官方 Rust FSRS 引擎计算推荐记忆保留率。「额外新增卡片数」指未来计划新添加的卡片（官方默认 0）。</div>' +
        '<div class="ka-grid-2">' +
          '<label class="ka-field-label">额外新增卡片数<input class="ka-input" type="number" min="0" id="kaOptSimDeckSize" value="' + defDeckSize + '"></label>' +
          '<label class="ka-field-label">模拟学习天数<input class="ka-input" type="number" min="30" id="kaOptSimDays" value="' + defSpan + '"></label>' +
          '<label class="ka-field-label">每日新卡上限<input class="ka-input" type="number" min="0" id="kaOptSimNew" value="' + ctx.newLimit + '"></label>' +
          '<label class="ka-field-label">每日复习上限<input class="ka-input" type="number" min="1" id="kaOptSimRev" value="' + ctx.reviewLimit + '"></label>' +
          '<label class="ka-field-label">最大间隔（天）<input class="ka-input" type="number" min="1" id="kaOptSimMaxIvl" value="' + ctx.maxInterval + '"></label>' +
        '</div>' +
        '<div class="ka-row">' +
          '<button type="button" class="ka-fsrs-btn" id="kaOptSimRunBtn">计算最佳保留率</button>' +
        '</div>' +
        '<div class="ka-fsrs-status" id="kaOptSimResult" style="display:none"></div>' +
        '<div class="ka-row" id="kaOptSimApplyRow" style="display:none">' +
          '<button type="button" class="ka-btn primary" id="kaOptSimApplyBtn">应用此保留率</button>' +
          '<button type="button" class="ka-btn" id="kaOptSimCloseBtn">关闭</button>' +
        '</div>';

      var runBtn = body.querySelector("#kaOptSimRunBtn");
      var resBox = body.querySelector("#kaOptSimResult");
      var applyRow = body.querySelector("#kaOptSimApplyRow");
      var computedVal = null;

      body.querySelector("#kaOptSimCloseBtn").onclick = close;
      body.querySelector("#kaOptSimApplyBtn").onclick = function () {
        if (computedVal != null && typeof onApply === "function") {
          onApply(computedVal);
          close();
        }
      };

      runBtn.onclick = function () {
        runBtn.disabled = true;
        runBtn.textContent = "正在模拟计算…";
        resBox.style.display = "none";
        applyRow.style.display = "none";
        setTimeout(function () {
          try {
            var rawDeckSize = Number(body.querySelector("#kaOptSimDeckSize").value);
            var extraDeckSize = isNaN(rawDeckSize) ? 0 : Math.max(0, Math.floor(rawDeckSize));
            var rawNewLim = Number(body.querySelector("#kaOptSimNew").value);
            var newLim = isNaN(rawNewLim) ? 12 : Math.max(0, Math.floor(rawNewLim));
            var req = {
              params: ctx.params || [],
              desiredRetention: ctx.desiredRetention || 0.9,
              deckSize: extraDeckSize,
              daysToSimulate: Math.max(30, Number(body.querySelector("#kaOptSimDays").value) || 365),
              newLimit: newLim,
              reviewLimit: Math.max(1, Number(body.querySelector("#kaOptSimRev").value) || 200),
              maxInterval: Math.max(1, Number(body.querySelector("#kaOptSimMaxIvl").value) || 90),
              search: ctx.search || "",
              newCardsIgnoreReviewLimit: ctx.newCardsIgnoreReviewLimit !== false,
              easyDaysPercentages: ctx.easyDaysPercentages || [1, 1, 1, 1, 1, 1, 1],
              reviewOrder: ctx.reviewOrder || 0,
              historicalRetention: ctx.historicalRetention || 0.9,
              learningStepCount: ctx.learningStepCount || 1,
              relearningStepCount: ctx.relearningStepCount || 1
            };
            var opt = Number(self.backend.call("compute_optimal_retention", req));
            if (isNaN(opt) || opt <= 0) throw new Error("未能计算出有效保留率");
            opt = Math.min(0.99, Math.max(0.70, opt));
            computedVal = Math.round(opt * 100) / 100;
            resBox.style.display = "block";
            resBox.className = "ka-fsrs-status";
            resBox.innerHTML = '推荐期望记忆保留率：<b>' + Math.round(computedVal * 100) + '%</b>（引擎原始值 ' + (opt * 100).toFixed(1) + '%）。<br>此值在记忆收益与每日复习耗时之间最均衡。';
            applyRow.style.display = "flex";
          } catch (err) {
            resBox.style.display = "block";
            resBox.className = "ka-fsrs-status warn";
            resBox.textContent = "计算失败：" + (err && err.message ? err.message : String(err));
          } finally {
            runBtn.disabled = false;
            runBtn.textContent = "计算最佳保留率";
          }
        }, 25);
      };
    });
  };

  KotiyaAnkiApp.prototype._buildSvgReviewChart = function (simRev) {
    var revs = simRev.dailyReviewCount || [];
    var news = simRev.dailyNewCount || [];
    var mems = simRev.accumulatedKnowledgeAcquisition || [];
    var n = revs.length;
    if (!n) return '<div style="padding:12px;color:var(--ka-muted)">暂无模拟数据</div>';

    var W = 680, H = 230, padL = 42, padR = 44, padT = 16, padB = 28;
    var pw = W - padL - padR, ph = H - padT - padB;
    var maxLoad = 10;
    var maxMem = 10;
    for (var i = 0; i < n; i++) {
      var tot = (revs[i] || 0) + (news[i] || 0);
      if (tot > maxLoad) maxLoad = tot;
      if ((mems[i] || 0) > maxMem) maxMem = mems[i];
    }
    maxLoad = Math.ceil(maxLoad * 1.15);
    maxMem = Math.ceil(maxMem * 1.1);

    // Sample buckets so chart stays crisp even for 365+ days
    var step = Math.max(1, Math.ceil(n / 90));
    var barsHtml = [];
    var memPts = [];
    var buckets = Math.ceil(n / step);
    var bw = Math.max(2, (pw / buckets) - 1.2);

    for (var b = 0; b < buckets; b++) {
      var sIdx = b * step;
      var eIdx = Math.min(n, sIdx + step);
      var cnt = eIdx - sIdx;
      var avgRev = 0, avgNew = 0, avgMem = 0;
      for (var j = sIdx; j < eIdx; j++) {
        avgRev += revs[j] || 0;
        avgNew += news[j] || 0;
        avgMem += mems[j] || 0;
      }
      avgRev /= cnt;
      avgNew /= cnt;
      avgMem /= cnt;

      var x = padL + (b / buckets) * pw;
      var hRev = (avgRev / maxLoad) * ph;
      var hNew = (avgNew / maxLoad) * ph;
      var yRev = padT + ph - hRev;
      var yNew = yRev - hNew;
      barsHtml.push('<rect x="' + x.toFixed(1) + '" y="' + yRev.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hRev.toFixed(1) + '" fill="var(--ka-rev)" opacity="0.82"/>');
      if (hNew > 0.4) {
        barsHtml.push('<rect x="' + x.toFixed(1) + '" y="' + yNew.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hNew.toFixed(1) + '" fill="var(--ka-new)" opacity="0.88"/>');
      }
      var mx = x + bw / 2;
      var my = padT + ph - (avgMem / maxMem) * ph;
      memPts.push(mx.toFixed(1) + "," + my.toFixed(1));
    }

    var gridHtml = [];
    for (var g = 0; g <= 4; g++) {
      var gy = padT + (ph * g) / 4;
      var valL = Math.round(maxLoad * (1 - g / 4));
      var valR = Math.round(maxMem * (1 - g / 4));
      gridHtml.push('<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--ka-divider)" stroke-width="1"/>');
      gridHtml.push('<text x="' + (padL - 6) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="var(--ka-muted)">' + valL + '</text>');
      gridHtml.push('<text x="' + (W - padR + 6) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="start" font-size="10" fill="var(--ka-hard)">' + valR + '</text>');
    }
    var xTicks = [0, 0.25, 0.5, 0.75, 1];
    xTicks.forEach(function (t) {
      var tx = padL + t * pw;
      var dayNum = Math.max(1, Math.round(t * n));
      gridHtml.push('<text x="' + tx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10" fill="var(--ka-muted)">第' + dayNum + '天</text>');
    });

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block">' +
      gridHtml.join("") +
      barsHtml.join("") +
      '<polyline fill="none" stroke="var(--ka-hard)" stroke-width="2.2" points="' + memPts.join(" ") + '"/>' +
      '</svg>' +
      '<div class="ka-sim-legend">' +
      '<span><i class="ka-sim-swatch" style="background:var(--ka-rev)"></i>每日复习（左轴）</span>' +
      '<span><i class="ka-sim-swatch" style="background:var(--ka-new)"></i>每日新卡（左轴）</span>' +
      '<span><i class="ka-sim-swatch" style="background:var(--ka-hard)"></i>累计记住量（右轴）</span>' +
      '</div>';
  };

  KotiyaAnkiApp.prototype._buildSvgWorkloadChart = function (rows, activePct) {
    if (!rows.length) return "";
    var W = 680, H = 200, padL = 46, padR = 46, padT = 16, padB = 28;
    var pw = W - padL - padR, ph = H - padT - padB;
    var maxMins = 1;
    var maxMem = 1;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dailyMins > maxMins) maxMins = rows[i].dailyMins;
      if (rows[i].memorized > maxMem) maxMem = rows[i].memorized;
    }
    maxMins = Math.max(5, Math.ceil(maxMins * 1.12));
    maxMem = Math.ceil(maxMem * 1.08);
    var minK = rows[0].pct, maxK = rows[rows.length - 1].pct, spanK = Math.max(1, maxK - minK);

    var costPts = [], memPts = [], markers = [];
    for (var j = 0; j < rows.length; j++) {
      var r = rows[j];
      var x = padL + ((r.pct - minK) / spanK) * pw;
      var yCost = padT + ph - (r.dailyMins / maxMins) * ph;
      var yMem = padT + ph - (r.memorized / maxMem) * ph;
      costPts.push(x.toFixed(1) + "," + yCost.toFixed(1));
      memPts.push(x.toFixed(1) + "," + yMem.toFixed(1));
      if (r.pct === activePct) {
        markers.push('<line x1="' + x.toFixed(1) + '" y1="' + padT + '" x2="' + x.toFixed(1) + '" y2="' + (padT + ph) + '" stroke="var(--ka-accent)" stroke-dasharray="4 3" stroke-width="1.5"/>');
        markers.push('<line x1="' + x.toFixed(1) + '" y1="' + (yCost - 6).toFixed(1) + '" x2="' + x.toFixed(1) + '" y2="' + (yCost + 6).toFixed(1) + '" stroke="var(--ka-again)" stroke-width="2.5"/>');
      }
    }

    var grid = [];
    for (var g = 0; g <= 4; g++) {
      var gy = padT + (ph * g) / 4;
      grid.push('<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--ka-divider)" stroke-width="1"/>');
      grid.push('<text x="' + (padL - 6) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="var(--ka-again)">' + Math.round(maxMins * (1 - g / 4)) + 'm</text>');
      grid.push('<text x="' + (W - padR + 6) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="start" font-size="10" fill="var(--ka-rev)">' + Math.round(maxMem * (1 - g / 4)) + '</text>');
    }
    [70, 75, 80, 85, 90, 95, 99].forEach(function (k) {
      if (k < minK || k > maxK) return;
      var kx = padL + ((k - minK) / spanK) * pw;
      grid.push('<text x="' + kx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10" fill="var(--ka-muted)">' + k + '%</text>');
    });

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block">' +
      grid.join("") +
      markers.join("") +
      '<polyline fill="none" stroke="var(--ka-again)" stroke-width="2.2" points="' + costPts.join(" ") + '"/>' +
      '<polyline fill="none" stroke="var(--ka-rev)" stroke-width="2.2" points="' + memPts.join(" ") + '"/>' +
      '</svg>' +
      '<div class="ka-sim-legend">' +
      '<span><i class="ka-sim-swatch" style="background:var(--ka-again)"></i>日均预计耗时（分钟，左轴）</span>' +
      '<span><i class="ka-sim-swatch" style="background:var(--ka-rev)"></i>期末记住量（右轴）</span>' +
      '<span><i class="ka-sim-swatch" style="background:var(--ka-accent)"></i>当前保留率 (' + activePct + '%)</span>' +
      '</div>';
  };

  KotiyaAnkiApp.prototype._openFsrsSimulatorModal = function (ctx, onSelectRetention) {
    var self = this;
    this._openModal("FSRS 模拟器（实验性）", function (body, close, card) {
      if (card) card.classList.add("ka-modal-wide");
      var actualCards = 0;
      try {
        actualCards = (self.backend.call("search_cards", { search: ctx.search || "", order: { none: {} } }) || []).length;
      } catch (_) {}
      var initDeckSize = actualCards > 0 ? 0 : 300;
      var initRetPct = Math.round((ctx.desiredRetention || 0.9) * 100);

      body.innerHTML =
        '<div class="ka-sim-tabs">' +
          '<button type="button" class="ka-fsrs-tab active" id="kaSimTabDaily">每日复习仿真</button>' +
          '<button type="button" class="ka-fsrs-tab" id="kaSimTabWork">保留率与负担曲线</button>' +
        '</div>' +
        '<div style="font-size:12px;color:var(--ka-muted);line-height:1.4">当前匹配现有卡片：<b>' + actualCards + '</b> 张（已自动计入仿真）；「额外新增卡片数」指未来计划新添加的卡片（官方默认 0）。</div>' +
        '<div class="ka-grid-2" style="gap:8px">' +
          '<label class="ka-field-label" style="margin:0">模拟天数<input class="ka-input" type="number" min="7" id="kaSimDays" value="365"></label>' +
          '<label class="ka-field-label" style="margin:0">额外新增卡片数<input class="ka-input" type="number" min="0" id="kaSimSize" value="' + initDeckSize + '"></label>' +
          '<label class="ka-field-label" style="margin:0">每日新卡上限<input class="ka-input" type="number" min="0" id="kaSimNew" value="' + ctx.newLimit + '"></label>' +
          '<label class="ka-field-label" style="margin:0">每日复习上限<input class="ka-input" type="number" min="1" id="kaSimRev" value="' + ctx.reviewLimit + '"></label>' +
          '<label class="ka-field-label" style="margin:0">期望保留率 (%)<input class="ka-input" type="number" min="70" max="99" id="kaSimRet" value="' + initRetPct + '"></label>' +
          '<label class="ka-field-label" style="margin:0">最大间隔（天）<input class="ka-input" type="number" min="1" id="kaSimMaxIvl" value="' + ctx.maxInterval + '"></label>' +
        '</div>' +
        '<div class="ka-row">' +
          '<button type="button" class="ka-fsrs-btn" id="kaSimRunBtn">▶ 运行模拟</button>' +
          '<button type="button" class="ka-btn sm" id="kaSimApplyBtn">将此保留率填入设置</button>' +
        '</div>' +
        '<div id="kaSimOutput"></div>';

      var activeView = "daily";
      var tabDaily = body.querySelector("#kaSimTabDaily");
      var tabWork = body.querySelector("#kaSimTabWork");
      var runBtn = body.querySelector("#kaSimRunBtn");
      var outEl = body.querySelector("#kaSimOutput");

      function readReq() {
        var ret = Math.min(0.99, Math.max(0.70, (Number(body.querySelector("#kaSimRet").value) || 90) / 100));
        var rawSize = Number(body.querySelector("#kaSimSize").value);
        var extraSize = isNaN(rawSize) ? 0 : Math.max(0, Math.floor(rawSize));
        var rawNew = Number(body.querySelector("#kaSimNew").value);
        var newLim = isNaN(rawNew) ? 0 : Math.max(0, Math.floor(rawNew));
        return {
          params: ctx.params || [],
          desiredRetention: ret,
          deckSize: extraSize,
          daysToSimulate: Math.min(1825, Math.max(7, Number(body.querySelector("#kaSimDays").value) || 365)),
          newLimit: newLim,
          reviewLimit: Math.max(1, Number(body.querySelector("#kaSimRev").value) || 200),
          maxInterval: Math.max(1, Number(body.querySelector("#kaSimMaxIvl").value) || 90),
          search: ctx.search || "",
          newCardsIgnoreReviewLimit: ctx.newCardsIgnoreReviewLimit !== false,
          easyDaysPercentages: ctx.easyDaysPercentages || [1, 1, 1, 1, 1, 1, 1],
          reviewOrder: ctx.reviewOrder || 0,
          historicalRetention: ctx.historicalRetention || 0.9,
          learningStepCount: ctx.learningStepCount || 1,
          relearningStepCount: ctx.relearningStepCount || 1
        };
      }

      function renderSim() {
        runBtn.disabled = true;
        runBtn.textContent = "模拟计算中…";
        outEl.innerHTML = '<div class="ka-fsrs-status">正在运行官方 Rust FSRS 模拟器…</div>';
        setTimeout(function () {
          try {
            var req = readReq();
            if (activeView === "daily") {
              var res = self.backend.call("simulate_fsrs_review", req);
              var revs = res.dailyReviewCount || [];
              var news = res.dailyNewCount || [];
              var times = res.dailyTimeCost || [];
              var mems = res.accumulatedKnowledgeAcquisition || [];
              var days = Math.max(1, revs.length);
              var sumCards = 0, peakCards = 0, sumSec = 0;
              for (var i = 0; i < revs.length; i++) {
                var tot = (revs[i] || 0) + (news[i] || 0);
                sumCards += tot;
                if (tot > peakCards) peakCards = tot;
                sumSec += times[i] || 0;
              }
              var avgCards = Math.round(sumCards / days);
              var avgMins = (sumSec / days / 60).toFixed(1);
              var endMem = mems.length ? Math.round(mems[mems.length - 1]) : 0;

              outEl.innerHTML =
                '<div class="ka-sim-kpis">' +
                  '<div class="ka-sim-kpi"><div class="ka-sim-kpi-label">日均刷卡量</div><div class="ka-sim-kpi-val">' + avgCards + ' 张</div></div>' +
                  '<div class="ka-sim-kpi"><div class="ka-sim-kpi-label">单日峰值</div><div class="ka-sim-kpi-val">' + peakCards + ' 张</div></div>' +
                  '<div class="ka-sim-kpi"><div class="ka-sim-kpi-label">日均预计耗时</div><div class="ka-sim-kpi-val">' + avgMins + ' 分钟</div></div>' +
                  '<div class="ka-sim-kpi"><div class="ka-sim-kpi-label">期末记住量</div><div class="ka-sim-kpi-val">' + endMem + ' 张</div></div>' +
                '</div>' +
                '<div class="ka-sim-chart-box" style="margin-top:10px">' + self._buildSvgReviewChart(res) + '</div>';
            } else {
              var wRes = self.backend.call("simulate_fsrs_workload", req);
              var costMap = {}, memMap = {}, revMap = {};
              (wRes.cost || []).forEach(function (e) { costMap[e.key] = e.value; });
              (wRes.memorized || []).forEach(function (e) { memMap[e.key] = e.value; });
              (wRes.reviewCount || []).forEach(function (e) { revMap[e.key] = e.value; });

              var keys = Object.keys(costMap).map(Number).sort(function (a, b) { return a - b; });
              var rows = keys.map(function (k) {
                return {
                  pct: k,
                  dailyMins: (costMap[k] || 0) / req.daysToSimulate / 60,
                  dailyRevs: (revMap[k] || 0) / req.daysToSimulate,
                  memorized: memMap[k] || 0
                };
              });
              var activePct = Math.round(req.desiredRetention * 100);
              var sampleRows = rows.filter(function (r) {
                return r.pct === activePct || r.pct % 5 === 0 || r.pct === 88 || r.pct === 92 || r.pct === 93 || r.pct === 97;
              });
              var tableHtml = '<table class="ka-qt-table" style="margin-top:10px"><thead><tr><th>期望保留率</th><th>日均复习次数</th><th>日均预计分钟</th><th>期末记住量</th><th>操作</th></tr></thead><tbody>' +
                sampleRows.map(function (r) {
                  var isCur = r.pct === activePct;
                  return '<tr style="' + (isCur ? 'background:var(--ka-accent-soft);font-weight:700' : '') + '">' +
                    '<td>' + r.pct + '%' + (isCur ? '（当前）' : '') + '</td>' +
                    '<td>' + r.dailyRevs.toFixed(1) + '</td>' +
                    '<td>' + r.dailyMins.toFixed(1) + ' 分</td>' +
                    '<td>' + Math.round(r.memorized) + ' 张</td>' +
                    '<td><button type="button" class="ka-btn sm ka-pick-ret" data-pct="' + r.pct + '">选用</button></td></tr>';
                }).join("") +
                '</tbody></table>';

              outEl.innerHTML =
                '<div class="ka-sim-chart-box">' + self._buildSvgWorkloadChart(rows, activePct) + '</div>' +
                tableHtml;
              outEl.querySelectorAll(".ka-pick-ret").forEach(function (b) {
                b.onclick = function () {
                  var p = Number(b.getAttribute("data-pct"));
                  body.querySelector("#kaSimRet").value = String(p);
                  if (typeof onSelectRetention === "function") onSelectRetention(p / 100);
                  renderSim();
                };
              });
            }
          } catch (err) {
            outEl.innerHTML = '<div class="ka-fsrs-status warn">模拟失败：' + escHtml(err && err.message ? err.message : String(err)) + '</div>';
          } finally {
            runBtn.disabled = false;
            runBtn.textContent = "▶ 运行模拟";
          }
        }, 25);
      }

      tabDaily.onclick = function () {
        activeView = "daily";
        tabDaily.className = "ka-fsrs-tab active";
        tabWork.className = "ka-fsrs-tab";
        renderSim();
      };
      tabWork.onclick = function () {
        activeView = "workload";
        tabDaily.className = "ka-fsrs-tab";
        tabWork.className = "ka-fsrs-tab active";
        renderSim();
      };
      runBtn.onclick = renderSim;
      body.querySelector("#kaSimApplyBtn").onclick = function () {
        var r = Math.min(0.99, Math.max(0.70, (Number(body.querySelector("#kaSimRet").value) || 90) / 100));
        if (typeof onSelectRetention === "function") onSelectRetention(r);
        close();
      };

      renderSim();
    });
  };

  root.KotiyaAnkiApp = KotiyaAnkiApp;
})(typeof globalThis !== "undefined" ? globalThis : window);
