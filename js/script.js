document.addEventListener("DOMContentLoaded", () => {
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
});
