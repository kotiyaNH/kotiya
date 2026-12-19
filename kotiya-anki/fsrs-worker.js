// kotiya-anki standalone single-threaded FSRS-6 optimizer (Web Worker)
// Runs in a background Worker thread with zero SharedArrayBuffer/COOP/COEP requirements.
// Works both in browser Web Worker context and Node.js (module.exports) for testing.
(function (root) {
  "use strict";

  // Official FSRS-6 default parameters (21 weights)
  var DEFAULT_PARAMS = [
    0.212, 1.2931, 2.3065, 8.2956,
    6.4133, 0.8334, 3.0194, 0.001,
    1.8722, 0.1666, 0.796, 1.4835,
    0.0614, 0.2629, 1.6483, 0.6014,
    1.8729, 0.5425, 0.0912, 0.0658,
    0.1542
  ];

  // Official fsrs-rs parameter bounds (FSRS-6)
  var W_MIN = [
    0.01, 0.01, 0.01, 0.01,
    1.0, 0.001, 0.001, 0.001,
    0.0, 0.0, 0.001, 0.001,
    0.001, 0.001, 0.0, 0.0,
    1.0, 0.0, 0.0, 0.0,
    0.1
  ];
  var W_MAX = [
    100.0, 100.0, 100.0, 100.0,
    10.0, 4.0, 4.0, 0.75,
    4.5, 0.8, 3.5, 5.0,
    0.25, 0.9, 4.0, 1.0,
    6.0, 2.0, 2.0, 0.8,
    0.8
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function clampParams(w) {
    for (var i = 0; i < 21; i++) {
      var val = w[i];
      if (!isFinite(val) || isNaN(val)) val = DEFAULT_PARAMS[i];
      w[i] = clamp(val, W_MIN[i], W_MAX[i]);
    }
    // Enforce monotonic initial stability S0(Again) <= S0(Hard) <= S0(Good) <= S0(Easy)
    if (w[1] < w[0]) w[1] = w[0];
    if (w[2] < w[1]) w[2] = w[1];
    if (w[3] < w[2]) w[3] = w[2];
    return w;
  }

  // Pack nested items into flat TypedArrays for fast JIT execution
  function packItems(items) {
    var totalSteps = 0;
    var validCount = 0;
    var longTermCount = 0;

    for (var i = 0; i < items.length; i++) {
      var seq = items[i];
      if (!seq || seq.length < 2) continue;
      var hasLong = false;
      for (var j = 1; j < seq.length; j++) {
        if (seq[j][1] > 0) { hasLong = true; longTermCount++; }
      }
      if (!hasLong) continue;
      validCount++;
      totalSteps += seq.length;
    }

    var offsets = new Int32Array(validCount + 1);
    var ratings = new Uint8Array(totalSteps);
    var deltaTs = new Float32Array(totalSteps);
    var pos = 0;
    var idx = 0;

    for (var k = 0; k < items.length; k++) {
      var s = items[k];
      if (!s || s.length < 2) continue;
      var ok = false;
      for (var m = 1; m < s.length; m++) {
        if (s[m][1] > 0) { ok = true; break; }
      }
      if (!ok) continue;
      offsets[idx++] = pos;
      for (var t = 0; t < s.length; t++) {
        var r = s[t][0];
        if (r < 1) r = 1;
        if (r > 4) r = 4;
        ratings[pos] = r;
        deltaTs[pos] = s[t][1] > 0 ? s[t][1] : 0;
        pos++;
      }
    }
    offsets[idx] = pos;

    return {
      count: validCount,
      longTermCount: longTermCount,
      offsets: offsets,
      ratings: ratings,
      deltaTs: deltaTs
    };
  }

  // Evaluate binary cross-entropy (Log Loss) + RMSE on packed items
  function evaluatePacked(w, packed, withRmse) {
    var decay = -w[20];
    var factor = Math.pow(0.9, 1.0 / decay) - 1.0;
    var w4 = w[4], w5 = w[5], w6 = w[6], w7 = w[7];
    var ew8 = Math.exp(w[8]), w9 = w[9], w10 = w[10];
    var w11 = w[11], w12 = w[12], w13 = w[13], w14 = w[14];
    var w15 = w[15], w16 = w[16], w17 = w[17], w18 = w[18], w19 = w[19];

    var d0_4 = clamp(w4 - Math.exp(w5 * 3.0) + 1.0, 1.0, 10.0);
    var offsets = packed.offsets;
    var ratings = packed.ratings;
    var deltaTs = packed.deltaTs;
    var nItems = packed.count;

    var lossSum = 0.0;
    var nEval = 0;
    var bins = withRmse ? new Float64Array(20) : null;
    var binY = withRmse ? new Float64Array(20) : null;
    var binN = withRmse ? new Int32Array(20) : null;

    for (var i = 0; i < nItems; i++) {
      var start = offsets[i];
      var end = offsets[i + 1];
      var g0 = ratings[start];
      var s = w[g0 - 1];
      if (s < 0.01) s = 0.01;
      var d = clamp(w4 - Math.exp(w5 * (g0 - 1)) + 1.0, 1.0, 10.0);

      for (var j = start + 1; j < end; j++) {
        var g = ratings[j];
        var dt = deltaTs[j];
        if (dt > 0) {
          var r = Math.pow(1.0 + factor * dt / s, decay);
          if (r < 1e-6) r = 1e-6;
          else if (r > 1.0 - 1e-6) r = 1.0 - 1e-6;

          var y = g > 1 ? 1.0 : 0.0;
          lossSum -= (y > 0.5 ? Math.log(r) : Math.log(1.0 - r));
          nEval++;

          if (withRmse) {
            var b = Math.min(19, Math.max(0, Math.floor(r * 20)));
            bins[b] += r;
            binY[b] += y;
            binN[b]++;
          }

          if (g === 1) {
            var sFail = w11 * Math.pow(d, -w12) * (Math.pow(s + 1.0, w13) - 1.0) * Math.exp((1.0 - r) * w14);
            if (sFail < s) s = sFail;
          } else {
            var hp = g === 2 ? w15 : 1.0;
            var eb = g === 4 ? w16 : 1.0;
            s = s * (1.0 + ew8 * (11.0 - d) * Math.pow(s, -w9) * (Math.exp((1.0 - r) * w10) - 1.0) * hp * eb);
          }
          if (s < 0.01) s = 0.01;
        } else {
          var inc = Math.exp(w17 * (g - 3 + w18)) * Math.pow(s, -w19);
          if (g >= 3 && inc < 1.0) inc = 1.0;
          s = s * inc;
          if (s < 0.01) s = 0.01;
        }

        var dd = -w6 * (g - 3);
        var d1 = d + dd * (10.0 - d) / 9.0;
        d = clamp(w7 * d0_4 + (1.0 - w7) * d1, 1.0, 10.0);
      }
    }

    var logLoss = nEval > 0 ? lossSum / nEval : 0.0;
    if (!withRmse) return logLoss;

    var rmseSum = 0.0;
    for (var k = 0; k < 20; k++) {
      if (binN[k] > 0) {
        var diff = (bins[k] - binY[k]) / binN[k];
        rmseSum += diff * diff * binN[k];
      }
    }
    var rmse = nEval > 0 ? Math.sqrt(rmseSum / nEval) : 0.0;
    return { logLoss: logLoss, rmse: rmse, count: nEval };
  }

  function optimizeFsrs(items, opts, onProgress) {
    opts = opts || {};
    var t0 = Date.now();
    var packed = packItems(items);
    if (packed.count < 10 || packed.longTermCount < 20) {
      return {
        ok: false,
        reason: "low_data",
        itemsCount: packed.count,
        reviewCount: packed.longTermCount,
        params: DEFAULT_PARAMS.slice()
      };
    }

    // Always start from official FSRS-6 default parameters (stable & avoids bad local minima)
    var w = new Float64Array(DEFAULT_PARAMS);
    var bestW = new Float64Array(w);
    var regScale = 0.0025 / Math.sqrt(Math.max(1, packed.longTermCount / 400.0));
    var epochs = opts.epochs || (packed.longTermCount > 10000 ? 18 : 28);
    var lr0 = opts.lr || 0.035;

    function regTerm(vec) {
      var sum = 0.0;
      for (var i = 0; i < 21; i++) {
        var range = W_MAX[i] - W_MIN[i];
        if (range <= 0) continue;
        var norm = (vec[i] - DEFAULT_PARAMS[i]) / Math.max(0.5, range * 0.25);
        sum += norm * norm;
      }
      return regScale * sum;
    }

    var initEval = evaluatePacked(w, packed, true);
    var bestPureLoss = initEval.logLoss;
    var bestObj = initEval.logLoss + regTerm(w);

    // Adam state
    var m = new Float64Array(21);
    var v = new Float64Array(21);
    var g = new Float64Array(21);
    var beta1 = 0.9, beta2 = 0.999, eps = 1e-8;
    var patience = 0;

    for (var ep = 1; ep <= epochs; ep++) {
      var baseLoss = evaluatePacked(w, packed, false);
      var baseReg = regTerm(w);
      var baseObj = baseLoss + baseReg;

      // Finite-difference gradient over all 21 parameters
      for (var p = 0; p < 21; p++) {
        var orig = w[p];
        var h = Math.max(1e-4, Math.abs(orig) * 1e-3);
        var plus = orig + h;
        if (plus > W_MAX[p]) plus = W_MAX[p];
        var minus = orig - h;
        if (minus < W_MIN[p]) minus = W_MIN[p];
        var step = plus - minus;
        if (step <= 1e-9) {
          g[p] = 0;
          continue;
        }
        w[p] = plus;
        var lPlus = evaluatePacked(w, packed, false) + regTerm(w);
        w[p] = minus;
        var lMinus = evaluatePacked(w, packed, false) + regTerm(w);
        w[p] = orig;
        var grad = (lPlus - lMinus) / step;
        // Gradient clipping for stability
        g[p] = clamp(grad, -5.0, 5.0);
      }

      // Cosine learning rate decay
      var cosLr = lr0 * (0.1 + 0.9 * 0.5 * (1.0 + Math.cos(Math.PI * (ep - 1) / epochs)));
      var bc1 = 1.0 - Math.pow(beta1, ep);
      var bc2 = 1.0 - Math.pow(beta2, ep);

      for (var q = 0; q < 21; q++) {
        m[q] = beta1 * m[q] + (1.0 - beta1) * g[q];
        v[q] = beta2 * v[q] + (1.0 - beta2) * g[q] * g[q];
        var mHat = m[q] / bc1;
        var vHat = v[q] / bc2;
        var scale = Math.max(0.05, Math.min(2.5, Math.abs(DEFAULT_PARAMS[q]) + 0.1));
        w[q] = w[q] - cosLr * scale * (mHat / (Math.sqrt(vHat) + eps));
      }
      clampParams(w);

      var curPureLoss = evaluatePacked(w, packed, false);
      var curObj = curPureLoss + regTerm(w);
      if (curObj < bestObj - 1e-6) {
        bestObj = curObj;
        bestPureLoss = curPureLoss;
        bestW.set(w);
        patience = 0;
      } else {
        patience++;
      }

      if (typeof onProgress === "function" && (ep === 1 || ep % 2 === 0 || ep === epochs)) {
        onProgress({
          epoch: ep,
          epochs: epochs,
          loss: curPureLoss,
          bestLoss: bestPureLoss
        });
      }

      if (patience >= 6 && ep >= 10) {
        break;
      }
    }

    var finalEval = evaluatePacked(bestW, packed, true);
    var outParams = [];
    for (var idx = 0; idx < 21; idx++) {
      outParams.push(Number(bestW[idx].toFixed(4)));
    }

    return {
      ok: true,
      params: outParams,
      itemsCount: packed.count,
      reviewCount: packed.longTermCount,
      initLoss: initEval.logLoss,
      initRmse: initEval.rmse,
      finalLoss: finalEval.logLoss,
      finalRmse: finalEval.rmse,
      elapsedMs: Date.now() - t0
    };
  }

  var api = {
    DEFAULT_PARAMS: DEFAULT_PARAMS,
    W_MIN: W_MIN,
    W_MAX: W_MAX,
    optimizeFsrs: optimizeFsrs,
    evaluateFsrs: function (params, items) {
      return evaluatePacked(clampParams((params || DEFAULT_PARAMS).slice()), packItems(items), true);
    }
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.KotiyaFsrsOptimizer = api;
  }

  // Web Worker message handler
  if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
    self.onmessage = function (ev) {
      var msg = ev.data || {};
      if (msg.type === "optimize") {
        try {
          var res = optimizeFsrs(msg.items || [], msg.opts || {}, function (p) {
            self.postMessage({
              type: "progress",
              jobId: msg.jobId,
              epoch: p.epoch,
              epochs: p.epochs,
              loss: p.loss,
              bestLoss: p.bestLoss
            });
          });
          self.postMessage({ type: "done", jobId: msg.jobId, result: res });
        } catch (err) {
          self.postMessage({
            type: "error",
            jobId: msg.jobId,
            error: err && err.message ? err.message : String(err)
          });
        }
      }
    };
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
