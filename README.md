# magpie-zcode-reasoning-fix

Magpie 网关中间件：把 Responses 风格的 `reasoning` 对象归一化为 `reasoning_effort`，修复只认 `reasoning_effort` 的 Chat Completions 上游（如 ZCode）返回 400 的问题。

仓库：<https://github.com/yunmapper-tomas-lee/magpie-zcode-reasoning-fix>

## 问题

部分 Chat Completions 上游（如 ZCode）在请求同时带 `tools` 和 `reasoning` 对象时返回：

```
400: 'reasoning' is not accepted on this surface; send 'reasoning_effort' instead
```

## 它做什么

在 Magpie 转发请求之前：

- 若 Chat Completions 请求体里带 `reasoning`（对象且含 `effort`，或纯字符串），把它的 `effort` 平铺为顶层 `reasoning_effort`（仅当 `reasoning_effort` 尚未设置时），然后删除 `reasoning` 字段；
- 非 Chat Completions 形态的请求体（没有 `messages` 数组，例如 Responses API 的 `input`）**原样放过，不改动**；
- 无副作用：就地修改并返回 Magpie 传入的同一个 body。

## 安装

### 从 GitHub 安装

```bash
magpie plugin add github:yunmapper-tomas-lee/magpie-zcode-reasoning-fix
```

### 本地目录安装

```bash
magpie plugin add /path/to/magpie-zcode-reasoning-fix
```

图形界面：**设置 → 插件 → 添加本地插件** → 选择本目录。

装好后重启/重载 Magpie。

## 验证

`magpie plugin` 应显示：

```
magpie-zcode-reasoning-fix@1.0.0  on
  gateway middleware  onRequest
```

发一条带 `tools` 和 `reasoning: { effort: "high" }` 的 Chat Completions 请求，若返回 200（不再报 `'reasoning' is not accepted...`）即生效。也可用 `magpie logs` 核对上游请求体：无 `reasoning` 对象、出现 `reasoning_effort: "high"`。

## 兼容性说明

只处理存在 `messages` 数组的 Chat Completions 请求体。如果某上游同时接受 `reasoning` 对象与 `reasoning_effort`，此中间件对它的影响只是把两种写法统一成 `reasoning_effort`，语义等价。

## 许可

MIT
