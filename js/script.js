document.addEventListener("DOMContentLoaded", () => {
  // 1. 关于页打招呼交互
  const greetBtn = document.getElementById("greetBtn");
  const greetMsg = document.getElementById("greetMsg");

  if (greetBtn && greetMsg) {
    const messages = [
      "你好，欢迎来到我的个人小站！",
      "页面结构与样式已经整理好，慢慢添加喜欢的内容吧。",
      "点击右上角头像或下方按钮可以随时返回首页。"
    ];
    let index = 0;

    greetBtn.addEventListener("click", () => {
      greetMsg.textContent = messages[index % messages.length];
      index += 1;
    });
  }

  // 2. 首页简易计算器交互
  const toggleCalcBtn = document.getElementById("toggleCalcBtn");
  const closeCalcBtn = document.getElementById("closeCalcBtn");
  const calcPanel = document.getElementById("calcPanel");
  const calcDisplay = document.getElementById("calcDisplay");

  if (toggleCalcBtn && calcPanel && calcDisplay) {
    const MAX_EXPR_LENGTH = 40;
    let expr = "";
    let justEvaluated = false;

    const updateDisplay = (text) => {
      calcDisplay.textContent = text || "0";
    };

    // 安全的表达式求值：手写递归下降解析，不使用 eval / Function
    const evaluateExpression = (raw) => {
      const input = String(raw || "").replace(/\s+/g, "");
      if (!input || !/^[0-9.+\-*/()]+$/.test(input)) return null;

      let pos = 0;
      const consume = (ch) => {
        if (input[pos] === ch) { pos += 1; return true; }
        return false;
      };

      const parsePrimary = () => {
        if (consume("(")) {
          const value = parseExpression();
          if (!consume(")")) throw new Error("missing )");
          return value;
        }
        const start = pos;
        let dotSeen = false;
        while (pos < input.length && /[0-9.]/.test(input[pos])) {
          if (input[pos] === ".") {
            if (dotSeen) throw new Error("bad number");
            dotSeen = true;
          }
          pos += 1;
        }
        if (start === pos) throw new Error("expected number");
        const value = Number(input.slice(start, pos));
        if (!Number.isFinite(value)) throw new Error("bad number");
        return value;
      };

      const parseFactor = () => {
        if (consume("+")) return parseFactor();
        if (consume("-")) return -parseFactor();
        return parsePrimary();
      };

      const parseTerm = () => {
        let value = parseFactor();
        for (;;) {
          if (consume("*")) {
            value *= parseFactor();
          } else if (consume("/")) {
            const divisor = parseFactor();
            if (divisor === 0) throw new Error("divide by zero");
            value /= divisor;
          } else {
            return value;
          }
        }
      };

      function parseExpression() {
        let value = parseTerm();
        for (;;) {
          if (consume("+")) value += parseTerm();
          else if (consume("-")) value -= parseTerm();
          else return value;
        }
      }

      try {
        const result = parseExpression();
        if (pos !== input.length || !Number.isFinite(result)) return null;
        return result;
      } catch {
        return null;
      }
    };

    const formatResult = (value) => {
      if (value === null) return "错误";
      if (Object.is(value, -0)) value = 0;
      const abs = Math.abs(value);
      if (abs !== 0 && (abs >= 1e12 || abs < 1e-8)) {
        return String(Number(value.toPrecision(8)));
      }
      return String(Number(value.toFixed(8)));
    };

    const setPanelOpen = (open) => {
      calcPanel.hidden = !open;
      toggleCalcBtn.setAttribute("aria-expanded", String(open));
    };

    const clearAll = () => {
      expr = "";
      justEvaluated = false;
      updateDisplay("0");
    };

    const backspace = () => {
      if (justEvaluated) {
        clearAll();
        return;
      }
      expr = expr.slice(0, -1);
      updateDisplay(expr || "0");
    };

    const applyPercent = () => {
      if (!expr) return;
      const value = evaluateExpression(expr);
      const text = formatResult(value === null ? null : value / 100);
      expr = text === "错误" ? "" : text;
      justEvaluated = text !== "错误";
      updateDisplay(text);
    };

    const applyEquals = () => {
      if (!expr) return;
      const text = formatResult(evaluateExpression(expr));
      expr = text === "错误" ? "" : text;
      justEvaluated = text !== "错误";
      updateDisplay(text);
    };

    const appendValue = (value) => {
      if (justEvaluated && /[0-9.]/.test(value)) {
        expr = "";
      }
      justEvaluated = false;
      if (expr.length >= MAX_EXPR_LENGTH) return;

      const last = expr.slice(-1);
      const isOperator = "+-*/".includes(value);

      if (isOperator) {
        if (!expr) {
          if (value !== "-") return;
        } else if ("+-*/".includes(last)) {
          expr = expr.slice(0, -1); // 连续运算符以最后一个为准
        } else if (last === ".") {
          expr += "0";
        }
      } else if (value === ".") {
        const currentNumber = expr.split(/[+\-*/()]/).pop() || "";
        if (currentNumber.includes(".")) return; // 同一个数字只能有一个小数点
        if (!expr || "+-*/(".includes(last)) expr += "0";
      }

      expr += value;
      updateDisplay(expr);
    };

    toggleCalcBtn.addEventListener("click", () => {
      setPanelOpen(calcPanel.hidden);
    });

    if (closeCalcBtn) {
      closeCalcBtn.addEventListener("click", () => setPanelOpen(false));
    }

    calcPanel.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;

      const { value, action } = btn.dataset;
      if (action === "clear") clearAll();
      else if (action === "backspace") backspace();
      else if (action === "percent") applyPercent();
      else if (action === "equals") applyEquals();
      else if (value) appendValue(value);
    });

    // 键盘操作：计算器展开时可用数字、运算符、回车、退格、Esc
    document.addEventListener("keydown", (e) => {
      if (calcPanel.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

      if (/^[0-9.+\-*/]$/.test(e.key)) {
        e.preventDefault();
        appendValue(e.key);
      } else if (e.key === "Enter" || e.key === "=") {
        e.preventDefault();
        applyEquals();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        backspace();
      } else if (e.key === "%") {
        e.preventDefault();
        applyPercent();
      } else if (e.key === "Escape") {
        setPanelOpen(false);
        toggleCalcBtn.focus();
      }
    });
  }
});
