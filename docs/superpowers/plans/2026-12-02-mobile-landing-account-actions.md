# Mobile Landing Account Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让移动端首页菜单中的“注册”和“游客浏览”显示为尺寸一致、文字居中且不换行的独立描边按钮。

**Architecture:** 保留现有首页导航 DOM 和点击行为，仅为游客入口增加专用 CSS 类，并让两个账号入口在移动断点共享尺寸、边框和对齐规则。桌面端继续使用当前横向导航布局。

**Tech Stack:** 原生 HTML 模板字符、CSS 媒体查询、Node.js 语法与测试脚本、浏览器响应式验证。

**Spec:** `docs/superpowers/specs/2026-12-02-mobile-landing-account-actions-design.md`

## Global Constraints

- 不改动登录、注册和游客浏览的 `data-action` 或业务逻辑。
- 不改动工作台导航。
- 桌面端首页导航排列保持不变。
- 移动端触控目标高度不小于 `44px`。
- 仅修改与这两个账号入口直接相关的标记和样式。

## Review Focus

- 320px 窄屏：“游客浏览”保持单行，由任务 1 的 320px 尺寸断言覆盖。
- 390px 常用手机：两按钮同宽同高且文字居中，由任务 1 的边界框测量覆盖。
- 菜单收起：导航区域不可见且不占高度，由任务 1 的收起状态断言覆盖。
- 桌面端：首页导航仍水平排列，由任务 1 的 1440px 快照检查覆盖。
- 键盘聚焦：两个入口保留现有按钮语义和可见聚焦反馈，由任务 1 的 Tab 顺序检查覆盖。

---

### Task 1: 统一移动端账号入口

**Files:**
- Modify: `app.js` 中 `landingHeader()` 的游客浏览按钮
- Modify: `layout.css` 中首页导航按钮和 `max-width:1040px` 规则
- Test: 使用浏览器自动化在 320px、390px 和 1440px 视口下测量并截图

**Interfaces:**
- Consumes: 现有 `data-action="account-register"` 和 `data-action="browse"` 点击委派。
- Produces: `landing-guest` CSS 类，只标识首页游客浏览入口。

- [ ] **Step 1: 记录修复前失败状态**

  在 320px 视口展开首页菜单，确认游客入口无独立边框或文字换行，并记录两个按钮的 `getBoundingClientRect()` 结果。

- [ ] **Step 2: 添加专用游客入口类**

  将 `app.js` 中游客按钮的类从 `text-button` 改为 `landing-guest`，保留 `data-action="browse"` 和按钮文案不变。

- [ ] **Step 3: 共用按钮基础样式**

  在 `layout.css` 中让 `.landing-guest` 加入 `.landing-register` 的基础按钮选择器，并为两者设置 `display:inline-flex`、双向居中、温灰描边和 `white-space:nowrap`。游客按钮不继承注册按钮的珊瑚色填充动画。

- [ ] **Step 4: 统一移动端尺寸**

  在 `max-width:1040px` 规则中让 `.landing-register` 和 `.landing-guest` 共享 `width:100%`、`min-height:44px`、居中文字和一致内边距。

- [ ] **Step 5: 运行响应式验证**

  在 320px 和 390px 视口展开菜单并断言：两个入口边界框宽高相同，高度 `>=44px`，`white-space` 为 `nowrap`，文字不换行。收起菜单后断言 `#primary-nav` 不可见且高度为 0。在 1440px 视口确认导航仍为水平排列，并用 Tab 键确认注册与游客入口均可聚焦。

- [ ] **Step 6: 运行项目检查**

  Run: `npm run check && npm test`

  Expected: 语法检查通过，现有测试全部通过。

- [ ] **Step 7: 提交修复**

  ```bash
  git add app.js layout.css
  git commit -m "fix: align mobile landing account actions"
  ```
