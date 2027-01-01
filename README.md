<p align="center">
  <img src="https://jktantan.github.io/vue-lite-layer/img/logo.svg" alt="Vue Lite Layer logo" width="120" />
</p>

<h1 align="center">Vue Lite Layer</h1>

<p align="center">
  轻量、灵活的 Vue 3 弹层（Modal / Layer）组件库，以服务式调用为核心。
  <br />
  A lightweight, flexible Vue 3 modal / layer library built around a service-style API.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/vue-lite-layer"><img src="https://img.shields.io/npm/v/vue-lite-layer?logo=npm" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/vue-lite-layer"><img src="https://img.shields.io/npm/dm/vue-lite-layer?logo=npm" alt="npm downloads" /></a>
  <a href="https://github.com/jktantan/vue-lite-layer/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="license" /></a>
  <a href="https://jktantan.github.io/vue-lite-layer/"><img src="https://img.shields.io/badge/docs-GitHub%20Pages-42b883" alt="documentation" /></a>
</p>

<p align="center">
  <a href="#中文">中文</a> ·
  <a href="#english">English</a> ·
  <a href="https://jktantan.github.io/vue-lite-layer/">在线文档</a> ·
  <a href="https://jktantan.github.io/vue-lite-layer/demo/">在线演示</a> ·
  <a href="https://github.com/jktantan/vue-lite-layer">GitHub</a>
</p>

---

## 中文

一个轻量、灵活的 Vue 3 弹层（Modal / Layer）组件库，以服务式调用为核心，支持拖拽、最大化/还原、多弹层 z-index 管理、唯一分组等功能。

### 特性

- **服务式调用** — 通过 `useLiteLayer().openLayer()` 在任意组件中打开弹层，无需在模板中预先声明
- **Vue 组件作为内容** — 弹层内容支持 Vue 组件、HTML 元素或纯文本
- **拖拽移动** — 通过标题栏拖拽移动弹层窗口，自动限制在容器边界内
- **最大化 / 最小化 / 还原** — 内置最大化、最小化到停靠栏与还原，支持双击标题栏切换
- **多弹层管理** — 自动分配 z-index，点击窗口自动置顶
- **唯一分组** — `uniqueGroup` 防止同组弹层重复打开
- **遮罩层配置** — 支持有/无遮罩，点击遮罩关闭或不关闭
- **自定义 Footer** — 底部按钮区支持默认/隐藏/自定义组件三种模式
- **Loading 状态** — 弹层内容组件可控制加载遮罩的显示和隐藏
- **异步内容重试** — `defineAsyncComponent` 加载失败时提供可配置的错误提示与重试入口
- **关闭控制** — 支持 `beforeClose` 异步拦截、关闭原因和完整生命周期回调
- **可访问性** — 自动聚焦、Tab 焦点锁定、Esc 关闭和关闭后焦点恢复
- **实例能力** — 通过 `update()` 动态更新配置，或等待 `closed` Promise 获取关闭结果
- **滚动锁定** — body 遮罩弹层自动锁定页面滚动，多个弹层安全叠加
- **事件通信** — Footer → Container → 调用方的完整事件链路
- **国际化** — 内置中文/英文，支持自定义语言包
- **主题系统** — 支持 light/dark/auto、语义色、尺寸预设和自定义命名主题，所有样式通过 `--lite-layer-*` 变量开放覆盖
- **Nuxt 支持** — 提供 Nuxt 模块，自动注册插件和 composables
- **Teleport** — 支持挂载到 `body` 或任意 DOM 容器；HTMLElement 目标在实例上通过稳定的 `teleportKey` 标识
- **TypeScript** — 完整的类型定义

### 环境要求

- Vue `>= 3.3`
- Nuxt `>= 3`（含 Nuxt 4；仅在使用 `vue-lite-layer/nuxt` 时需要）
- Node.js `>= 18`（构建与 SSR 环境）

### 安装

```bash
npm install vue-lite-layer
# 或
pnpm add vue-lite-layer
# 或
yarn add vue-lite-layer
```

包以 ESM 作为主入口（`import`），同时提供 UMD 构建用于 CDN 直连；Node 端请使用 ESM。

### 快速开始

在应用入口注册插件并引入样式：

