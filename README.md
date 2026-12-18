# magpie-zcode-reasoning-fix

Magpie 网关中间件（gateway middleware），两档修复：

1. **reasoning 归一化** —— 把 Responses 风格的 `reasoning` 对象压平成 `reasoning_effort`，修复只认 `reasoning_effort` 的 Chat Completions 上游（如 ZCode）返回 400。
2. **流式优先（SSE-only 上游）** —— 命中名单的模型在上游请求上强制 `stream: true`，修复华为 DevEco 这类"只支持流式"的上游返回 406。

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

### 档位 2：流式优先（默认 `upstream`）

命中 `sseOnly` 名单（大小写不敏感的子串匹配）的模型，在上游请求里补 `stream: true`。**加在哪一层，语义完全不同**，本插件默认加在上游那一次尝试上：

| `streamTier` | 行为 | 下游拿到什么 |
| --- | --- | --- |
| `upstream`（默认） | `onProvider`：每次上游尝试的 body 置 `stream: true`，调用方自己的 body 不动 | 调用方要 JSON 仍是整包 JSON —— **由 magpie 聚合** |
| `both` | 另外在 `onRequest` 里也置 `stream: true` | 调用方被告知读流，收到 `text/event-stream` |
| `off` | 不强制流式，只做 reasoning 归一化 | 跟随调用方原意（DevEco 仍会 406） |

`upstream` 档的意义：调用方（比如发了 `stream:false` 的 DevEco Code）看到的是它要的那一种回复，而上游收到的始终是 SSE。这样 406 消失，同时不需要客户端改行为。

## 安装

```bash
magpie plugin add github:yunmapper-tomas-lee/magpie-zcode-reasoning-fix
```

本地目录：

```bash
magpie plugin add /path/to/magpie-zcode-reasoning-fix
```

图形界面：**设置 → 插件 → 添加本地插件** → 选择本目录。装好后重启/重载 Magpie。

## 配置（可选）

默认即可用：`sseOnly` 为 `["deveco-code"]`，`streamTier` 为 `upstream`。要改：

```bash
magpie plugin options magpie-zcode-reasoning-fix '{"sseOnly":["deveco-code"],"streamTier":"upstream"}'
```

```json
{
  "sseOnly": ["deveco-code"],
  "streamTier": "upstream",
  "reasoningEffort": "high"
}
```

| 键 | 取值 | 默认 |
| --- | --- | --- |
| `sseOnly` | 字符串或字符串数组，模型名子串，大小写不敏感 | `["deveco-code"]` |
| `streamTier` | `upstream` \| `both` \| `off` | `upstream` |
| `reasoningEffort` | 请求里没写 effort 时补的档位 | 不补 |

## 验证

`magpie plugin` 应显示两个钩子：

```text
magpie-zcode-reasoning-fix@1.1.0  on
  gateway middleware  onRequest onProvider
```

- 带 `tools` 和 `reasoning: { effort: "high" }` 的 Chat Completions 请求不再报 `'reasoning' is not accepted…`；
- 命中 `sseOnly` 的模型不再报 `406 Accept application/json is not supported`；
- `magpie logs` 里看上游请求体：无 `reasoning` 对象、出现 `reasoning_effort`，且 `stream: true`。

本地自测（无需 Magpie）：

```bash
node --test test.mjs
```

## 为什么"自动聚合"不在插件里做

一个中间件**无法**把 SSE 重写成 JSON：`onEvent` 只能逐条替换/丢弃事件（此时 `text/event-stream` 的响应头已经发出、分帧已定），`onResponse` 只在回复本身就是一整包 JSON 时才被调用。所以聚合必须留在 magpie 侧 —— 这正是默认档把 `stream: true` 放在 `onProvider`（上游尝试）而不是 `onRequest`（调用方 body）的原因：下游的回复形态不变，由网关自己把上游的流转成整包。

`both` 档只在下游本来就跟着读流时才合适；对坚持 `stream:false` 的客户端会导致它收到 SSE。

## 许可

MIT
