// Pyodide + real Anki pylib + aqt/PyQt6/PyQt5 + Add-on Auto-Converter Host
(function (root) {
  "use strict";

  var PYODIDE_CDN = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js";

  function PyodideAnkiHost(options) {
    this.backend = options.backend;
    this.vfs = options.vfs;
    this.baseUrl = options.baseUrl || "./";
    this.uiBridge = options.uiBridge || {};
    this.onMenusChanged = options.onMenusChanged || function () {};
    this.onToast = options.onToast || function (msg) { console.log("[Anki]", msg); };
    this.py = null;
    this._bootPromise = null;
    this._modalHost = null;
    this._activeModals = new Map();
  }

  PyodideAnkiHost.prototype._loadScript = function (src) {
    return new Promise(function (resolve, reject) {
      if (typeof root.loadPyodide === "function") return resolve();
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("无法加载 Pyodide 运行时: " + src)); };
      document.head.appendChild(s);
    });
  };

  PyodideAnkiHost.prototype._installGlobalBridges = function () {
    var self = this;

    root.__kotiyaAnkiWasmBridge = {
      buildhash: function () {
        return self.backend.buildhash();
      },
      isCollectionOpen: function () {
        return !!self.backend.collectionOpen;
      },
      openOrReuseBackend: function (_initBytes) {
        return self.backend.handle;
      },
      commandResult: function (_handle, service, method, inputProxy) {
        var inBytes = inputProxy && inputProxy.toJs ? inputProxy.toJs({ create_proxies: false }) : new Uint8Array(inputProxy || []);
        var buf = self.backend._put(inBytes instanceof Uint8Array ? inBytes : new Uint8Array(inBytes));
        var rc = self.backend.instance.exports.anki_command(self.backend.handle, service, method, buf.ptr, buf.len);
        self.backend._free(buf);
        return [rc, self.backend._result()];
      },
      dbCommandResult: function (_handle, inputProxy) {
        var inBytes = inputProxy && inputProxy.toJs ? inputProxy.toJs({ create_proxies: false }) : new Uint8Array(inputProxy || []);
        var buf = self.backend._put(inBytes instanceof Uint8Array ? inBytes : new Uint8Array(inBytes));
        var rc = self.backend.instance.exports.anki_db_command(self.backend.handle, buf.ptr, buf.len);
        self.backend._free(buf);
        return [rc, self.backend._result()];
      }
    };

    root.__kotiyaAnkiUiBridge = self.uiBridge;

    root.__kotiyaQtBridge = {
      toast: function (msg, ms) {
        self.onToast(msg, ms);
      },
      alert: function (title, text) {
        self._openTextModal(title || "Anki", text || "", "alert");
      },
      confirm: function (title, text) {
        return window.confirm((title ? title + "\n\n" : "") + text);
      },
      prompt: function (title, label, defVal) {
        return window.prompt((title ? title + "\n" : "") + (label || ""), defVal || "");
      },
      choose: function (title, label, itemsJson, current) {
        var items = [];
        try { items = JSON.parse(itemsJson || "[]"); } catch (_) {}
        var listText = items.map(function (it, i) { return (i + 1) + ". " + it; }).join("\n");
        var ans = window.prompt((title ? title + "\n" : "") + (label || "") + "\n\n" + listText + "\n\n输入序号或名称：", items[current || 0] || "");
        if (ans === null) return null;
        var idx = parseInt(ans, 10);
        if (!isNaN(idx) && idx >= 1 && idx <= items.length) return items[idx - 1];
        return ans;
      },
      notifyMenusChanged: function () {
        self.onMenusChanged();
      },
      showWidget: function (jsonStr) {
        try { self._renderQtModal(JSON.parse(jsonStr)); }
        catch (e) { console.error("Qt render error:", e); }
      },
      updateWidget: function (jsonStr) {
        try {
          var data = JSON.parse(jsonStr);
          if (self._activeModals.has(data.id)) self._renderQtModal(data);
        } catch (_) {}
      },
      closeWidget: function (id) {
        var el = self._activeModals.get(id);
        if (el && el.parentNode) el.parentNode.removeChild(el);
        self._activeModals.delete(id);
      },
      showPopupMenu: function (itemsJson) {
        try { self._renderPopupMenu(JSON.parse(itemsJson)); } catch (_) {}
      },
      registerShortcut: function () {}
    };
  };

  PyodideAnkiHost.prototype._ensureModalHost = function () {
    if (this._modalHost && document.body.contains(this._modalHost)) return this._modalHost;
    var el = document.createElement("div");
    el.id = "kotiyaAnkiQtModals";
    document.body.appendChild(el);
    this._modalHost = el;
    return el;
  };

  PyodideAnkiHost.prototype._dispatchQt = function (id, event, value) {
    if (!this.py) return;
    try {
      this.py.runPython(
        "import json as _j, aqt.qt as _qt; _qt._dispatch_widget_event(" +
        JSON.stringify(id) + ", " + JSON.stringify(event) + ", _j.loads(" + JSON.stringify(JSON.stringify(value === undefined ? null : value)) + "))"
      );
      this.backend.flush().catch(function () {});
    } catch (e) {
      this.onToast("插件事件错误: " + e.message, 4000);
    }
  };

  PyodideAnkiHost.prototype._buildQtNode = function (node) {
    var self = this;
    if (!node) return document.createTextNode("");
    var k = node.kind;
    if (k === "QVBoxLayout" || k === "QHBoxLayout" || k === "QGridLayout" || k === "QFormLayout") {
      var box = document.createElement("div");
      box.className = "ka-qt-layout " + (k === "QHBoxLayout" ? "ka-qt-row" : "ka-qt-col");
      (node.children || []).forEach(function (ch) { box.appendChild(self._buildQtNode(ch)); });
      return box;
    }
    if (k === "QLabel") {
      var lbl = document.createElement("div");
      lbl.className = "ka-qt-label";
      lbl.textContent = node.text || "";
      return lbl;
    }
    if (k === "QPushButton" || k === "QToolButton") {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ka-btn";
      btn.textContent = node.text || "按钮";
      btn.disabled = node.enabled === false;
      btn.onclick = function () { self._dispatchQt(node.id, "click", true); };
      return btn;
    }
    if (k === "QCheckBox" || k === "QRadioButton") {
      var wrap = document.createElement("label");
      wrap.className = "ka-qt-check";
      var inp = document.createElement("input");
      inp.type = k === "QRadioButton" ? "radio" : "checkbox";
      inp.checked = !!node.checked;
      inp.onchange = function () { self._dispatchQt(node.id, "click", inp.checked); };
      var span = document.createElement("span");
      span.textContent = node.text || "";
      wrap.appendChild(inp);
      wrap.appendChild(span);
      return wrap;
    }
    if (k === "QLineEdit") {
      var le = document.createElement("input");
      le.className = "ka-input";
      le.value = node.text || "";
      le.placeholder = node.placeholder || "";
      le.readOnly = !!node.readonly;
      le.oninput = function () { self._dispatchQt(node.id, "change", le.value); };
      return le;
    }
    if (k === "QTextEdit" || k === "QPlainTextEdit") {
      var te = document.createElement("textarea");
      te.className = "ka-input";
      te.rows = 5;
      te.value = node.text || "";
      te.placeholder = node.placeholder || "";
      te.readOnly = !!node.readonly;
      te.oninput = function () { self._dispatchQt(node.id, "change", te.value); };
      return te;
    }
    if (k === "QComboBox") {
      var sel = document.createElement("select");
      sel.className = "ka-input";
      (node.items || []).forEach(function (t, i) {
        var opt = document.createElement("option");
        opt.value = String(i);
        opt.textContent = t;
        if (i === node.index) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.onchange = function () { self._dispatchQt(node.id, "change", Number(sel.value)); };
      return sel;
    }
    if (k === "QSpinBox" || k === "QDoubleSpinBox" || k === "QSlider") {
      var num = document.createElement("input");
      num.className = "ka-input";
      num.type = k === "QSlider" ? "range" : "number";
      num.min = node.min !== undefined ? node.min : 0;
      num.max = node.max !== undefined ? node.max : 999999;
      num.step = node.step || 1;
      num.value = node.value !== undefined ? node.value : 0;
      num.oninput = function () { self._dispatchQt(node.id, "change", Number(num.value)); };
      return num;
    }
    if (k === "QProgressBar") {
      var prog = document.createElement("progress");
      prog.max = Math.max(1, (node.max || 100) - (node.min || 0));
      prog.value = Math.max(0, (node.value || 0) - (node.min || 0));
      prog.style.width = "100%";
      return prog;
    }
    if (k === "QListWidget") {
      var ul = document.createElement("div");
      ul.className = "ka-qt-list";
      (node.items || []).forEach(function (t, i) {
        var item = document.createElement("button");
        item.type = "button";
        item.className = "ka-qt-list-item" + (i === node.row ? " active" : "");
        item.textContent = t;
        item.onclick = function () { self._dispatchQt(node.id, "select", i); };
        ul.appendChild(item);
      });
      return ul;
    }
    if (k === "QTableWidget") {
      var tbl = document.createElement("table");
      tbl.className = "ka-qt-table";
      if (node.headers && node.headers.length) {
        var thead = document.createElement("thead");
        var tr = document.createElement("tr");
        node.headers.forEach(function (h) { var th = document.createElement("th"); th.textContent = h; tr.appendChild(th); });
        thead.appendChild(tr);
        tbl.appendChild(thead);
      }
      var tb = document.createElement("tbody");
      (node.rows || []).forEach(function (r) {
        var tr = document.createElement("tr");
        r.forEach(function (cell) { var td = document.createElement("td"); td.textContent = cell; tr.appendChild(td); });
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
      return tbl;
    }
    if (k === "QTabWidget") {
      var tw = document.createElement("div");
      tw.className = "ka-qt-tabs";
      var bar = document.createElement("div");
      bar.className = "ka-qt-row";
      var body = document.createElement("div");
      (node.tabs || []).forEach(function (t, idx) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "ka-btn" + (idx === node.index ? " primary" : "");
        b.textContent = t.label;
        b.onclick = function () {
          self._dispatchQt(node.id, "tab", idx);
          body.innerHTML = "";
          body.appendChild(self._buildQtNode(t.widget));
        };
        bar.appendChild(b);
        if (idx === (node.index || 0)) body.appendChild(self._buildQtNode(t.widget));
      });
      tw.appendChild(bar);
      tw.appendChild(body);
      return tw;
    }
    if (k === "QWebEngineView" || k === "AnkiWebView") {
      var iframe = document.createElement("iframe");
      iframe.className = "ka-qt-webview";
      iframe.sandbox = "allow-scripts allow-forms";
      iframe.srcdoc = node.html || "";
      return iframe;
    }
    var container = document.createElement("div");
    container.className = "ka-qt-box";
    if (node.title && k === "QGroupBox") {
      var h = document.createElement("div");
      h.className = "ka-qt-group-title";
      h.textContent = node.title;
      container.appendChild(h);
    }
    if (node.layout) container.appendChild(self._buildQtNode(node.layout));
    if (node.central) container.appendChild(self._buildQtNode(node.central));
    if (node.child) container.appendChild(self._buildQtNode(node.child));
    return container;
  };

  PyodideAnkiHost.prototype._renderQtModal = function (data) {
    var self = this;
    var host = this._ensureModalHost();
    var overlay = this._activeModals.get(data.id);
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.className = "ka-modal-backdrop";
      this._activeModals.set(data.id, overlay);
      host.appendChild(overlay);
    }
    overlay.innerHTML = "";
    var card = document.createElement("div");
    card.className = "ka-modal-card";
    var head = document.createElement("div");
    head.className = "ka-modal-head";
    var title = document.createElement("strong");
    title.textContent = data.title || "插件窗口";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ka-icon-btn";
    closeBtn.textContent = "✕";
    closeBtn.onclick = function () {
      self._dispatchQt(data.id, "close");
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      self._activeModals.delete(data.id);
    };
    head.appendChild(title);
    head.appendChild(closeBtn);
    var body = document.createElement("div");
    body.className = "ka-modal-body";
    body.appendChild(this._buildQtNode(data));
    card.appendChild(head);
    card.appendChild(body);
    overlay.appendChild(card);
  };

  PyodideAnkiHost.prototype._openTextModal = function (title, text) {
    var host = this._ensureModalHost();
    var overlay = document.createElement("div");
    overlay.className = "ka-modal-backdrop";
    var card = document.createElement("div");
    card.className = "ka-modal-card";
    var head = document.createElement("div");
    head.className = "ka-modal-head";
    head.innerHTML = "<strong></strong>";
    head.firstChild.textContent = title;
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ka-icon-btn";
    closeBtn.textContent = "✕";
    closeBtn.onclick = function () { overlay.remove(); };
    head.appendChild(closeBtn);
    var body = document.createElement("div");
    body.className = "ka-modal-body";
    var pre = document.createElement("div");
    pre.style.whiteSpace = "pre-wrap";
    pre.textContent = text;
    body.appendChild(pre);
    card.appendChild(head);
    card.appendChild(body);
    overlay.appendChild(card);
    host.appendChild(overlay);
  };

  PyodideAnkiHost.prototype._renderPopupMenu = function (items) {
    var self = this;
    var host = this._ensureModalHost();
    var overlay = document.createElement("div");
    overlay.className = "ka-modal-backdrop";
    var card = document.createElement("div");
    card.className = "ka-modal-card";
    card.innerHTML = '<div class="ka-modal-head"><strong>插件操作</strong></div>';
    var body = document.createElement("div");
    body.className = "ka-modal-body ka-qt-col";
    items.forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ka-btn";
      b.textContent = (it.checkable && it.checked ? "✓ " : "") + it.text;
      b.onclick = function () {
        overlay.remove();
        self._dispatchQt(it.id, "trigger");
      };
      body.appendChild(b);
    });
    card.appendChild(body);
    overlay.onclick = function (e) { if (e.target === overlay) overlay.remove(); };
    overlay.appendChild(card);
    host.appendChild(overlay);
  };

  PyodideAnkiHost.prototype._syncAddonsToPyodide = function () {
    var self = this;
    var fs = self.py.FS;
    function ensureDir(p) {
      var parts = p.split("/").filter(Boolean);
      var cur = "";
      for (var i = 0; i < parts.length; i++) {
        cur += "/" + parts[i];
        try { fs.mkdir(cur); } catch (_) {}
      }
    }
    function walkVfs(vfsPath) {
      var entries = self.vfs.listDir(vfsPath);
      entries.forEach(function (e) {
        var full = vfsPath + "/" + e.name;
        if (e.type === "dir") {
          ensureDir(full);
          walkVfs(full);
        } else {
          ensureDir(vfsPath);
          var bytes = self.vfs.readFile(full);
          if (bytes) fs.writeFile(full, bytes);
        }
      });
    }
    ensureDir("/addons21");
    walkVfs("/addons21");
  };

  PyodideAnkiHost.prototype._syncAddonsFromPyodide = function () {
    var self = this;
    var fs = self.py.FS;
    function walkPy(pyPath) {
      var list;
      try { list = fs.readdir(pyPath); } catch (_) { return; }
      list.forEach(function (name) {
        if (name === "." || name === ".." || name === "__pycache__") return;
        var full = pyPath + "/" + name;
        var st = fs.stat(full);
        if (fs.isDir(st.mode)) {
          self.vfs.ensureDir(full);
          walkPy(full);
        } else {
          var bytes = fs.readFile(full);
          self.vfs.writeFile(full, bytes);
        }
      });
    }
    walkPy("/addons21");
    return self.vfs.flush();
  };

  PyodideAnkiHost.prototype.ensureReady = function () {
    var self = this;
    if (this._bootPromise) return this._bootPromise;
    this._bootPromise = Promise.resolve()
      .then(function () { return self._loadScript(PYODIDE_CDN); })
      .then(function () { return root.loadPyodide(); })
      .then(function (py) {
        self.py = py;
        self._installGlobalBridges();
        return fetch(self.baseUrl + "pylib-anki.zip").then(function (r) {
          if (!r.ok) throw new Error("无法加载 pylib-anki.zip");
          return r.arrayBuffer();
        });
      })
      .then(function (buf) {
        var zipBuf = new Uint8Array(buf);
        self.py.unpackArchive(zipBuf, "zip", { extractDir: "/pylib" });
        return self.py.runPythonAsync(
          "import sys\n" +
          "if '/pylib' not in sys.path: sys.path.insert(0, '/pylib')\n"
        );
      })
      .then(function () {
        self._syncAddonsToPyodide();
        self.py.runPython(
          "import aqt\n" +
          "mw = aqt.init_mw()\n" +
          "mw.addonManager.loadAddons()\n"
        );
        self.onMenusChanged();
        return self;
      });
    return this._bootPromise;
  };

  PyodideAnkiHost.prototype.importAddon = function (filename, arrayBuffer) {
    var self = this;
    return this.ensureReady().then(function () {
      self.py.globals.set("_kotiya_addon_name", filename);
      self.py.globals.set("_kotiya_addon_bytes", new Uint8Array(arrayBuffer));
      var reportJson = self.py.runPython(
        "import json, addon_converter, aqt\n" +
        "_rep = addon_converter.install_and_convert(_kotiya_addon_name, bytes(_kotiya_addon_bytes))\n" +
        "aqt.mw.addonManager.loadAddons()\n" +
        "_rep['errors'] = aqt.mw.addonManager._errors\n" +
        "json.dumps(_rep, ensure_ascii=False)\n"
      );
      var report = JSON.parse(reportJson);
      return self._syncAddonsFromPyodide().then(function () {
        self.onMenusChanged();
        return report;
      });
    });
  };

  PyodideAnkiHost.prototype.listAddons = function () {
    var self = this;
    if (!this.py) return [];
    var jsonStr = this.py.runPython(
      "import json, aqt\n" +
      "am = aqt.mw.addonManager\n" +
      "out = []\n" +
      "for mod in am.allAddons():\n" +
      "    meta = am.addonMeta(mod)\n" +
      "    out.append({'id': mod, 'name': am.addonName(mod), 'enabled': am.isEnabled(mod), 'config': am.getConfig(mod), 'report': meta.get('conversion_report'), 'error': am._errors.get(mod)})\n" +
      "json.dumps(out, ensure_ascii=False)\n"
    );
    return JSON.parse(jsonStr);
  };

  PyodideAnkiHost.prototype.getMenuActions = function () {
    if (!this.py) return [];
    var jsonStr = this.py.runPython(
      "import json, aqt\n" +
      "out = []\n" +
      "for m in [aqt.mw.form.menuTools, aqt.mw.form.menuEdit, aqt.mw.form.menuFile, aqt.mw.form.menuView, aqt.mw.form.menuHelp]:\n" +
      "    for a in m.actions():\n" +
      "        if a.text() != '---':\n" +
      "            out.append({'id': a._id, 'menu': m.title(), 'text': a.text(), 'enabled': a.isEnabled()})\n" +
      "json.dumps(out, ensure_ascii=False)\n"
    );
    return JSON.parse(jsonStr);
  };

  PyodideAnkiHost.prototype.triggerMenuAction = function (actionId) {
    this._dispatchQt(actionId, "trigger");
  };

  PyodideAnkiHost.prototype.toggleAddon = function (modId, enabled) {
    var self = this;
    return this.ensureReady().then(function () {
      self.py.runPython(
        "import aqt; aqt.mw.addonManager.toggleEnabled(" + JSON.stringify(modId) + ", " + (enabled ? "True" : "False") + "); aqt.mw.addonManager.loadAddons()"
      );
      return self._syncAddonsFromPyodide();
    }).then(function () { self.onMenusChanged(); });
  };

  PyodideAnkiHost.prototype.deleteAddon = function (modId) {
    var self = this;
    return this.ensureReady().then(function () {
      self.py.runPython(
        "import shutil, aqt\n" +
        "shutil.rmtree('/addons21/' + " + JSON.stringify(modId) + ", ignore_errors=True)\n"
      );
      // Remove from VFS too
      var prefix = "/addons21/" + modId;
      function delRec(p) {
        self.vfs.listDir(p).forEach(function (e) {
          var sub = p + "/" + e.name;
          if (e.type === "dir") delRec(sub);
          else self.vfs.deletePath(sub);
        });
        self.vfs.deletePath(p);
      }
      delRec(prefix);
      return self.vfs.flush();
    }).then(function () { self.onMenusChanged(); });
  };

  PyodideAnkiHost.prototype.saveAddonConfig = function (modId, cfgObj) {
    var self = this;
    return this.ensureReady().then(function () {
      self.py.runPython(
        "import json, aqt; aqt.mw.addonManager.writeConfig(" + JSON.stringify(modId) + ", json.loads(" + JSON.stringify(JSON.stringify(cfgObj)) + "))"
      );
      return self._syncAddonsFromPyodide();
    });
  };

  PyodideAnkiHost.prototype.fireCardWillShow = function (text, cardId, kind) {
    if (!this.py) return text;
    try {
      this.py.globals.set("_kw_text", String(text || ""));
      var res = this.py.runPython(
        "import aqt\n" +
        "_c = aqt.mw.col.get_card(" + Number(cardId) + ")\n" +
        "aqt.mw.reviewer.card = _c\n" +
        "aqt.gui_hooks.card_will_show(_kw_text, _c, " + JSON.stringify(kind) + ")\n"
      );
      return String(res || text);
    } catch (_) {
      return text;
    }
  };

  PyodideAnkiHost.prototype.fireReviewerHook = function (hookName, cardId) {
    if (!this.py) return;
    try {
      this.py.runPython(
        "import aqt\n" +
        "_c = aqt.mw.col.get_card(" + Number(cardId) + ")\n" +
        "aqt.mw.reviewer.card = _c\n" +
        "aqt.gui_hooks." + hookName + "(_c)\n"
      );
    } catch (_) {}
  };

  PyodideAnkiHost.prototype.fireAnswerHook = function (cardId, ease) {
    if (!this.py) return;
    try {
      this.py.runPython(
        "import aqt\n" +
        "_c = aqt.mw.col.get_card(" + Number(cardId) + ")\n" +
        "aqt.gui_hooks.reviewer_did_answer_card(aqt.mw.reviewer, _c, " + Number(ease) + ")\n"
      );
    } catch (_) {}
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { PyodideAnkiHost: PyodideAnkiHost };
  } else {
    root.KotiyaPyodideHost = PyodideAnkiHost;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
