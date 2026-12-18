# magpie-zcode-reasoning-fix

Magpie 网关中间件（gateway middleware），只做一件事：把 Responses 风格的 `reasoning` 对象归一化为 Chat Completions 的 `reasoning_effort` 字段，修复 ZCode 这类上游的 400：

```text
400: 'reasoning' is not accepted on this surface; send 'reasoning_effort' instead
```

仓库：<https://github.com/yunmapper-tomas-lee/magpie-zcode-reasoning-fix>

## 它做什么

只处理 Chat Completions 形态的请求体（有 `messages` 数组）。Responses API 的 `input` 负载原样放过。

- `reasoning` 是对象（取 `.effort`）或纯字符串时，把 effort 平铺为顶层 `reasoning_effort`（仅当后者尚未设置），然后删除 `reasoning`；
- 显式写的 `reasoning_effort` 优先于 `reasoning.effort`；
- 配置 `reasoningEffort` 可给"三处都没写"的请求补一个默认档位。

## 它不做什么

**这个中间件不碰 `stream`。**

早期版本曾用 `onRequest` 强制 `stream: true` 来绕开 SSE-only 上游的 406：

```text
406: Accept application/json is not supported
```

那是错的位置：强制流式会绕过 provider 插件自己的非流式路径（DevEco 的 `/no-stream/chat/completions`），导致请求 `stream:false` 的调用方反而收到 `text/event-stream`。

正确做法在 provider 插件的 fetch 层：先走 `/no-stream`，上游拒绝（406）或仍回 SSE 时，再转流式抓取并聚合成一个 `chat.completion` 整包返回。见 [magpie-deveco-nostream-fix](../magpie-deveco-nostream-fix)。

## 安装

```bash
magpie plugin add github:yunmapper-tomas-lee/magpie-zcode-reasoning-fix
```

本地目录：

```bash
magpie plugin add E:\softwareproject\magpie-zcode-reasoning-fix
```

> 包里的 `package.json` **必须**有 `magpie.middleware`（或 `magpie.gateway`）指向入口文件，否则 magpie 不会把这个目录当成中间件加载（见 `internal/plugin/middleware.go`）。

## 配置（可选）

```bash
magpie plugin options magpie-zcode-reasoning-fix '{"reasoningEffort":"high"}'
```

| 键 | 取值 | 默认 |
| --- | --- | --- |
| `reasoningEffort` | 请求里没写 effort 时补的档位 | 不补 |

## 验证

`magpie plugin` 应显示两个钩子：

```text
magpie-zcode-reasoning-fix@1.3.0  on
  gateway middleware  onRequest onProvider
```

本地自测（无需 Magpie，10 个用例）：

```bash
node --test test.mjs
```

## 许可

MIT
