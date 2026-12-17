// 简单的页面交互逻辑
document.addEventListener("DOMContentLoaded", () => {
  const greetBtn = document.getElementById("greetBtn");
  const greetMsg = document.getElementById("greetMsg");

  if (greetBtn && greetMsg) {
    const messages = [
      "你好，欢迎来到我的小站！",
      "今天也是敲代码（或摸鱼）的好日子。",
      "点击右上角头像可以随时回到首页或查看关于页面。"
    ];
    let count = 0;

    greetBtn.addEventListener("click", () => {
      greetMsg.textContent = messages[count % messages.length];
      count++;
    });
  }
});
