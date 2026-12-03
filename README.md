# 一键隐图 (VanishImg)

一键隐藏或还原网页内的**所有视觉媒体**——图片、视频、背景图,包括嵌套 / 跨域 iframe 内的内容。适用于专注阅读、节省流量、临时屏蔽图片等场景。

- **Manifest V3** Chrome 扩展,无需构建,直接加载源码即可使用
- 以 CSS `visibility: hidden` 为主,元素仍占据原布局位置,不破坏排版;页面用内联 `!important` 强制显示时由 JS 内联样式兜底;同时穿透 Shadow DOM 隐藏影子树内的媒体
- 支持**当前标签页** / **全局** 两种开关,以及每标签页「显示视频」豁免

## 功能特性

| 功能 | 说明 |
|------|------|
| 隐藏当前页面 | 仅隐藏当前标签页的图片视频,各标签页独立控制 |
| 全局隐藏 | 总开关:所有标签页强制隐藏,新打开的标签页默认隐藏,状态持久保存 |
| 显示视频 | 「隐藏当前页面」的子选项:隐藏时只藏图片、**保留视频** |
| 键盘快捷键 | `Alt+I`(macOS `Command+I`)一键切换当前标签页隐藏 / 还原 |
| iframe 支持 | 嵌套 iframe、跨域 iframe 内的媒体同样被隐藏 |
| Shadow DOM 支持 | 穿透 open shadow root,隐藏影子树内的图片 / 视频 / 背景图(如 MSN 等组件化站点) |
| 动态内容 | 懒加载、无限滚动、异步渲染等动态添加的媒体自动被覆盖 |
| 内联样式对抗 | 页面用内联 `visibility: visible !important` 强制显示媒体时(如百度百家号文章图)仍能隐藏,还原时恢复原始内联值 |

## 安装

### 从 GitHub Release 安装（普通用户）

1. 打开本仓库的 [Releases](../../../../releases) 页面,下载最新版本的 `vanishimg-x.y.z.zip`
2. 解压到一个**固定目录**(升级时换新目录,不要原地覆盖)
3. 打开 `chrome://extensions/`,右上角开启「开发者模式」
4. 点击「加载已解压的扩展程序」,选择刚才解压出的目录
5. 升级时:加载新目录后,再移除旧扩展

> Chrome 在 Windows / macOS 上不允许普通用户直接安装商店外的 `.crx`,所以自分发统一走「开发者模式 + 解压目录」这条路径。

### 从源码加载（开发用）

1. 打开 `chrome://extensions/`
2. 右上角开启「开发者模式」
3. 点击「加载已解压的扩展程序」,选择本目录(`VanishImg`)
4. 修改代码后,点击扩展卡片上的刷新按钮重新加载

## 使用

点击工具栏图标打开弹窗:

- **隐藏当前页面** — 控制当前标签页是否隐藏媒体
- **显示视频** — 勾选后,该标签页隐藏时仅隐藏图片,视频保持可见(每个标签页独立记忆,重启浏览器后重置)
- **全局隐藏** — 开启后所有标签页强制隐藏,新标签页默认隐藏

### 快捷键

- 默认 `Alt+I`(macOS `Command+I`),切换**当前标签页**的隐藏 / 还原
- 快捷键的隐藏行为遵循「显示视频」设置
- 快捷键有时会因与浏览器 / 输入法冲突而未被自动绑定(快捷键页面显示为空),需手动设置一次:
  1. 地址栏输入 `chrome://extensions/shortcuts` 并回车
  2. 找到本扩展「切换当前标签页的隐藏/还原」一项
  3. 点击右侧输入框,按下想要的组合键(建议 `Alt+Shift` 或 `Ctrl+Shift` 组合,绑定更可靠)

### 组合效果

- 图片是否隐藏 = `全局隐藏` 或 `隐藏当前页面`
- 视频是否隐藏 = (`全局隐藏` 或 `隐藏当前页面`) **且** 未勾选「显示视频」

即:「显示视频」是该标签页的硬性豁免——只要勾选,该页视频在任何隐藏状态下都保持可见。

## 工作原理

隐藏通过 CSS 类实现:向 `<html>` 添加两个类,由注入的 `<style>` 规则生效。

- `__ext_auto_hide_img__`:隐藏 `<img>`、`<picture>`、`<svg>`、`<canvas>`、`<input type="image">`、`<embed>`、`<object>`,并清除所有后代(含 `::before` / `::after` 伪元素)的 `background-image`
- `__ext_auto_hide_video__`:隐藏 `<video>`、`[poster]`

内联 `<style>` 注入可绕过严格站点的 CSP;CSS 规则天然覆盖动态添加的元素。

### 内联 `!important` 对抗

有些站点会把媒体「钉」成可见,例如百度百家号会给文章图片写入:

```html
<img style="visibility: visible !important; width: 516px !important">
```

内联 `!important` 的优先级高于任何作者样式表(包括本扩展注入的 `!important` 规则),纯 CSS 无法覆盖。因此 `content.js` 在隐藏时会把同样的 `visibility: hidden !important` 直接写进元素的内联样式,并用 `MutationObserver` 监视 `style` 属性:页面一旦改回 `visible`,立即重新压回隐藏。隐藏期间页面若改写了内联值,会以页面最新的值为准记录;还原时写回该值,且不会留下空的 `style=""` 属性。该机制同样作用于 open shadow root 内的媒体。