```typescript
// main.ts
import { createApp } from 'vue'
import App from './App.vue'
import VueLiteLayer from 'vue-lite-layer'
import 'vue-lite-layer/style.css'

const app = createApp(App)
app.use(VueLiteLayer)
app.mount('#app')
```

在任意组件中打开弹层：

```vue
<script setup lang="ts">
import { useLiteLayer } from 'vue-lite-layer'

const { openLayer } = useLiteLayer()

const open = () => {
  openLayer({
    title: '你好，世界',
    textContent: '这是一个弹层内容。',
    size: { width: '400px', height: '300px' }
  })
}
</script>

<template>
  <button @click="open">打开弹层</button>
</template>
```

通过 `useLiteLayer()` 调用时，会自动继承当前应用上下文和组件级 `provide`，通常不需要手动传 `appContext`。

### CDN 使用

通过 `<script>` 直接引入时，UMD 构建暴露的全局变量为 `window['vue-lite-layer']`：

```html
<link rel="stylesheet" href="https://unpkg.com/vue-lite-layer@1/dist/vue-lite-layer.css" />
<script src="https://unpkg.com/vue@3/dist/vue.global.prod.js"></script>
<script src="https://unpkg.com/vue-lite-layer@1"></script>
<script>
  const app = Vue.createApp({ /* ... */ })
  app.use(window['vue-lite-layer'].default)
  app.mount('#app')
</script>
```

### 使用 Vue 组件作为内容

```vue
<!-- MyForm.vue -->
<script setup lang="ts">
import { useLayerEvent } from 'vue-lite-layer'

const { onOk, resolveOk, close } = useLayerEvent()

onOk(() => {
  resolveOk({ name: '张三' })
  close()
})
</script>
```

```typescript
import MyForm from './MyForm.vue'

openLayer({
  title: '编辑用户',
  content: MyForm,
  onOk: (message) => {
    console.log('表单数据:', message)
  }
})
```

### 配置速查

