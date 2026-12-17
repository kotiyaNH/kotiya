const greetings = [
"你好呀，欢迎来到我的小站！",
"今天过得怎么样？",
"这是一个跑在 GitHub Pages 上的极简网页。",
"点右上角的头像随时可以跳转哦~"
];
​let index = 0;
const helloBtn = document.getElementById("hello-btn");
const greetingText = document.getElementById("greeting-text");
​if (helloBtn && greetingText) {
helloBtn.addEventListener("click", () => {
greetingText.textContent = greetings[index];
index = (index + 1) % greetings.length;
});
}
