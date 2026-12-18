# magpie-zcode-reasoning-fix

Magpie 网关中间件（gateway middleware），两档修复：

1. **reasoning 归一化** —— 把 Responses 风格的 `reasoning` 对象压平成 `reasoning_effort`，修复只认 `reasoning_effort` 的 Chat Completions 上游（如 ZCode）返回 400。
2. **流式优先（SSE-only 上游）** —— 命中名单的模型强制 `stream: true`，修复华为 DevEco 这类"只支持流式"的上游返回 406。

仓库：<https://github.com/yunmapper-tomas-lee/magpie-zcode-reasoning-fix>

## 问题

**ZCode / reasoning 400**

```text
400: 'reasoning' is not accepted on this surface; send 'reasoning_effort' instead
```

**DevEco / 只支持流式 406**

```text
406: Accept application/json is not supported
```

## 它做什么

只处理 Chat Completions 形态的请求体（有 `messages` 数组）。Responses API 的 `input` 负载原样放过。

### 档位 1：reasoning 归一化（始终开启）

- `reasoning` 是对象（取 `.effort`）或纯字符串时，把 effort 平铺为顶层 `reasoning_effort`（仅当后者尚未设置），然后删除 `reasoning`；
- 显式写的 `reasoning_effort` 优先于 `reasoning.effort`；
- 配置 `reasoningEffort` 可给"三处都没写"的请求补一个默认档位。

### 档位 2：流式优先

命中 `sseOnly` 名单（大小写不敏感的子串匹配）的模型补 `stream: true`。**加在哪一层决定了调用方看到什么**：

| `streamTier` | 在哪置 `stream` | 调用方拿到什么 |
| --- | --- | --- |
| `both`（默认） | `onRequest`（调用方 body）+ `onProvider`（每次上游尝试） | `text/event-stream`，需要按流读取 |
| `upstream` | 只在 `onProvider` | 跟随调用方原意；**仅当回复本来就会被聚合成整包时**才适合 |
| `off` | 都不置（只做 reasoning 归一化） | 跟随调用方原意（DevEco 仍会 406） |

## 为什么默认是 `both`，而不是"上游流式 + 网关聚合"

这是实测 + 读 magpie 源码后的结论，不是设计偏好：

- magpie 的 SSE→整包聚合（`internal/gateway/gathered.go`）第一行就是 `if proto != provider.Responses { return false }` —— **只对 Responses API 生效**，对 `/v1/chat/completions` 没有聚合路径；
- `internal/gateway/chattidy.go` 里的 `chatWhole` 是反方向的"整包 → 补全/改字段"，不是把流拼回整包；
- 中间件自己也做不到：`onEvent` 只能逐条替换/丢弃事件（此时 `text/event-stream` 头已发出、分帧已定），`onResponse` 只在回复本来就是整包 JSON 时才被调用。

所以在 Chat Completions 上，只要上游是 SSE-only，调用方就只能读流。`upstream` 档把 `stream` 只写在上游那一次尝试上，调用方 body 仍是 `stream:false` —— 这时 magpie 内部仍按非流式处理这一轮，却把 SSE 原样转发出去，是最容易出问题的一种组合。**想让 `stream:false` 的客户端拿到整包 JSON，需要 provider 插件自己掌管 transport，或改用 `/v1/responses`（magpie 在那条路径上会聚合）。**

## 安装

```bash
magpie plugin add github:yunmapper-tomas-lee/magpie-zcode-reasoning-fix
```

本地目录：

```bash
magpie plugin add /path/to/magpie-zcode-reasoning-fix
```

图形界面：**设置 → 插件 → 添加本地插件** → 选择本目录。`plugins.json` 或中间件文件的改动，下一次请求（最多 1 秒）就会生效，不必重启。

> 包里的 `package.json` **必须**有 `magpie.middleware`（或 `magpie.gateway`）指向入口文件，否则 magpie 不会把这个目录当成中间件加载（见 `internal/plugin/middleware.go`）。

## 配置（可选）

默认即可用：`sseOnly` 为 `["deveco-code"]`，`streamTier` 为 `both`。要改：

```bash
magpie plugin options magpie-zcode-reasoning-fix '{"sseOnly":["deveco-code"],"streamTier":"both"}'
```

```json
{
  "sseOnly": ["deveco-code"],
  "streamTier": "both",
  "reasoningEffort": "high"
}
```

| 键 | 取值 | 默认 |
| --- | --- | --- |
| `sseOnly` | 字符串或字符串数组，模型名子串，大小写不敏感 | `["deveco-code"]` |
| `streamTier` | `both` \| `upstream` \| `off` | `both` |
| `reasoningEffort` | 请求里没写 effort 时补的档位 | 不补 |

## 模型名匹配的两个坑

1. **上游尝试上的模型名会被改写**。调用方发 `deveco-code/DeepSeek-V4.1-Flash-1017`，magpie 转发时通常换成上游自己的 id `DeepSeek-V4.1-Flash-1017` —— 这个名字不含 `deveco-code`。所以 `onProvider` 同时用 `ctx.provider` 的 `id` / `name` / `model` 去匹配，光靠 body 会漏。若你的 provider 名字里是空格（如 `Huawei DevEco`），把 `sseOnly` 写成 `["deveco"]`。
2. **匹配的是子串**，不是前缀。`deveco-code` 能命中 `deveco-code/DeepSeek-V4.1-Flash-1017`。

## 验证

`magpie plugin` 应显示两个钩子：

```text
magpie-zcode-reasoning-fix@1.2.0  on
  gateway middleware  onRequest onProvider
```

- 带 `tools` 和 `reasoning: { effort: "high" }` 的 Chat Completions 请求不再报 `'reasoning' is not accepted…`；
- 命中 `sseOnly` 的模型不再报 `406 Accept application/json is not supported`，回复是 SSE；
- `magpie logs` 里看上游请求体：无 `reasoning` 对象、出现 `reasoning_effort`，且 `stream: true`。

本地自测（无需 Magpie，20 个用例）：

```bash
node --test test.mjs
```

## 许可

MIT
