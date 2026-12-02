# 按钮视觉约定

同用途、同优先级的操作使用同一种按钮。按钮颜色和描边表达优先级，不将所有交互元素改成同样的外框。

| 用途 | 样式 | 示例 |
| --- | --- | --- |
| 当前区域的主要操作 | 深珊瑚橙底、白字 | 保存需求、生成推荐、提交表单 |
| 普通操作 | 米白底、暖灰描边、深褐文字 | 邀请、查看、管理、返回 |
| 危险操作 | 浅红底、红褐描边和文字 | 删除、退出、取消活动 |
| 辅助信息链接 | 无外框、有下划线和焦点提示 | 页脚“关于这本手账” |
| 图标操作 | 44px 圆形描边按钮 | 关闭弹窗、切换月份 |

常规按钮高度至少 44px，组内字号、内边距、圆角和间距一致。导航、页签、日期格、整张可点击卡片和图片轮播保持其特有结构。轮播手机端依照用户要求隐藏左右箭头，使用滑动。

共享规则位于 `buttons.css`，在既有布局之后加载。禁用状态使用中性灰底和灰褐文字；键盘焦点使用 2px 深色外框。

参考（2026-12-02 查阅）：

- [Microsoft Fluent 2 Button](https://fluent2.microsoft.design/components/web/react/core/button/usage/)：层级、同优先级操作、文字对比度。
- [IBM Carbon Button](https://www.carbondesignsystem.com/building-blocks/core/components/button/guidelines)：按钮变体的一致用途与组内尺寸。
- [WCAG 2.2 Target Size Enhanced](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)：44×44 CSS 像素是增强级目标，不将其表述为所有界面的 AA 要求。
- [WCAG Contrast Minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)：常规文字对比度至少 4.5:1。
