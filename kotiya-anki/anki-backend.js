// Dynamic Protobuf codec + RPC client for Anki Rust WASM backend
(function (root) {
  "use strict";

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  // Protobuf FieldDescriptorProto.Type constants
  var PT = {
    DOUBLE: 1, FLOAT: 2, INT64: 3, UINT64: 4, INT32: 5,
    FIXED64: 6, FIXED32: 7, BOOL: 8, STRING: 9, GROUP: 10,
    MESSAGE: 11, BYTES: 12, UINT32: 13, ENUM: 14,
    SFIXED32: 15, SFIXED64: 16, SINT32: 17, SINT64: 18
  };

  function Writer() {
    this.buf = new Uint8Array(256);
    this.pos = 0;
  }
  Writer.prototype._grow = function (n) {
    if (this.pos + n <= this.buf.length) return;
    var cap = Math.max(this.buf.length * 2, this.pos + n);
    var next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
  };
  Writer.prototype.byte = function (v) {
    this._grow(1);
    this.buf[this.pos++] = v & 0xff;
  };
  Writer.prototype.bytes = function (b) {
    this._grow(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  };
  Writer.prototype.varint = function (v) {
    if (typeof v === "bigint") {
      var uv = BigInt.asUintN(64, v);
      while (uv >= 0x80n) {
        this.byte(Number(uv & 0x7fn) | 0x80);
        uv >>= 7n;
      }
      this.byte(Number(uv));
      return;
    }
    var n = Number(v);
    if (n < 0 || n > 0x7fffffff) {
      this.varint(BigInt(Math.trunc(n)));
      return;
    }
    var u = n >>> 0;
    while (u >= 0x80) {
      this.byte((u & 0x7f) | 0x80);
      u >>>= 7;
    }
    this.byte(u);
  };
  Writer.prototype.zigzag32 = function (v) {
    var n = v | 0;
    this.varint(((n << 1) ^ (n >> 31)) >>> 0);
  };
  Writer.prototype.zigzag64 = function (v) {
    var b = typeof v === "bigint" ? v : BigInt(Math.trunc(Number(v)));
    this.varint(BigInt.asUintN(64, (b << 1n) ^ (b >> 63n)));
  };
  Writer.prototype.f32 = function (v) {
    this._grow(4);
    new DataView(this.buf.buffer, this.buf.byteOffset).setFloat32(this.pos, Number(v), true);
    this.pos += 4;
  };
  Writer.prototype.f64 = function (v) {
    this._grow(8);
    new DataView(this.buf.buffer, this.buf.byteOffset).setFloat64(this.pos, Number(v), true);
    this.pos += 8;
  };
  Writer.prototype.i32 = function (v) {
    this._grow(4);
    new DataView(this.buf.buffer, this.buf.byteOffset).setInt32(this.pos, v | 0, true);
    this.pos += 4;
  };
  Writer.prototype.u32 = function (v) {
    this._grow(4);
    new DataView(this.buf.buffer, this.buf.byteOffset).setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
  };
  Writer.prototype.i64 = function (v) {
    this._grow(8);
    var b = typeof v === "bigint" ? v : BigInt(Math.trunc(Number(v)));
    new DataView(this.buf.buffer, this.buf.byteOffset).setBigInt64(this.pos, b, true);
    this.pos += 8;
  };
  Writer.prototype.u64 = function (v) {
    this._grow(8);
    var b = typeof v === "bigint" ? v : BigInt(Math.trunc(Number(v)));
    new DataView(this.buf.buffer, this.buf.byteOffset).setBigUint64(this.pos, b, true);
    this.pos += 8;
  };
  Writer.prototype.finish = function () {
    return this.buf.slice(0, this.pos);
  };

  function Reader(buf) {
    this.buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.pos = 0;
    this.end = this.buf.length;
    this.dv = new DataView(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength);
  }
  Reader.prototype.varintBig = function () {
    var val = 0n, shift = 0n;
    while (this.pos < this.end) {
      var b = this.buf[this.pos++];
      val |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) return val;
      shift += 7n;
    }
    throw new Error("truncated varint");
  };
  Reader.prototype.varint32 = function () {
    return Number(BigInt.asIntN(32, this.varintBig()));
  };
  Reader.prototype.varintU32 = function () {
    return Number(BigInt.asUintN(32, this.varintBig()));
  };
  Reader.prototype.varint64 = function () {
    var v = BigInt.asIntN(64, this.varintBig());
    return (v <= 9007199254740991n && v >= -9007199254740991n) ? Number(v) : String(v);
  };
  Reader.prototype.varintU64 = function () {
    var v = BigInt.asUintN(64, this.varintBig());
    return v <= 9007199254740991n ? Number(v) : String(v);
  };
  Reader.prototype.bytes = function () {
    var len = Number(this.varintBig());
    var slice = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  };
  Reader.prototype.skip = function (wt) {
    if (wt === 0) this.varintBig();
    else if (wt === 1) this.pos += 8;
    else if (wt === 2) this.pos += Number(this.varintBig());
    else if (wt === 5) this.pos += 4;
    else throw new Error("bad wire type " + wt);
  };

  function wireType(t) {
    if (t === PT.DOUBLE || t === PT.FIXED64 || t === PT.SFIXED64) return 1;
    if (t === PT.FLOAT || t === PT.FIXED32 || t === PT.SFIXED32) return 5;
    if (t === PT.STRING || t === PT.BYTES || t === PT.MESSAGE) return 2;
    return 0;
  }

  function encodeField(w, f, val, schema) {
    if (val === undefined || val === null) return;
    if (f.t === PT.MESSAGE) {
      var childBytes = val instanceof Uint8Array ? val : encodeMsg(f.tn, val, schema);
      w.varint((f.n << 3) | 2);
      w.varint(childBytes.length);
      w.bytes(childBytes);
      return;
    }
    if (f.t === PT.BYTES) {
      var b = val instanceof Uint8Array ? val : enc.encode(String(val));
      w.varint((f.n << 3) | 2);
      w.varint(b.length);
      w.bytes(b);
      return;
    }
    if (f.t === PT.STRING) {
      var sb = enc.encode(String(val));
      w.varint((f.n << 3) | 2);
      w.varint(sb.length);
      w.bytes(sb);
      return;
    }
    w.varint((f.n << 3) | wireType(f.t));
    writeScalar(w, f, val, schema);
  }

  function writeScalar(w, f, val, schema) {
    if (f.t === PT.ENUM && typeof val === "string") {
      var ev = schema.enums[f.tn];
      val = ev && ev[val] !== undefined ? ev[val] : Number(val) || 0;
    }
    switch (f.t) {
      case PT.DOUBLE: w.f64(val); break;
      case PT.FLOAT: w.f32(val); break;
      case PT.BOOL: w.varint(val ? 1 : 0); break;
      case PT.INT32: case PT.ENUM: w.varint(BigInt.asUintN(64, BigInt(val | 0))); break;
      case PT.UINT32: w.varint(val >>> 0); break;
      case PT.INT64: w.varint(typeof val === "bigint" ? val : BigInt(val)); break;
      case PT.UINT64: w.varint(typeof val === "bigint" ? val : BigInt(val)); break;
      case PT.SINT32: w.zigzag32(val); break;
      case PT.SINT64: w.zigzag64(val); break;
      case PT.FIXED32: w.u32(val); break;
      case PT.SFIXED32: w.i32(val); break;
      case PT.FIXED64: w.u64(val); break;
      case PT.SFIXED64: w.i64(val); break;
      default: w.varint(val);
    }
  }

  function encodeMsg(typeName, obj, schema) {
    var fields = schema.msgs[typeName];
    if (!fields) throw new Error("Unknown proto message: " + typeName);
    var w = new Writer();
    if (!obj || typeof obj !== "object") return w.finish();
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      var val = obj[f.j];
      if (val === undefined && f.name !== f.j) val = obj[f.name];
      if (val === undefined || val === null) continue;
      if (f.l === 3) {
        if (!Array.isArray(val) || val.length === 0) continue;
        // Handle map<k,v> entries if object passed? No, arrays for repeated.
        for (var j = 0; j < val.length; j++) encodeField(w, f, val[j], schema);
      } else {
        // Note: omit default falsy only for non-oneof scalar if false/0/""?
        // In proto3 explicit fields or oneofs, safest: skip undefined/null,
        // and for non-oneof scalar allow 0/false if explicitly provided? No,
        // in proto3 sending 0/"" is valid wire format and matches prost decode!
        encodeField(w, f, val, schema);
      }
    }
    return w.finish();
  }

  function readScalar(r, f) {
    switch (f.t) {
      case PT.DOUBLE: { var v = r.dv.getFloat64(r.pos, true); r.pos += 8; return v; }
      case PT.FLOAT: { var v = r.dv.getFloat32(r.pos, true); r.pos += 4; return v; }
      case PT.BOOL: return r.varintBig() !== 0n;
      case PT.INT32: case PT.ENUM: return r.varint32();
      case PT.UINT32: return r.varintU32();
      case PT.INT64: return r.varint64();
      case PT.UINT64: return r.varintU64();
      case PT.SINT32: { var u = r.varintU32(); return (u >>> 1) ^ -(u & 1); }
      case PT.SINT64: { var u = r.varintBig(); var s = (u >> 1n) ^ -(u & 1n); return (s <= 9007199254740991n && s >= -9007199254740991n) ? Number(s) : String(s); }
      case PT.FIXED32: { var v = r.dv.getUint32(r.pos, true); r.pos += 4; return v; }
      case PT.SFIXED32: { var v = r.dv.getInt32(r.pos, true); r.pos += 4; return v; }
      case PT.FIXED64: { var v = r.dv.getBigUint64(r.pos, true); r.pos += 8; return v <= 9007199254740991n ? Number(v) : String(v); }
      case PT.SFIXED64: { var v = r.dv.getBigInt64(r.pos, true); r.pos += 8; return (v <= 9007199254740991n && v >= -9007199254740991n) ? Number(v) : String(v); }
      default: return r.varint64();
    }
  }

  function decodeMsg(typeName, bytes, schema) {
    var fields = schema.msgs[typeName];
    if (!fields) throw new Error("Unknown proto message: " + typeName);
    var byNum = Object.create(null);
    var out = {};
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      byNum[f.n] = f;
      if (f.l === 3) out[f.j] = [];
      else if (!f.o) {
        if (f.t === PT.BOOL) out[f.j] = false;
        else if (f.t === PT.STRING) out[f.j] = "";
        else if (f.t === PT.BYTES) out[f.j] = new Uint8Array(0);
        else if (f.t !== PT.MESSAGE) out[f.j] = 0;
      }
    }
    var r = new Reader(bytes);
    while (r.pos < r.end) {
      var tag = Number(r.varintBig());
      var fn = tag >>> 3;
      var wt = tag & 7;
      var f = byNum[fn];
      if (!f) { r.skip(wt); continue; }
      if (f.l === 3 && wt === 2 && f.t !== PT.STRING && f.t !== PT.BYTES && f.t !== PT.MESSAGE) {
        var sub = r.bytes();
        var pr = new Reader(sub);
        while (pr.pos < pr.end) out[f.j].push(readScalar(pr, f));
      } else {
        var val;
        if (f.t === PT.MESSAGE) val = decodeMsg(f.tn, r.bytes(), schema);
        else if (f.t === PT.BYTES) val = r.bytes().slice();
        else if (f.t === PT.STRING) val = dec.decode(r.bytes());
        else val = readScalar(r, f);
        if (f.l === 3) out[f.j].push(val);
        else out[f.j] = val;
      }
    }
    return out;
  }

  function AnkiBackend(options) {
    this.vfs = options.vfs;
    this.schema = options.schema;
    this.instance = options.instance;
    this.handle = -1;
    this.collectionOpen = false;
    this._onMutation = options.onMutation || null;
  }

  AnkiBackend.create = function (options) {
    var wasmBytes = options.wasmBytes;
    var schema = options.schema;
    var vfs = options.vfs || new root.KotiyaWasiVfs(options.vfsOptions);
    return Promise.resolve()
      .then(function () { return vfs.hydrate(); })
      .then(function () { return WebAssembly.compile(wasmBytes); })
      .then(function (mod) { return WebAssembly.instantiate(mod, vfs.getImportObject()); })
      .then(function (inst) {
        vfs.memory = inst.exports.memory;
        if (inst.exports._initialize) inst.exports._initialize();
        var backend = new AnkiBackend({
          vfs: vfs,
          schema: schema,
          instance: inst,
          onMutation: options.onMutation
        });
        backend.openBackend(options.langs || ["zh-CN", "en"]);
        return backend;
      });
  };

  AnkiBackend.prototype._mem = function () {
    return new Uint8Array(this.instance.exports.memory.buffer);
  };
  AnkiBackend.prototype._put = function (bytes) {
    var x = this.instance.exports;
    var len = bytes.length;
    var ptr = x.anki_alloc(len);
    if (len > 0) this._mem().set(bytes, ptr);
    return { ptr: ptr, len: len };
  };
  AnkiBackend.prototype._free = function (buf) {
    this.instance.exports.anki_free(buf.ptr, buf.len);
  };
  AnkiBackend.prototype._result = function () {
    var x = this.instance.exports;
    var ptr = x.anki_result_ptr();
    var len = x.anki_result_len();
    return this._mem().slice(ptr, ptr + len);
  };

  AnkiBackend.prototype.buildhash = function () {
    this.instance.exports.anki_buildhash_len();
    return dec.decode(this._result());
  };

  AnkiBackend.prototype.openBackend = function (langs) {
    var initBytes = encodeMsg("anki.backend.BackendInit", {
      preferredLangs: langs || ["zh-CN", "en"],
      legacySchema: false,
      server: false
    }, this.schema);
    var b = this._put(initBytes);
    var h = this.instance.exports.anki_open(b.ptr, b.len);
    this._free(b);
    if (h < 0) throw new Error("anki_open failed: " + dec.decode(this._result()));
    this.handle = h;
    return h;
  };

  AnkiBackend.prototype.rawCommand = function (service, method, inBytes) {
    var b = this._put(inBytes || new Uint8Array(0));
    var rc = this.instance.exports.anki_command(this.handle, service, method, b.ptr, b.len);
    this._free(b);
    var out = this._result();
    if (rc !== 0) {
      var errObj;
      try { errObj = decodeMsg("anki.backend.BackendError", out, this.schema); }
      catch (_) { errObj = { message: dec.decode(out) }; }
      var err = new Error(errObj.message || ("BackendError " + errObj.kind));
      err.kind = errObj.kind;
      err.backendError = errObj;
      throw err;
    }
    return out;
  };

  AnkiBackend.prototype.rawDbCommand = function (inBytes) {
    var b = this._put(inBytes || new Uint8Array(0));
    var rc = this.instance.exports.anki_db_command(this.handle, b.ptr, b.len);
    this._free(b);
    var out = this._result();
    if (rc !== 0) {
      var errObj;
      try { errObj = decodeMsg("anki.backend.BackendError", out, this.schema); }
      catch (_) { errObj = { message: dec.decode(out) }; }
      throw new Error(errObj.message || "DB error");
    }
    return out;
  };

  AnkiBackend.prototype.call = function (methodName, reqObj) {
    var spec = this.schema.methods[methodName];
    if (!spec) throw new Error("Unknown backend method: " + methodName);
    var svc = spec[0], meth = spec[1], inType = spec[2], outType = spec[3], unwrap = spec[4];
    var inBytes = inType ? encodeMsg(inType, reqObj || {}, this.schema) : new Uint8Array(0);
    var outBytes = this.rawCommand(svc, meth, inBytes);
    var decoded = outType ? decodeMsg(outType, outBytes, this.schema) : {};
    if (this._onMutation && svc !== 27 && svc !== 29 && svc !== 43) {
      this._onMutation(methodName);
    }
    if (!unwrap) return decoded;
    if (decoded[unwrap] !== undefined) return decoded[unwrap];
    var camel = unwrap.replace(/_([a-z])/g, function (_, c) { return c.toUpperCase(); });
    return decoded[camel];
  };

  AnkiBackend.prototype.openCollection = function (opts) {
    opts = opts || {};
    var res = this.call("open_collection", {
      collectionPath: opts.collectionPath || "/data/collection.anki2",
      mediaFolderPath: opts.mediaFolderPath || "/data/collection.media",
      mediaDbPath: opts.mediaDbPath || "/data/collection.media.db2"
    });
    this.collectionOpen = true;
    return res;
  };

  AnkiBackend.prototype.closeCollection = function (downgrade) {
    if (!this.collectionOpen) return Promise.resolve();
    this.call("close_collection", { downgradeToSchema11: !!downgrade });
    this.collectionOpen = false;
    return this.vfs.flush();
  };

  AnkiBackend.prototype.flush = function () {
    return this.vfs.flush();
  };

  AnkiBackend.prototype.encodeMsg = function (typeName, obj) {
    return encodeMsg(typeName, obj, this.schema);
  };
  AnkiBackend.prototype.decodeMsg = function (typeName, bytes) {
    return decodeMsg(typeName, bytes, this.schema);
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { AnkiBackend: AnkiBackend };
  } else {
    root.KotiyaAnkiBackend = AnkiBackend;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
