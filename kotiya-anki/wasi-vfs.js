// WASI preview1 + persistent IndexedDB/Memory Virtual Filesystem for Anki WASM
// Supports both Browser (IndexedDB persistence) and Node.js (in-memory testing).
(function (root) {
  "use strict";

  var ERRNO = {
    SUCCESS: 0,
    ACCES: 2,
    BADF: 8,
    BUSY: 10,
    EXIST: 20,
    FAULT: 21,
    INVAL: 28,
    IO: 29,
    ISDIR: 31,
    NAMETOOLONG: 37,
    NOENT: 44,
    NOSYS: 52,
    NOTDIR: 54,
    NOTEMPTY: 55,
    PERM: 63,
    ROFS: 69,
    SPIPE: 70
  };

  var FILETYPE = {
    UNKNOWN: 0,
    CHARACTER_DEVICE: 2,
    DIRECTORY: 3,
    REGULAR_FILE: 4
  };

  var OFLAGS = {
    CREAT: 1,
    DIRECTORY: 2,
    EXCL: 4,
    TRUNC: 8
  };

  var FDFLAGS = {
    APPEND: 1
  };

  var RIGHTS_ALL = (1n << 29n) - 1n;

  function nowNs() {
    var ms = Date.now();
    var perf = typeof performance !== "undefined" && performance.now ? performance.now() : 0;
    return BigInt(ms) * 1000000n + BigInt(Math.floor((perf % 1) * 1000000));
  }

  function MemNode(type, data) {
    this.type = type; // 'file' | 'dir'
    this.data = data || new Uint8Array(0);
    this.size = data ? data.byteLength : 0;
    this.children = type === "dir" ? new Map() : null;
    var t = nowNs();
    this.atim = t;
    this.mtim = t;
    this.ctim = t;
    this.ino = MemNode._nextIno++;
  }
  MemNode._nextIno = 1n;

  function normalizePath(p) {
    var parts = String(p || "").split("/");
    var stack = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        if (stack.length) stack.pop();
      } else {
        stack.push(seg);
      }
    }
    return "/" + stack.join("/");
  }

  function WasiVfs(options) {
    options = options || {};
    this.dbName = options.dbName || "kotiya-anki-vfs";
    this.storeName = options.storeName || "files";
    this.root = new MemNode("dir");
    this.preopens = new Map();
    this.fds = new Map();
    this.nextFd = 3;
    this.dirty = new Set();
    this.deleted = new Set();
    this.idb = null;
    this.memory = null;
    this.stdout = options.stdout || function () {};
    this.stderr = options.stderr || function (s) {
      if (typeof console !== "undefined" && console.warn) console.warn("[anki-wasm]", s);
    };
    this.env = options.env || { RUST_BACKTRACE: "0" };
    this.args = options.args || ["anki-wasm"];

    // stdio fds 0, 1, 2
    this.fds.set(0, { type: "stdio", fd: 0 });
    this.fds.set(1, { type: "stdio", fd: 1 });
    this.fds.set(2, { type: "stdio", fd: 2 });

    this.ensureDir("/data");
    this.ensureDir("/data/collection.media");
    this.ensureDir("/tmp");
    this.ensureDir("/addons21");

    var preopenDirs = options.preopens || ["/data", "/tmp", "/addons21"];
    for (var i = 0; i < preopenDirs.length; i++) {
      var p = normalizePath(preopenDirs[i]);
      var node = this.ensureDir(p);
      var fd = this.nextFd++;
      this.preopens.set(fd, p);
      this.fds.set(fd, { type: "preopen", path: p, node: node, fdflags: 0, pos: 0 });
    }
  }

  WasiVfs.prototype._openIdb = function () {
    var self = this;
    if (self.idb) return Promise.resolve(self.idb);
    if (typeof indexedDB === "undefined") { self.idbUnavailable = true; return Promise.resolve(null); }
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(self.dbName, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(self.storeName)) {
          db.createObjectStore(self.storeName);
        }
      };
      var blockedTimer = setTimeout(function () {
        reject(new Error("IndexedDB 被其他标签页占用，启动超时"));
      }, 8000);
      req.onblocked = function () {};
      req.onsuccess = function () {
        clearTimeout(blockedTimer);
        self.idb = req.result;
        self.idb.onclose = function () { self.idb = null; };
        self.idb.onversionchange = function () {
          try { self.idb.close(); } catch (_) {}
          self.idb = null;
        };
        resolve(self.idb);
      };
      req.onerror = function () {
        clearTimeout(blockedTimer);
        reject(req.error);
      };
    });
  };

  WasiVfs.prototype.hydrate = function () {
    var self = this;
    return self._openIdb().then(function (db) {
      if (!db) return;
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(self.storeName, "readonly");
        var store = tx.objectStore(self.storeName);
        var req = store.openCursor();
        req.onsuccess = function () {
          var cursor = req.result;
          if (!cursor) return resolve();
          try {
            var path = String(cursor.key);
            var val = cursor.value;
            if (val && val.type === "dir") {
              self.ensureDir(path);
            } else if (val && val.data &&
              (val.data instanceof Uint8Array || val.data instanceof ArrayBuffer)) {
              var bytes = val.data instanceof Uint8Array ? val.data : new Uint8Array(val.data);
              self.writeFile(path, bytes, true);
            } else if (val) {
              self.hydrateSkipped = (self.hydrateSkipped || 0) + 1;
            }
          } catch (_) {
            self.hydrateSkipped = (self.hydrateSkipped || 0) + 1;
          }
          cursor.continue();
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  };

  WasiVfs.prototype.flush = function () {
    var self = this;
    // Serialize flushes: concurrent callers queue behind the in-flight one
    // instead of seeing an empty dirty set and resolving early.
    var run = function () { return self._flushOnce(); };
    self._flushChain = (self._flushChain || Promise.resolve()).then(run, run);
    return self._flushChain;
  };

  WasiVfs.prototype._flushOnce = function () {
    var self = this;
    if (!self.dirty.size && !self.deleted.size) return Promise.resolve();
    var dirtyList = Array.from(self.dirty);
    var delList = Array.from(self.deleted);
    self.dirty.clear();
    self.deleted.clear();
    var restore = function () {
      dirtyList.forEach(function (x) { self.dirty.add(x); });
      delList.forEach(function (x) { self.deleted.add(x); });
    };
    return self._openIdb().then(function (db) {
      if (!db) {
        restore();
        throw new Error("本地存储不可用（IndexedDB），数据未能保存，请勿关闭页面");
      }
      return new Promise(function (resolve, reject) {
        var tx;
        try {
          tx = db.transaction(self.storeName, "readwrite");
        } catch (e) {
          self.idb = null;
          restore();
          reject(e);
          return;
        }
        var store = tx.objectStore(self.storeName);
        for (var i = 0; i < delList.length; i++) store.delete(delList[i]);
        for (var j = 0; j < dirtyList.length; j++) {
          var p = dirtyList[j];
          var node = self.getNode(p);
          if (!node) continue;
          if (node.type === "dir") store.put({ type: "dir", mtime: Date.now() }, p);
          else store.put({ type: "file", data: node.data.slice(0, node.size), mtime: Date.now() }, p);
        }
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { restore(); reject(tx.error); };
        tx.onabort = function () { restore(); reject(tx.error || new Error("本地保存被中断")); };
      });
    }).catch(function (e) {
      restore();
      throw e;
    });
  };

  WasiVfs.prototype._markDirty = function (path) {
    if (path.indexOf("/tmp") === 0 || /\.lock$/i.test(path)) return;
    this.deleted.delete(path);
    this.dirty.add(path);
  };

  WasiVfs.prototype._markDeleted = function (path) {
    if (path.indexOf("/tmp") === 0 || /\.lock$/i.test(path)) return;
    this.dirty.delete(path);
    this.deleted.add(path);
  };

  WasiVfs.prototype.getNode = function (absPath) {
    var norm = normalizePath(absPath);
    if (norm === "/") return this.root;
    var segs = norm.slice(1).split("/");
    var cur = this.root;
    for (var i = 0; i < segs.length; i++) {
      if (!cur || cur.type !== "dir") return null;
      cur = cur.children.get(segs[i]);
    }
    return cur || null;
  };

  WasiVfs.prototype._parentAndName = function (absPath) {
    var norm = normalizePath(absPath);
    if (norm === "/") return { parent: null, name: "", path: "/" };
    var idx = norm.lastIndexOf("/");
    var parentPath = idx === 0 ? "/" : norm.slice(0, idx);
    var name = norm.slice(idx + 1);
    return { parent: this.getNode(parentPath), parentPath: parentPath, name: name, path: norm };
  };

  WasiVfs.prototype.ensureDir = function (absPath) {
    var norm = normalizePath(absPath);
    if (norm === "/") return this.root;
    var segs = norm.slice(1).split("/");
    var cur = this.root;
    var acc = "";
    for (var i = 0; i < segs.length; i++) {
      acc += "/" + segs[i];
      var next = cur.children.get(segs[i]);
      if (!next) {
        next = new MemNode("dir");
        cur.children.set(segs[i], next);
      } else if (next.type !== "dir") {
        throw new Error("Not a directory: " + acc);
      }
      cur = next;
    }
    return cur;
  };

  WasiVfs.prototype.writeFile = function (absPath, bytes, skipDirty) {
    var norm = normalizePath(absPath);
    var info = this._parentAndName(norm);
    this.ensureDir(info.parentPath);
    info = this._parentAndName(norm);
    var buf = bytes instanceof Uint8Array ? new Uint8Array(bytes) : new TextEncoder().encode(String(bytes || ""));
    var node = info.parent.children.get(info.name);
    if (!node) {
      node = new MemNode("file", buf);
      info.parent.children.set(info.name, node);
    } else {
      node.type = "file";
      node.data = buf;
      node.size = buf.byteLength;
      node.mtim = nowNs();
    }
    if (!skipDirty) this._markDirty(norm);
    return node;
  };

  WasiVfs.prototype.readFile = function (absPath) {
    var node = this.getNode(absPath);
    if (!node || node.type !== "file") return null;
    return node.data.slice(0, node.size);
  };

  WasiVfs.prototype.deletePath = function (absPath) {
    var norm = normalizePath(absPath);
    var info = this._parentAndName(norm);
    if (!info.parent) return false;
    var ok = info.parent.children.delete(info.name);
    if (ok) this._markDeleted(norm);
    return ok;
  };

  WasiVfs.prototype.listDir = function (absPath) {
    var node = this.getNode(absPath);
    if (!node || node.type !== "dir") return [];
    var out = [];
    node.children.forEach(function (child, name) {
      out.push({ name: name, type: child.type, size: child.size });
    });
    return out;
  };

  WasiVfs.prototype._resolveFromFd = function (dirfd, relPath) {
    var entry = this.fds.get(dirfd);
    if (!entry || (entry.type !== "dir" && entry.type !== "preopen")) return null;
    var base = entry.path;
    var cleanRel = String(relPath || "").replace(/^\.\//, "");
    var joined = cleanRel === "." || cleanRel === "" ? base : (base === "/" ? "/" + cleanRel : base + "/" + cleanRel);
    return normalizePath(joined);
  };

  WasiVfs.prototype._ensureCapacity = function (node, needed) {
    if (needed <= node.data.byteLength) return;
    var cap = Math.max(4096, node.data.byteLength * 2, needed);
    var next = new Uint8Array(cap);
    next.set(node.data.subarray(0, node.size));
    node.data = next;
  };

  WasiVfs.prototype._writeFilestat = function (view, ptr, node) {
    var ft = node.type === "dir" ? FILETYPE.DIRECTORY : FILETYPE.REGULAR_FILE;
    view.setBigUint64(ptr + 0, 1n, true); // dev
    view.setBigUint64(ptr + 8, node.ino, true); // ino
    view.setUint8(ptr + 16, ft); // filetype
    view.setBigUint64(ptr + 24, 1n, true); // nlink
    view.setBigUint64(ptr + 32, BigInt(node.type === "dir" ? 0 : node.size), true); // size
    view.setBigUint64(ptr + 40, node.atim, true);
    view.setBigUint64(ptr + 48, node.mtim, true);
    view.setBigUint64(ptr + 56, node.ctim, true);
  };

  WasiVfs.prototype.getImportObject = function () {
    var self = this;
    var enc = new TextEncoder();
    var dec = new TextDecoder();

    function dv() { return new DataView(self.memory.buffer); }
    function u8() { return new Uint8Array(self.memory.buffer); }

    function readStr(ptr, len) {
      return dec.decode(u8().subarray(ptr, ptr + len));
    }

    var wasi = {
      args_sizes_get: function (argcPtr, argvBufSizePtr) {
        var view = dv();
        var total = 0;
        for (var i = 0; i < self.args.length; i++) total += enc.encode(self.args[i]).length + 1;
        view.setUint32(argcPtr, self.args.length, true);
        view.setUint32(argvBufSizePtr, total, true);
        return ERRNO.SUCCESS;
      },
      args_get: function (argvPtr, argvBufPtr) {
        var view = dv();
        var mem = u8();
        var off = argvBufPtr;
        for (var i = 0; i < self.args.length; i++) {
          view.setUint32(argvPtr + i * 4, off, true);
          var b = enc.encode(self.args[i]);
          mem.set(b, off);
          mem[off + b.length] = 0;
          off += b.length + 1;
        }
        return ERRNO.SUCCESS;
      },
      environ_sizes_get: function (countPtr, bufSizePtr) {
        var keys = Object.keys(self.env);
        var total = 0;
        for (var i = 0; i < keys.length; i++) {
          total += enc.encode(keys[i] + "=" + self.env[keys[i]]).length + 1;
        }
        var view = dv();
        view.setUint32(countPtr, keys.length, true);
        view.setUint32(bufSizePtr, total, true);
        return ERRNO.SUCCESS;
      },
      environ_get: function (environPtr, environBufPtr) {
        var keys = Object.keys(self.env);
        var view = dv();
        var mem = u8();
        var off = environBufPtr;
        for (var i = 0; i < keys.length; i++) {
          view.setUint32(environPtr + i * 4, off, true);
          var b = enc.encode(keys[i] + "=" + self.env[keys[i]]);
          mem.set(b, off);
          mem[off + b.length] = 0;
          off += b.length + 1;
        }
        return ERRNO.SUCCESS;
      },
      clock_res_get: function (_id, resPtr) {
        dv().setBigUint64(resPtr, 1000000n, true);
        return ERRNO.SUCCESS;
      },
      clock_time_get: function (_id, _precision, timePtr) {
        dv().setBigUint64(timePtr, nowNs(), true);
        return ERRNO.SUCCESS;
      },
      random_get: function (bufPtr, bufLen) {
        var slice = u8().subarray(bufPtr, bufPtr + bufLen);
        if (typeof crypto !== "undefined" && crypto.getRandomValues) {
          for (var off = 0; off < slice.length; off += 65536) {
            crypto.getRandomValues(slice.subarray(off, Math.min(slice.length, off + 65536)));
          }
        } else {
          for (var i = 0; i < slice.length; i++) slice[i] = (Math.random() * 256) | 0;
        }
        return ERRNO.SUCCESS;
      },
      sched_yield: function () { return ERRNO.SUCCESS; },
      proc_exit: function (code) { throw new Error("WASI proc_exit: " + code); },
      poll_oneoff: function (_inPtr, _outPtr, nsubscriptions, neventsPtr) {
        dv().setUint32(neventsPtr, nsubscriptions, true);
        return ERRNO.SUCCESS;
      },
      fd_prestat_get: function (fd, bufPtr) {
        var path = self.preopens.get(fd);
        if (!path) return ERRNO.BADF;
        var view = dv();
        view.setUint8(bufPtr, 0); // PREOPENTYPE_DIR
        view.setUint32(bufPtr + 4, enc.encode(path).length, true);
        return ERRNO.SUCCESS;
      },
      fd_prestat_dir_name: function (fd, pathPtr, pathLen) {
        var path = self.preopens.get(fd);
        if (!path) return ERRNO.BADF;
        var b = enc.encode(path);
        if (b.length > pathLen) return ERRNO.NAMETOOLONG;
        u8().set(b, pathPtr);
        return ERRNO.SUCCESS;
      },
      fd_close: function (fd) {
        var entry = self.fds.get(fd);
        if (!entry) return ERRNO.BADF;
        if (entry.type === "file" && entry.dirty) {
          self._markDirty(entry.path);
        }
        if (entry.type !== "preopen" && entry.type !== "stdio") {
          self.fds.delete(fd);
        }
        return ERRNO.SUCCESS;
      },
      fd_fdstat_get: function (fd, statPtr) {
        var entry = self.fds.get(fd);
        if (!entry) return ERRNO.BADF;
        var view = dv();
        var ft = entry.type === "stdio" ? FILETYPE.CHARACTER_DEVICE
          : (entry.type === "dir" || entry.type === "preopen") ? FILETYPE.DIRECTORY
          : FILETYPE.REGULAR_FILE;
        view.setUint8(statPtr + 0, ft);
        view.setUint16(statPtr + 2, entry.fdflags || 0, true);
        view.setBigUint64(statPtr + 8, RIGHTS_ALL, true);
        view.setBigUint64(statPtr + 16, RIGHTS_ALL, true);
        return ERRNO.SUCCESS;
      },
      fd_fdstat_set_flags: function (fd, flags) {
        var entry = self.fds.get(fd);
        if (!entry) return ERRNO.BADF;
        entry.fdflags = flags;
        return ERRNO.SUCCESS;
      },
      fd_filestat_get: function (fd, bufPtr) {
        var entry = self.fds.get(fd);
        if (!entry || !entry.node) return ERRNO.BADF;
        self._writeFilestat(dv(), bufPtr, entry.node);
        return ERRNO.SUCCESS;
      },
      fd_filestat_set_size: function (fd, sizeBig) {
        var entry = self.fds.get(fd);
        if (!entry || entry.type !== "file") return ERRNO.BADF;
        var newSize = Number(sizeBig);
        var node = entry.node;
        if (newSize > node.size) {
          self._ensureCapacity(node, newSize);
          node.data.fill(0, node.size, newSize);
        }
        node.size = newSize;
        node.mtim = nowNs();
        entry.dirty = true;
        self._markDirty(entry.path);
        return ERRNO.SUCCESS;
      },
      fd_filestat_set_times: function (fd, atim, mtim, fstFlags) {
        var entry = self.fds.get(fd);
        if (!entry || !entry.node) return ERRNO.BADF;
        var t = nowNs();
        if (fstFlags & 1) entry.node.atim = atim;
        if (fstFlags & 2) entry.node.atim = t;
        if (fstFlags & 4) entry.node.mtim = mtim;
        if (fstFlags & 8) entry.node.mtim = t;
        return ERRNO.SUCCESS;
      },
      fd_sync: function (fd) {
        var entry = self.fds.get(fd);
        if (!entry) return ERRNO.BADF;
        if (entry.type === "file" && entry.dirty) self._markDirty(entry.path);
        return ERRNO.SUCCESS;
      },
      fd_datasync: function (fd) {
        return wasi.fd_sync(fd);
      },
      fd_seek: function (fd, offsetBig, whence, newOffsetPtr) {
        var entry = self.fds.get(fd);
        if (!entry || entry.type !== "file") return ERRNO.BADF;
        var off = Number(offsetBig);
        var nextPos = entry.pos;
        if (whence === 0) nextPos = off; // SET
        else if (whence === 1) nextPos = entry.pos + off; // CUR
        else if (whence === 2) nextPos = entry.node.size + off; // END
        else return ERRNO.INVAL;
        if (nextPos < 0) return ERRNO.INVAL;
        entry.pos = nextPos;
        dv().setBigUint64(newOffsetPtr, BigInt(nextPos), true);
        return ERRNO.SUCCESS;
      },
      fd_read: function (fd, iovsPtr, iovsLen, nreadPtr) {
        var entry = self.fds.get(fd);
        if (!entry) return ERRNO.BADF;
        if (entry.type === "stdio") {
          dv().setUint32(nreadPtr, 0, true);
          return ERRNO.SUCCESS;
        }
        if (entry.type !== "file") return ERRNO.ISDIR;
        var view = dv();
        var mem = u8();
        var node = entry.node;
        var total = 0;
        for (var i = 0; i < iovsLen; i++) {
          var ptr = view.getUint32(iovsPtr + i * 8, true);
          var len = view.getUint32(iovsPtr + i * 8 + 4, true);
          var avail = Math.max(0, node.size - entry.pos);
          var toRead = Math.min(len, avail);
          if (toRead > 0) {
            mem.set(node.data.subarray(entry.pos, entry.pos + toRead), ptr);
            entry.pos += toRead;
            total += toRead;
          }
          if (toRead < len) break;
        }
        node.atim = nowNs();
        view.setUint32(nreadPtr, total, true);
        return ERRNO.SUCCESS;
      },
      fd_pread: function (fd, iovsPtr, iovsLen, offsetBig, nreadPtr) {
        var entry = self.fds.get(fd);
        if (!entry || entry.type !== "file") return ERRNO.BADF;
        var saved = entry.pos;
        entry.pos = Number(offsetBig);
        var rc = wasi.fd_read(fd, iovsPtr, iovsLen, nreadPtr);
        entry.pos = saved;
        return rc;
      },
      fd_write: function (fd, iovsPtr, iovsLen, nwrittenPtr) {
        var entry = self.fds.get(fd);
        if (!entry) return ERRNO.BADF;
        var view = dv();
        var mem = u8();
        if (entry.type === "stdio") {
          var chunks = [];
          var count = 0;
          for (var i = 0; i < iovsLen; i++) {
            var ptr = view.getUint32(iovsPtr + i * 8, true);
            var len = view.getUint32(iovsPtr + i * 8 + 4, true);
            chunks.push(dec.decode(mem.subarray(ptr, ptr + len)));
            count += len;
          }
          if (fd === 1) self.stdout(chunks.join(""));
          else self.stderr(chunks.join(""));
          view.setUint32(nwrittenPtr, count, true);
          return ERRNO.SUCCESS;
        }
        if (entry.type !== "file") return ERRNO.ISDIR;
        var node = entry.node;
        if (entry.fdflags & FDFLAGS.APPEND) entry.pos = node.size;
        var total = 0;
        for (var j = 0; j < iovsLen; j++) {
          var p = view.getUint32(iovsPtr + j * 8, true);
          var l = view.getUint32(iovsPtr + j * 8 + 4, true);
          if (l > 0) {
            self._ensureCapacity(node, entry.pos + l);
            if (entry.pos > node.size) {
              node.data.fill(0, node.size, entry.pos);
            }
            node.data.set(mem.subarray(p, p + l), entry.pos);
            entry.pos += l;
            if (entry.pos > node.size) node.size = entry.pos;
            total += l;
          }
        }
        node.mtim = nowNs();
        entry.dirty = true;
        self._markDirty(entry.path);
        view.setUint32(nwrittenPtr, total, true);
        return ERRNO.SUCCESS;
      },
      fd_pwrite: function (fd, iovsPtr, iovsLen, offsetBig, nwrittenPtr) {
        var entry = self.fds.get(fd);
        if (!entry || entry.type !== "file") return ERRNO.BADF;
        var saved = entry.pos;
        entry.pos = Number(offsetBig);
        var rc = wasi.fd_write(fd, iovsPtr, iovsLen, nwrittenPtr);
        entry.pos = saved;
        return rc;
      },
      fd_readdir: function (fd, bufPtr, bufLen, cookieBig, bufusedPtr) {
        var entry = self.fds.get(fd);
        if (!entry || !entry.node || entry.node.type !== "dir") return ERRNO.BADF;
        var view = dv();
        var mem = u8();
        var entries = [];
        entry.node.children.forEach(function (child, name) {
          entries.push({ name: name, node: child });
        });
        var start = Number(cookieBig);
        var written = 0;
        for (var i = start; i < entries.length; i++) {
          var nameBytes = enc.encode(entries[i].name);
          var headerSize = 24;
          if (written + headerSize > bufLen) {
            written = bufLen;
            break;
          }
          var dirent = new ArrayBuffer(24);
          var ddv = new DataView(dirent);
          ddv.setBigUint64(0, BigInt(i + 1), true); // d_next
          ddv.setBigUint64(8, entries[i].node.ino, true); // d_ino
          ddv.setUint32(16, nameBytes.length, true); // d_namlen
          ddv.setUint8(20, entries[i].node.type === "dir" ? FILETYPE.DIRECTORY : FILETYPE.REGULAR_FILE);
          var hdrCopy = Math.min(24, bufLen - written);
          mem.set(new Uint8Array(dirent, 0, hdrCopy), bufPtr + written);
          written += hdrCopy;
          if (written >= bufLen) break;
          var nameCopy = Math.min(nameBytes.length, bufLen - written);
          mem.set(nameBytes.subarray(0, nameCopy), bufPtr + written);
          written += nameCopy;
          if (nameCopy < nameBytes.length) break;
        }
        view.setUint32(bufusedPtr, written, true);
        return ERRNO.SUCCESS;
      },
      path_open: function (dirfd, _dirflags, pathPtr, pathLen, oflags, _fsRightsBase, _fsRightsInheriting, fdflags, openedFdPtr) {
        var abs = self._resolveFromFd(dirfd, readStr(pathPtr, pathLen));
        if (!abs) return ERRNO.BADF;
        var info = self._parentAndName(abs);
        var node = self.getNode(abs);
        if (!node) {
          if (!(oflags & OFLAGS.CREAT)) return ERRNO.NOENT;
          if (!info.parent || info.parent.type !== "dir") return ERRNO.NOENT;
          if (oflags & OFLAGS.DIRECTORY) return ERRNO.NOENT;
          node = new MemNode("file");
          info.parent.children.set(info.name, node);
          self._markDirty(abs);
        } else {
          if ((oflags & OFLAGS.CREAT) && (oflags & OFLAGS.EXCL)) return ERRNO.EXIST;
          if ((oflags & OFLAGS.DIRECTORY) && node.type !== "dir") return ERRNO.NOTDIR;
          if (oflags & OFLAGS.TRUNC) {
            if (node.type === "dir") return ERRNO.ISDIR;
            node.size = 0;
            node.mtim = nowNs();
            self._markDirty(abs);
          }
        }
        var newFd = self.nextFd++;
        self.fds.set(newFd, {
          type: node.type === "dir" ? "dir" : "file",
          path: abs,
          node: node,
          fdflags: fdflags || 0,
          pos: 0,
          dirty: !!(oflags & (OFLAGS.CREAT | OFLAGS.TRUNC))
        });
        dv().setUint32(openedFdPtr, newFd, true);
        return ERRNO.SUCCESS;
      },
      path_create_directory: function (dirfd, pathPtr, pathLen) {
        var abs = self._resolveFromFd(dirfd, readStr(pathPtr, pathLen));
        if (!abs) return ERRNO.BADF;
        if (self.getNode(abs)) return ERRNO.EXIST;
        var info = self._parentAndName(abs);
        if (!info.parent || info.parent.type !== "dir") return ERRNO.NOENT;
        info.parent.children.set(info.name, new MemNode("dir"));
        self._markDirty(abs);
        return ERRNO.SUCCESS;
      },
      path_filestat_get: function (dirfd, _flags, pathPtr, pathLen, bufPtr) {
        var abs = self._resolveFromFd(dirfd, readStr(pathPtr, pathLen));
        if (!abs) return ERRNO.BADF;
        var node = self.getNode(abs);
        if (!node) return ERRNO.NOENT;
        self._writeFilestat(dv(), bufPtr, node);
        return ERRNO.SUCCESS;
      },
      path_filestat_set_times: function (dirfd, _flags, pathPtr, pathLen, atim, mtim, fstFlags) {
        var abs = self._resolveFromFd(dirfd, readStr(pathPtr, pathLen));
        if (!abs) return ERRNO.BADF;
        var node = self.getNode(abs);
        if (!node) return ERRNO.NOENT;
        var t = nowNs();
        if (fstFlags & 1) node.atim = atim;
        if (fstFlags & 2) node.atim = t;
        if (fstFlags & 4) node.mtim = mtim;
        if (fstFlags & 8) node.mtim = t;
        return ERRNO.SUCCESS;
      },
      path_unlink_file: function (dirfd, pathPtr, pathLen) {
        var abs = self._resolveFromFd(dirfd, readStr(pathPtr, pathLen));
        if (!abs) return ERRNO.BADF;
        var info = self._parentAndName(abs);
        if (!info.parent) return ERRNO.NOENT;
        var node = info.parent.children.get(info.name);
        if (!node) return ERRNO.NOENT;
        if (node.type === "dir") return ERRNO.ISDIR;
        info.parent.children.delete(info.name);
        self._markDeleted(abs);
        return ERRNO.SUCCESS;
      },
      path_remove_directory: function (dirfd, pathPtr, pathLen) {
        var abs = self._resolveFromFd(dirfd, readStr(pathPtr, pathLen));
        if (!abs) return ERRNO.BADF;
        var info = self._parentAndName(abs);
        if (!info.parent) return ERRNO.NOENT;
        var node = info.parent.children.get(info.name);
        if (!node) return ERRNO.NOENT;
        if (node.type !== "dir") return ERRNO.NOTDIR;
        if (node.children.size > 0) return ERRNO.NOTEMPTY;
        info.parent.children.delete(info.name);
        self._markDeleted(abs);
        return ERRNO.SUCCESS;
      },
      path_rename: function (oldFd, oldPtr, oldLen, newFd, newPtr, newLen) {
        var oldAbs = self._resolveFromFd(oldFd, readStr(oldPtr, oldLen));
        var newAbs = self._resolveFromFd(newFd, readStr(newPtr, newLen));
        if (!oldAbs || !newAbs) return ERRNO.BADF;
        var oldInfo = self._parentAndName(oldAbs);
        var newInfo = self._parentAndName(newAbs);
        if (!oldInfo.parent || !newInfo.parent) return ERRNO.NOENT;
        var node = oldInfo.parent.children.get(oldInfo.name);
        if (!node) return ERRNO.NOENT;
        oldInfo.parent.children.delete(oldInfo.name);
        newInfo.parent.children.set(newInfo.name, node);
        self._markDeleted(oldAbs);
        self._markDirty(newAbs);
        return ERRNO.SUCCESS;
      },
      path_link: function () { return ERRNO.NOSYS; },
      path_symlink: function () { return ERRNO.NOSYS; },
      path_readlink: function () { return ERRNO.INVAL; }
    };

    return { wasi_snapshot_preview1: wasi };
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { WasiVfs: WasiVfs };
  } else {
    root.KotiyaWasiVfs = WasiVfs;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
