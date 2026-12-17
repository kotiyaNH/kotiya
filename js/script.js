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
    let expr = "";
    let justEvaluated = false;

    const updateDisplay = (text) => {
      calcDisplay.textContent = text || "0";
    };

    const evaluateExpression = (raw) => {
      if (!raw || !/^[0-9.+\-*/()\s]+$/.test(raw)) {
        return "错误";
      }
      try {
        const result = Function(`"use strict"; return (${raw});`)();
        if (typeof result !== "number" || !Number.isFinite(result)) {
          return "错误";
        }
        return Number.isInteger(result) ? String(result) : String(Number(result.toFixed(8)));
      } catch {
        return "错误";
      }
    };

    toggleCalcBtn.addEventListener("click", () => {
      calcPanel.hidden = !calcPanel.hidden;
    });

    if (closeCalcBtn) {
      closeCalcBtn.addEventListener("click", () => {
        calcPanel.hidden = true;
      });
    }

    calcPanel.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;

      const value = btn.dataset.value;
      const action = btn.dataset.action;

      if (action === "clear") {
        expr = "";
        justEvaluated = false;
        updateDisplay("0");
        return;
      }

      if (action === "backspace") {
        if (justEvaluated) {
          expr = "";
          justEvaluated = false;
        } else {
          expr = expr.slice(0, -1);
        }
        updateDisplay(expr || "0");
        return;
      }

      if (action === "percent") {
        if (!expr) return;
        const val = evaluateExpression(`(${expr})/100`);
        expr = val === "错误" ? "" : val;
        justEvaluated = val !== "错误";
        updateDisplay(val);
        return;
      }

      if (action === "equals") {
        if (!expr) return;
        const val = evaluateExpression(expr);
        expr = val === "错误" ? "" : val;
        justEvaluated = val !== "错误";
        updateDisplay(val);
        return;
      }

      if (value) {
        if (justEvaluated && /[0-9.]/.test(value)) {
          expr = "";
          justEvaluated = false;
        } else {
          justEvaluated = false;
        }
        expr += value;
        updateDisplay(expr);
      }
    });
  }
});
