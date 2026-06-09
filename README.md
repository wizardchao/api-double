# API Double · Curl Diff Inspector

一款用于 **逐字段对比两段 curl 请求** 的 Chrome / Edge 浏览器扩展 (Manifest V3)。

- 适用于"两段请求除 URL 前缀外完全相同，结果可能不同"的常见调试场景（staging vs prod / 蓝绿环境 / 网关前后）。
- 自动按 **Method / URL(scheme,host,port,path,query) / Headers / Body(JSON 树状) / Auth** 拆解对比。
- 统一配色：🟩 一致 / 🟨 值不同 / 🟥 仅 A 或仅 B 有 / ⬜ 容器结构。
- 可选 **真发起两个请求**，对比状态码、耗时、响应头与响应体。
- 响应体支持 **JSON 高亮、内容搜索、A/B 指定字段对比**。
- 点击插件图标打开工作台时，A/B 输入区默认保持清空；可通过按钮手动加载默认示例。

## 安装

1. 打开 `chrome://extensions/`（或 `edge://extensions/`）。
2. 打开右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择本仓库根目录（包含 `manifest.json` 的目录）。
4. 工具栏会出现 **⚡ API Double** 图标。

## 使用

1. 点击浏览器工具栏的 **⚡ API Double** 图标，会在新标签页打开清空状态的工作台（如果已经打开会自动聚焦并刷新为空）。
2. 在左右两栏分别粘贴 curl（支持 `-X / -H / -d / -u` 等常见写法，支持 `\` 续行）。
3. 解析出 URL 后，可在 `URL` 输入框中直接修改完整 URL（包含 path / query），修改会写回 curl。
4. 点击 **🔍 仅比对**：立刻得到字段级 diff。
5. 点击 **🚀 比对 + 执行请求**：先比对，再分别用 background 发起 fetch，对比响应。
6. 在 Response Body 中可查看高亮原文、搜索内容，并输入 A/B JSON 字段路径做定点对比。
7. 点击 **📋 复制 Diff 报告**：把 diff 写成纯文本到剪贴板，方便贴进工单。

## 配色规范

| 状态        | 行内符号 | 背景色           | 文字色           | 含义                 |
|-------------|----------|------------------|------------------|----------------------|
| `same`      | `═`      | 绿 `#d4f8e8`     | `#1e7e34`        | 完全一致             |
| `diff`      | `≠`      | 黄 `#fff4d6`     | `#946200`        | 两侧都有但值不同     |
| `onlyA`     | `−`      | 红 `#ffe0e0`     | `#c0392b`        | 仅 A 有              |
| `onlyB`     | `+`      | 红 `#ffe0e0`     | `#c0392b`        | 仅 B 有              |
| `context`   | `·`      | 灰 `#f0f2f7`     | `#6c757d`        | 公共结构（数组/对象） |

## 文件结构

```
api-double/
├── manifest.json
├── background.js                // 点击图标 → 打开/聚焦工作台；转发 fetch
├── pages/
│   └── index.html               // 工作台页面（点击图标打开）
├── popup.css
├── popup.js
├── lib/
│   ├── curlParser.js            // 把 curl 文本解析为 {method,url,headers,body,auth}
│   ├── comparator.js            // 字段级 diff
│   └── responseComparator.js    // 响应级别 diff（含 body 树状 / 逐行）
├── icons/                       // 16 / 48 / 128 PNG
├── scripts/
│   ├── gen-icons.js             // 重新生成图标
│   └── smoke.js                 // 解析器 + 对比器自测
└── README.md
```

## 调试 & 自测

```bash
node scripts/smoke.js   # 解析+对比的冒烟测试
node scripts/gen-icons.js # 重新生成图标
```

## 已知限制

- CORS：从 popup / background 发出的请求受目标服务器 CORS 策略限制。若需对比跨域响应，请使用浏览器无 CORS 模式或本地代理。
- 大体积 body：默认在内存中读取；过大的响应（>5MB）可能拖慢 UI。
- GraphQL / gRPC：当前仅按文本/JSON 解析，未做协议级解构。
