# kotiya

Personal website structured with `about`, `css`, `images`, and `js` folders.
v6 adds a collapsible calculator widget on the home page.

## 修订说明

- 计算器改用手写表达式解析（不再使用 `Function` 求值），支持键盘输入
  （数字、运算符、回车、退格、Esc），并处理连续运算符、重复小数点、
  除以零等边界情况。
- 头像加载失败时自动回退到 `images/favicon.svg`，不再出现破图；
  同时补了 favicon、页面描述与主题色。
- 补齐键盘焦点样式、`aria-expanded` 状态与减少动态效果的适配。