以下是 NPM 使用时最常用的配置；完整类型和全部选项见 [API 文档](https://jktantan.github.io/vue-lite-layer/api/config)。

| 配置 | 默认值 | 用途 |
| --- | --- | --- |
| `title` | `''` | 窗口标题 |
| `content` / `textContent` | — | Vue 组件 / trusted HTML / 安全文本内容 |
| `props` | `null` | 传给内容组件的 props |
| `footer` | `true` | `true` 默认按钮、`false` 隐藏、组件为自定义 Footer |
| `shade` / `shadeClose` | `true` / `true` | 遮罩及点击遮罩关闭行为 |
| `size` | `300px × 400px` | 窗口尺寸 |
| `max` / `min` | `true` / `false` | 是否允许最大化 / 最小化到停靠栏 |
| `teleport` | `'body'` | 挂载目标，支持选择器或 HTMLElement |
| `uniqueGroup` | — | 同组仅允许一个 Layer |
| `closeOnEsc` | `true` | 是否允许 `Esc` 请求关闭 |
| `closeOnOk` | `false` | 默认确认按钮是否自动关闭 |
| `theme` | —（浅色） | 主题名或配置：`mode`/`size`/`colors`/`vars` |

`content` 的字符串默认按 HTML 渲染，仅可传可信内容。用户输入请使用 `textContent` 或 `contentType: 'text'`。

### 主题与样式定制

所有视觉样式都通过 `--lite-layer-*` CSS 变量暴露，支持 Element Plus 风格的浅色/深色、语义色和尺寸预设：

```ts
app.use(VueLiteLayer, {
  theme: {
    mode: 'auto',
    size: 'default',
    colors: { primary: '#7c3aed' }
  }
})
```

也可以为单个弹层传入 `theme`，或注册命名主题后用纯 CSS 扩展：

```css
.lite-layer[data-lite-layer-theme='brand'] {
  --lite-layer-color-primary: #0ea5e9;
  --lite-layer-bg-color-overlay: #f8fafc;
}
```

```ts
openLayer({ theme: 'brand', title: '品牌主题', textContent: '...' })
```

包同时暴露 `vue-lite-layer/theme`、`vue-lite-layer/scss`、预构建的 `vue-lite-layer/theme.css` 和 SCSS 变量，可在构建期生成静态主题。完整令牌与用法见[主题文档](https://jktantan.github.io/vue-lite-layer/advanced/theme)，也可以直接打开[在线主题 Demo](https://jktantan.github.io/vue-lite-layer/advanced/theme#在线体验) 切换模式、主色和尺寸。

### 关闭控制与实例结果

所有关闭入口（标题栏、遮罩、Esc、Footer、`instance.close()`）都会经过 `beforeClose`。默认 Footer 只发送确认/取消事件；内容组件完成校验或保存后必须自行调用 `close()`。简单确认框可设置 `closeOnOk: true`。

`beforeClose` 可以是异步函数。同一 Layer 在守卫等待期间收到多次关闭请求时，后续请求会合并为**最近一次**的关闭意图并按顺序经过守卫，避免并发抢占；任意一次守卫通过都会触发离场动画。

```ts
const instance = openLayer({
  title: '编辑资料',
  closeOnOk: true,
  beforeClose: async ({ reason }) =>
    reason !== 'shade' || window.confirm('确定放弃未保存修改吗？')
})

instance?.update({ title: '编辑资料（未保存）' })
instance?.maximize()

const result = await instance?.closed
console.log(result?.action, result?.reason)
// result: { action: 'close' | 'ok' | 'cancel', reason, data? }
```

实例还提供 `bringToTop()`、`maximize()`、`minimize()`、`restore()` 和 `update()`。`id`、`uniqueGroup` 与 `teleport` 在打开后不可修改。

### 确认、取消与自定义按钮

默认 Footer 点击确认/取消只发送事件，**不会直接关闭 Layer**。内容组件校验、保存成功后，必须显式调用 `close()`：

```vue
<!-- UserForm.vue -->
<script setup lang="ts">
import { useLayerEvent } from 'vue-lite-layer'

const { onOk, onCancel, resolveOk, close } = useLayerEvent()

onOk(async () => {
  const data = await saveUserForm()
  resolveOk(data) // 触发 openLayer 的 onOk
  close()         // 只有这里才关闭 Layer
})

onCancel(() => {
  // 可在此提示未保存内容；确认后再 close()
  close()
})
</script>
```

如需任意数量的业务按钮，传入自定义 Footer 组件并使用 `emitCommand()`：

```vue
<!-- UserFooter.vue -->
<script setup lang="ts">
import { useLayerEvent } from 'vue-lite-layer'

const { emitCommand, close } = useLayerEvent()

const saveDraft = () => emitCommand('save-draft') // 保持打开
const submit = async () => {
  await submitForm()
  close() // 提交成功才关闭
}
</script>

<template>
  <button @click="saveDraft">保存草稿</button>
  <button @click="submit">提交</button>
</template>
```

调用端用 `onCommand(command, data)` 接收自定义命令。简单确认框才建议使用 `closeOnOk: true`。

### 异步内容

```ts
import { defineAsyncComponent } from 'vue'

const AsyncEditor = defineAsyncComponent(() => import('./Editor.vue'))

openLayer({
  content: AsyncEditor,
  asyncContent: {
    loadingText: '正在加载编辑器…',
    errorText: '编辑器加载失败',
    retryText: '重新加载',
    timeout: 10_000,
    maxRetries: 3,
    retryDelay: 500,
    onError: console.error
  }
})
```

异步组件支持加载、超时、失败重试。同一错误的 `onError` 回调只会触发一次（避免 timeout 路径与同步渲染错误重复触发），渲染错误会继续向上传播给祖先 `errorCaptured` 与 app-level `errorHandler`，不会被吞掉。

### 可访问性与滚动锁定

Layer 默认自动聚焦、锁定 Tab 焦点、支持 Esc 关闭，并在关闭顶层 Layer 后恢复原焦点。焦点锁定会跳过被 CSS 或 ARIA 隐藏的元素（`display: none`、`visibility: hidden`、`aria-hidden="true"`、祖先链上的隐藏状态等），避免 Tab 顺序错乱。

带遮罩且 Teleport 到 body 时，会自动锁定页面滚动；多个 Layer 同时打开时会安全恢复，SSR 与缺少 `document.body` 的宿主下不会抛错。

### Nuxt 集成

```typescript
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['vue-lite-layer/nuxt'],
  vueLiteLayer: {
    shade: true,
    location: 'CC', // 字符串字面量，等价于 PositionPreset.CENTER_CENTER
    theme: { mode: 'auto' }
  }
})
```

Nuxt 模块会自动注册客户端插件、注入样式，并自动导入 `useLiteLayer` 与 `useLayerEvent`。`vueLiteLayer` 的配置类型会在 `nuxi prepare` 后生成；自动导入 composable 的类型来自包内声明文件，无需额外配置。

需要自己控制样式加载顺序（例如在库样式之后加载主题适配层）时，设置 `vueLiteLayer: { css: false }`，并在 `nuxt.config.ts` 的 `css` 中手动登记 `vue-lite-layer/style.css`。

### 第三方 UI 组件（Element Plus）

- 通过 `useLiteLayer().openLayer()` 打开时，Layer 会自动继承调用组件所在树的 `provide`；因此位于祖先 `<ElConfigProvider :locale="...">` 的调用点，Layer 内的 Element Plus 组件会默认使用同一份 locale，并跟随其响应式变化。
- 无需为 lite-layer 单独传入 Element Plus 的语言配置。
- 直接调用 `$layer.open()` 时只能继承传入 `appContext` 的应用级 `provide`；若语言配置来自组件级 `ElConfigProvider`，请在该组件树内改用 `useLiteLayer().openLayer()`。
- 如业务代码单独设置了 Day.js 的全局语言，仍应自行同步 `dayjs.locale(...)`。

```vue
<script setup lang="ts">
import { ElConfigProvider, ElDatePicker } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
</script>

<template>
  <ElConfigProvider :locale="zhCn">
    <ElDatePicker type="date" placeholder="请选择日期" />
  </ElConfigProvider>
</template>
```

### 文档与示例

- 在线文档：<https://jktantan.github.io/vue-lite-layer/>
- 在线演示：<https://jktantan.github.io/vue-lite-layer/demo/>
- API 参考：<https://jktantan.github.io/vue-lite-layer/api/config>
- English Docs: <https://jktantan.github.io/vue-lite-layer/en/>
- 仓库文档目录：<https://github.com/jktantan/vue-lite-layer/tree/main/docs>

### 贡献

欢迎通过 [GitHub Issues](https://github.com/jktantan/vue-lite-layer/issues) 反馈问题，或提交 Pull Request。

```bash
pnpm install
pnpm dev        # 本地演示
pnpm test       # 单元测试与类型检查
pnpm lib:build  # 构建发布产物
```

#### 发布流程

- `dev` 用于日常开发与集成，不发布到 npm；请勿从 `dev` 或其他分支发布。
- 发布前在 `dev` 上更新 `package.json` 的 `version` 并运行 `pnpm test` 验证，验证通过后再将 `dev` 合入 `main`。
- 只有在该 `main` 对应提交上创建并发布**非预发布**的 GitHub Release（标签为 `vX.Y.Z`，例如 `v1.3.4`）才会触发 npmjs 发布；预发布 Release 会被跳过，标签不是 `vX.Y.Z`、与 `package.json` 版本不一致或提交不属于 `main` 时均不会发布。工作流 `.github/workflows/publish-npm.yml` 校验通过后会运行测试并发布 `vue-lite-layer`。
- 发布前需在仓库的 Settings → Secrets and variables → Actions 中配置具有 npm 发布权限的 `NPM_TOKEN` secret；工作流仅通过它注入 `NODE_AUTH_TOKEN`，不会写死或输出令牌。

### 许可证

[Apache-2.0](https://github.com/jktantan/vue-lite-layer/blob/main/LICENSE)

---

## English

A lightweight, flexible Vue 3 modal / layer library built around a service-style API, with draggable windows, maximize/restore, multi-layer z-index management, unique grouping, and more.

### Features

- **Service-style API** — Open layers from any component via `useLiteLayer().openLayer()`, no template declaration needed
- **Vue Component as Content** — Layer content supports Vue components, HTML elements, or plain text
- **Draggable** — Drag layer windows via the title bar, automatically constrained within container boundaries
- **Maximize / Minimize / Restore** — Built-in maximize, minimize-to-dock, and restore, with double-click title bar toggle
- **Multi-layer Management** — Automatic z-index allocation, click to bring window to top
- **Unique Group** — `uniqueGroup` prevents duplicate layers in the same group
- **Shade Configuration** — Support for shade on/off, click-to-close or not
- **Custom Footer** — Footer supports default/hidden/custom component modes
- **Loading State** — Layer content components can control loading overlay visibility
- **Async Content Retry** — Configurable error state and retry UI for failed `defineAsyncComponent` loads
- **Close Control** — Async `beforeClose` guard, close reasons, and lifecycle callbacks
- **Accessibility** — Auto-focus, Tab focus trapping, Escape closing, and focus restoration
- **Instance Controls** — Update options with `update()` or await `closed` for the final result
- **Scroll Lock** — Shaded body layers safely lock page scrolling, including stacked layers
- **Event Communication** — Complete event chain from Footer → Container → Caller
- **i18n** — Built-in Chinese/English, supports custom language packs
- **Theming** — Light/dark/auto modes, semantic colors, size presets, named custom themes, and all styles exposed as `--lite-layer-*` CSS variables
- **Nuxt Support** — Nuxt module for automatic plugin and composable registration
- **Teleport** — Mount to `body` or any DOM container; HTMLElement targets are identified on the instance via the stable `teleportKey`
- **TypeScript** — Full type definitions

### Requirements

- Vue `>= 3.3`
- Nuxt `>= 3` (including Nuxt 4; only when using `vue-lite-layer/nuxt`)
- Node.js `>= 18` (build and SSR environments)

### Installation

```bash
npm install vue-lite-layer
# or
pnpm add vue-lite-layer
# or
yarn add vue-lite-layer
```

The package is ESM-first (`import`) and also ships a UMD build for CDN usage. Use ESM in Node.js.

### Quick Start

Register the plugin and import the styles in your application entry:

```typescript
// main.ts
import { createApp } from 'vue'
import App from './App.vue'
import VueLiteLayer from 'vue-lite-layer'
import 'vue-lite-layer/style.css'

const app = createApp(App)
app.use(VueLiteLayer)
app.mount('#app')
```

Open a layer from any component:

```vue
<script setup lang="ts">
import { useLiteLayer } from 'vue-lite-layer'

const { openLayer } = useLiteLayer()

const open = () => {
  openLayer({
    title: 'Hello World',
    textContent: 'This is a layer content.',
    size: { width: '400px', height: '300px' }
  })
}
</script>

<template>
  <button @click="open">Open layer</button>
</template>
```

When called through `useLiteLayer()` in a component, the current app context and component-scoped provides are inherited automatically. You normally do not need to pass `appContext` manually.

### CDN Usage

When loaded via `<script>`, the UMD build exposes the global `window['vue-lite-layer']`:

```html
<link rel="stylesheet" href="https://unpkg.com/vue-lite-layer@1/dist/vue-lite-layer.css" />
<script src="https://unpkg.com/vue@3/dist/vue.global.prod.js"></script>
<script src="https://unpkg.com/vue-lite-layer@1"></script>
<script>
  const app = Vue.createApp({ /* ... */ })
  app.use(window['vue-lite-layer'].default)
  app.mount('#app')
</script>
```

### Using Vue Components as Content

```vue
<!-- MyForm.vue -->
<script setup lang="ts">
import { useLayerEvent } from 'vue-lite-layer'

const { onOk, resolveOk, close } = useLayerEvent()

onOk(() => {
  resolveOk({ name: 'John' })
  close()
})
</script>
```

```typescript
import MyForm from './MyForm.vue'

openLayer({
  title: 'Edit User',
  content: MyForm,
  onOk: (message) => {
    console.log('Form data:', message)
  }
})
```

### Essential Configuration

These are the options most NPM users need. See the [full API reference](https://jktantan.github.io/vue-lite-layer/en/api/config) for all types and options.

| Option | Default | Purpose |
| --- | --- | --- |
| `title` | `''` | Window title |
| `content` / `textContent` | — | Vue component / trusted HTML / safe text |
| `props` | `null` | Props passed to the content component |
| `footer` | `true` | `true` default footer, `false` hidden, or a custom Footer component |
| `shade` / `shadeClose` | `true` / `true` | Overlay and click-to-close behavior |
| `size` | `300px × 400px` | Window dimensions |
| `max` / `min` | `true` / `false` | Whether maximize / minimize-to-dock is allowed |
| `teleport` | `'body'` | Mount target: selector or HTMLElement |
| `uniqueGroup` | — | Limits a group to one open Layer |
| `closeOnEsc` | `true` | Whether Escape requests closing |
| `closeOnOk` | `false` | Whether the default OK button closes automatically |
| `theme` | — (light) | Theme name or config: `mode`/`size`/`colors`/`vars` |

String `content` is rendered as HTML and must be trusted. Use `textContent` or `contentType: 'text'` for user input.

### Theme & Styling

Every visual value is exposed as a `--lite-layer-*` CSS variable, with Element Plus-style light/dark palettes, semantic colors and size presets:

```ts
app.use(VueLiteLayer, {
  theme: {
    mode: 'auto',
    size: 'default',
    colors: { primary: '#7c3aed' }
  }
})
```

Pass `theme` per layer, or register a named theme and extend it with plain CSS:

```css
.lite-layer[data-lite-layer-theme='brand'] {
  --lite-layer-color-primary: #0ea5e9;
  --lite-layer-bg-color-overlay: #f8fafc;
}
```

```ts
openLayer({ theme: 'brand', title: 'Brand theme', textContent: '...' })
```

The package also exposes `vue-lite-layer/theme`, `vue-lite-layer/scss`, a prebuilt `vue-lite-layer/theme.css`, and SCSS variables for build-time themes. See the [theme guide](https://jktantan.github.io/vue-lite-layer/en/advanced/theme) for all tokens, or open the [live theme playground](https://jktantan.github.io/vue-lite-layer/en/advanced/theme#live-playground) to switch mode, color and size.

### Close Control and Instance Results

Every close path (header, shade, Escape, footer, `instance.close()`) passes through `beforeClose`. The default footer only emits OK/Cancel events; content must call `close()` after validation or saving. Use `closeOnOk: true` for simple confirmations.

`beforeClose` may be asynchronous. While the guard is awaiting, additional close requests on the same Layer are coalesced into the **most recent** intent and processed serially through the guard, so concurrent clicks cannot race ahead. The first guard that passes starts the leave animation.

```ts
const instance = openLayer({
  title: 'Edit profile',
  closeOnOk: true,
  beforeClose: async ({ reason }) =>
    reason !== 'shade' || window.confirm('Discard unsaved changes?')
})

instance?.update({ title: 'Edit profile (unsaved)' })
instance?.maximize()

const result = await instance?.closed
console.log(result?.action, result?.reason)
// result: { action: 'close' | 'ok' | 'cancel', reason, data? }
```

Instances also expose `bringToTop()`, `maximize()`, `minimize()`, `restore()`, and `update()`. `id`, `uniqueGroup`, and `teleport` cannot be changed after opening.

### OK, Cancel, and Custom Buttons

The default footer only emits OK/Cancel events; it **does not close the Layer directly**. Content must call `close()` after validation or saving succeeds:

```vue
<!-- UserForm.vue -->
<script setup lang="ts">
import { useLayerEvent } from 'vue-lite-layer'

const { onOk, onCancel, resolveOk, close } = useLayerEvent()

onOk(async () => {
  const data = await saveUserForm()
  resolveOk(data) // triggers openLayer's onOk
  close()         // only this closes the Layer
})

onCancel(() => {
  // Optionally warn about unsaved changes before closing
  close()
})
</script>
```

For any number of business-specific buttons, supply a custom Footer component and use `emitCommand()`:

```vue
<!-- UserFooter.vue -->
<script setup lang="ts">
import { useLayerEvent } from 'vue-lite-layer'

const { emitCommand, close } = useLayerEvent()

const saveDraft = () => emitCommand('save-draft') // Keep the Layer open
const submit = async () => {
  await submitForm()
  close()
}
</script>

<template>
  <button @click="saveDraft">Save draft</button>
  <button @click="submit">Submit</button>
</template>
```

Receive custom commands with `onCommand(command, data)`. Use `closeOnOk: true` only for simple confirmations.

### Async Content

```ts
import { defineAsyncComponent } from 'vue'

const AsyncEditor = defineAsyncComponent(() => import('./Editor.vue'))

openLayer({
  content: AsyncEditor,
  asyncContent: {
    loadingText: 'Loading editor…',
    errorText: 'Editor failed to load',
    retryText: 'Retry',
    timeout: 10_000,
    maxRetries: 3,
    retryDelay: 500,
    onError: console.error
  }
})
```

Async components support loading, timeout, failure, and retry. The same error fires `onError` only once — duplicates between the timeout path and the synchronous render-error path are deduped — and render errors continue to propagate to ancestor `errorCaptured` hooks and the app-level `errorHandler` rather than being swallowed.

### Accessibility and Scroll Lock

Layers auto-focus, trap Tab focus, support Escape closing, and restore focus after the active top Layer closes. Focus trapping skips elements hidden by CSS or ARIA (`display: none`, `visibility: hidden`, `aria-hidden="true"`, hidden ancestors, etc.) so the Tab order never lands on an unreachable control.

Shaded Layers teleported to body lock page scrolling safely, including stacked Layers, and do not throw under SSR or hosts that lack `document.body`.

### Nuxt Integration

```typescript
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['vue-lite-layer/nuxt'],
  vueLiteLayer: {
    shade: true,
    location: 'CC', // String literal, equivalent to PositionPreset.CENTER_CENTER
    theme: { mode: 'auto' }
  }
})
```

The Nuxt module registers the client plugin, injects the stylesheet, and auto-imports `useLiteLayer` and `useLayerEvent`. The `vueLiteLayer` configuration type is generated after `nuxi prepare`; auto-import types come from the declaration files in the package, with no extra configuration required.

To control stylesheet order (for example, to load a theme adapter after the library styles), set `vueLiteLayer: { css: false }` and register `vue-lite-layer/style.css` manually in `nuxt.config.ts`.

### Third-party UI Components (Element Plus)

- When opened through `useLiteLayer().openLayer()`, a Layer inherits the caller component tree's `provide` values. Element Plus components therefore use, and react to changes in, an ancestor `<ElConfigProvider :locale="...">` by default.
- No separate Element Plus locale needs to be configured for lite-layer.
- Direct `$layer.open()` calls only inherit application-level provides from the supplied `appContext`. For a component-scoped `ElConfigProvider`, call `useLiteLayer().openLayer()` from within that component tree.
- If application code configures Day.js globally, synchronize `dayjs.locale(...)` separately.

```vue
<script setup lang="ts">
import { ElConfigProvider, ElDatePicker } from 'element-plus'
import en from 'element-plus/es/locale/lang/en'
</script>

<template>
  <ElConfigProvider :locale="en">
    <ElDatePicker type="date" placeholder="Pick a date" />
  </ElConfigProvider>
</template>
```

### Documentation & Examples

- Documentation: <https://jktantan.github.io/vue-lite-layer/>
- Live demo: <https://jktantan.github.io/vue-lite-layer/demo/>
- API reference: <https://jktantan.github.io/vue-lite-layer/en/api/config>
- Repository docs: <https://github.com/jktantan/vue-lite-layer/tree/main/docs>

### Contributing

Issues and Pull Requests are welcome on [GitHub](https://github.com/jktantan/vue-lite-layer).

```bash
pnpm install
pnpm dev        # local playground
pnpm test       # unit tests and type checks
pnpm lib:build  # build distributable assets
```

#### Release process

- `dev` is used for day-to-day development and integration and never publishes to npm; do not publish from `dev` or any other branch.
- Before releasing, update `version` in `package.json` on `dev` and verify with `pnpm test`; once verified, merge `dev` into `main`.
- Publishing to npmjs is triggered only when a **non-prerelease** GitHub Release with tag `vX.Y.Z` (for example `v1.3.4`) is created and published on the corresponding `main` commit. Prerelease releases are skipped; nothing is published if the tag is not `vX.Y.Z`, the tag does not match the `package.json` version, or the tagged commit is not on `main`. The `.github/workflows/publish-npm.yml` workflow validates these conditions, then runs the tests and publishes `vue-lite-layer`.
- Before releasing, configure an `NPM_TOKEN` secret with npm publish permission under repository Settings → Secrets and variables → Actions; the workflow uses it only to inject `NODE_AUTH_TOKEN` and never hardcodes or prints the token.

### License

[Apache-2.0](https://github.com/jktantan/vue-lite-layer/blob/main/LICENSE)