> 已知限制:内联样式对抗只覆盖 `visibility`。若页面用内联 `background-image: url(...) !important` 钉住背景图,样式表中的 `background-image: none !important` 仍会输给内联声明,这类背景图无法隐藏(普通内联背景图不受影响)。

### Shadow DOM

CSS 选择器无法跨越 shadow 边界,所以组件化站点(如 MSN)里渲染在影子树内的媒体,靠 `<html>` 类规则是够不到的。`content.js` 会额外:

1. 递归发现所有 **open** shadow root,向每个影子树内注入一段作用域限定的隐藏 `<style>`(不含 `<html>` 类,靠「位于影子树内部」定位);
2. 三层发现机制保证动态内容不漏:
   - **触发隐藏时立即全量扫描**——兜底「已渲染但被漏登记」的媒体;
   - **MutationObserver** 实时捕获新增节点 / 影子树;
   - **1.2 秒周期巡逻** 兜底「异步 `attachShadow`」——因为 `attachShadow()` 不产生可观察的 DOM 变更,观察器看不到,只能靠周期重扫。

> 已知限制:`mode: 'closed'` 的 shadow root 从外部无法访问(`el.shadowRoot` 为 `null`),其中的媒体无法隐藏;这是浏览器安全设计,非本扩展缺陷。

### 状态存储

| 键 | 存储 | 含义 |
|---|---|---|
| `global_hide` | sync | 全局隐藏(持久保存) |
| `tab_N_hide` | session | 标签页 N 的隐藏开关 |
| `tab_N_show_video` | session | 标签页 N 是否显示视频(重启后重置) |

### 双通道通信

隐藏状态通过两条通道同时下发,确保可靠、及时:

```
Popup ──sendMessage──▶ Background (Service Worker)
                          │
                          ├─ 通道1: chrome.storage.session 变更事件
                          │        └─ 内容脚本 storage.onChanged 监听
                          │          (可覆盖跨域 iframe)
                          │
                          └─ 通道2: chrome.tabs.sendMessage 逐帧直发
                                   └─ 内容脚本 runtime.onMessage 监听
                                     (更快、时序更稳)
```

> 通道 1 依赖 `background.js` 顶部的 `chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' })`,否则内容脚本读不到 session 存储。

## 项目结构

| 文件 | 作用 |
|------|------|
| `manifest.json` | MV3 配置:权限、`all_frames`、快捷键注册 |
| `content.js` | 主逻辑:注入 CSS、切换 `<html>` 类、穿透 Shadow DOM、双通道监听 |
| `background.js` | Service Worker:管理每标签页 / 全局状态,广播切换 |
| `popup.html` / `popup.js` | 弹窗 UI:三个开关 + 快捷键提示 |
| `content.css` | 隐藏 CSS 的参考副本(**需与 content.js 内模板保持同步**) |
| `help.html` | 使用说明页 |
| `icons/` | 16 / 32 / 36 / 48 / 64 / 128 图标 |

## 开发说明

- **无构建步骤**:直接改源码、刷新扩展即可
- **CSS 副本需同步**:`content.js` 内的 CSS 模板字符串(含 Shadow DOM 规则 `shadowHideCSS()`)与 `content.css`,修改隐藏规则时必须两处一起改
- 隐藏使用 `visibility: hidden`,**媒体仍会被浏览器加载**,只是视觉上不可见;这是设计取舍(布局不塌陷)

## 发布与 CI

- **持续集成**:向 `main` 推送或提 PR 时,`.github/workflows/ci.yml` 校验 `manifest.json`、JS 语法、图标完整性,并产出 zip 构建产物
- **发版**:先同步 `manifest.json` 的 `version`,再打 tag 并推送,例如 `git tag v1.1.2 && git push origin v1.1.2`。`.github/workflows/release.yml` 会校验 tag 与版本一致,自动创建 GitHub Release 并上传 zip 与 SHA256
- **Changelog**:发版时由 `git-cliff` 按 `cliff.toml` 从 Conventional Commits 生成结构化 Release Notes(仅列 feat/fix/perf/revert 等用户可见变更,跳过 docs/chore 等内部工作),作为 Release 正文。与 ActiveXWebMark 项目配置保持一致
- **商店状态**:目前未上架 Chrome Web Store(开发者账号需一次性 $5 注册费)。免费备选:Microsoft Edge Add-ons 可复用同一份 zip;Firefox Add-ons 免费,但需少量 manifest 适配。上架前请确认 `privacy.html` 中的权限说明与商店填写的数据收集项一致

## 隐私

[privacy.html](privacy.html) 说明了本扩展的数据存储与权限用途:不收集数据、不发起网络请求。启用 GitHub Pages 后可直接作为商店提交时填写的隐私政策 URL。

## 版本历史

- **1.1.1** — 修复页面用内联 `visibility: visible !important` 强制显示媒体(如百度百家号文章图)时无法隐藏的问题;内联值与 `style` 属性变更均被接管,还原时恢复原始值
- **1.1.0** — 新增「显示视频」(仅隐藏图片)、快捷键 `Alt+I` 快速切换
- **1.0.0** — 初始版本:一键隐藏 / 显示网页图片视频
