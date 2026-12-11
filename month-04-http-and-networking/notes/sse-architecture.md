# HTTPS 命令 + SSE 事件回推：架构与实现

> 类型：arch ｜ 模式：Mixed ｜ 代码基线：`98c8d05` ｜ 最后核对：2026-12-11 ｜ 范围：`month-04-http-and-networking/notes/scripts/demo-sse.js`、`month-04-http-and-networking/notes/sse.md` ｜ lang: zh

## Overview

网页用 HTTPS `POST /commands` 发命令，服务端立即返回 `202`。进度和结果经同域的 SSE 长连接 `GET /events` 推回网页。

本文状态：**Proposed**。参考实现 `demo-sse.js` 的 8 个断言场景在 Node v24.4.1 通过；带 🆕 和 🔜 的部分是设计，尚未实现。

**TL;DR**

- 两条通道：`POST` 只“收下”命令（`202` + `commandId`），结果走 SSE（ADR-001）。
- 事件带递增 `id`；断线后浏览器带 `Last-Event-ID` 重连，服务端从环形缓冲补发，溢出则发 `resync`（ADR-003）。
- 对外必须 HTTPS + HTTP/2：HTTP/1.1 下浏览器每个域名只允许 6 条 SSE 连接（ADR-005）。
- 网关要关闭缓冲，且心跳间隔小于网关空闲超时（R-004）。
- 多实例要把补发数据放进共享存储，现状未实现（ADR-008）。

blue = 浏览器，green = Node.js 服务进程，grey = 网关与共享存储，描边胶囊 = 判断；🆕 = 本方案新增，🔜 = 后续阶段。

## Logical Architecture

### 命令侧和事件侧只在 EventHub 汇合

```mermaid
%%{init:{"theme":"base","themeVariables":{"fontSize":"14px","primaryColor":"#f3f4f6","primaryBorderColor":"#6b7280","primaryTextColor":"#111827","lineColor":"#4b5563","tertiaryColor":"#ffffff","edgeLabelBackground":"rgba(255,255,255,0.7)","fontFamily":"Segoe UI, Microsoft YaHei, PingFang SC, sans-serif"},"themeCSS":".edgeLabel,.edgeLabel p{background-color:transparent}.labelBkg{background-color:rgba(255,255,255,0.7)}","flowchart":{"nodeSpacing":40,"wrappingWidth":360}}}%%
flowchart TB
    %% level: L1
    subgraph WEB["浏览器 · 网页"]
        PC["<b>命令端</b><br/>fetch POST"]
        PE["<b>事件端</b><br/>EventSource"]
    end
    subgraph GWY["🆕 网关"]
        GW["<b>🆕 nginx</b><br/>TLS · HTTP/2 · 不缓冲"]
    end
    subgraph SVC["Node.js 服务"]
        HC["<b>handleCommand</b><br/>校验 · 幂等 · 202"]
        RC["<b>runCommand</b><br/>执行并发布事件"]
        HUB["<b>EventHub</b><br/>递增 id · 环形缓冲"]
        HE["<b>handleEvents</b><br/>SSE 连接 · 心跳 · 补发"]
    end
    PC -->|"🆕 POST /commands"| GW
    GW -->|"🆕 转发"| HC
    HC -->|"commandId, cmd"| RC
    RC -->|"publish(type, data)"| HUB
    HUB -->|"conn.send(evt)"| HE
    PE -->|"🆕 GET /events"| GW
    GW -->|"🆕 转发"| HE
    HE -->|"replayAfter · 订阅"| HUB
    HE -->|"🆕 text/event-stream"| GW
    GW -->|"🆕 事件帧"| PE
    classDef renderer fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef service fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef outside fill:#f3f4f6,stroke:#6b7280,color:#374151
    class PC,PE renderer
    class HC,RC,HUB,HE service
    class GW outside
    %% fix-style: generated below, do not edit
    style GWY fill:#f3f4f655,stroke:#6b7280,stroke-opacity:0.5,color:#374151
    style SVC fill:#dcfce755,stroke:#16a34a,stroke-opacity:0.5,color:#14532d
    style WEB fill:#dbeafe55,stroke:#2563eb,stroke-opacity:0.5,color:#1e3a8a
```

实线是 `demo-sse.js` 已实现的路径，🆕 是网关及其连线（ADR-005）。命令侧只写入 `EventHub`，事件侧只从 `EventHub` 读取，两侧不直接通信。

## Component Responsibilities

| Component | 负责 | 不负责 |
|---|---|---|
| 网页 | 发命令，收事件，按 `id` 去重，收到 `resync` 后全量刷新 | 保证事件不丢，解析 `Last-Event-ID` |
| `handleCommand`（`demo-sse.js:161`） | 校验 JSON，按 `Idempotency-Key` 去重，返回 `202` | 执行命令，推送事件 |
| `runCommand`（`demo-sse.js:191`） | 执行命令，发布 accepted / progress / done | 管理连接，重试 |
| `EventHub`（`demo-sse.js:64`） | 分配递增 `id`，维护环形缓冲，向订阅者扇出，判断补发缺口 | 写网络，鉴权 |
| `handleEvents`（`demo-sse.js:94`） | 响应头，心跳，按 `Last-Event-ID` 补发，踢出慢消费者，掉线清理 | 生成事件，校验命令 |
| 🆕 网关（nginx） | TLS 终结，HTTP/2，关闭缓冲，空闲超时 | 业务鉴权，事件内容 |

## Runtime / Deployment Architecture

### 一个浏览器只与网关建一条 HTTP/2 连接

```mermaid
%%{init:{"theme":"base","themeVariables":{"fontSize":"14px","primaryColor":"#f3f4f6","primaryBorderColor":"#6b7280","primaryTextColor":"#111827","lineColor":"#4b5563","tertiaryColor":"#ffffff","edgeLabelBackground":"rgba(255,255,255,0.7)","fontFamily":"Segoe UI, Microsoft YaHei, PingFang SC, sans-serif"},"themeCSS":".edgeLabel,.edgeLabel p{background-color:transparent}.labelBkg{background-color:rgba(255,255,255,0.7)}","flowchart":{"nodeSpacing":40,"wrappingWidth":360,"subGraphTitleMargin":{"top":0,"bottom":21}}}}%%
flowchart TB
    %% level: L1
    subgraph BR["浏览器<br/>(网页)"]
        PG["<b>网页</b><br/>fetch + EventSource"]
    end
    subgraph GWY["🆕 网关<br/>(nginx)"]
        NG["<b>🆕 nginx</b><br/>proxy_buffering off"]
    end
    subgraph N1["Node.js 实例 A<br/>(demo-sse.js)"]
        A1["<b>HTTP 服务</b><br/>handleCommand · handleEvents"]
    end
    subgraph N2["🔜 Node.js 实例 B<br/>(同一份代码)"]
        A2["<b>🔜 HTTP 服务</b><br/>handleCommand · handleEvents"]
    end
    subgraph ST["🔜 共享存储"]
        RD[("<b>🔜 Redis</b><br/>Pub/Sub · Streams")]
    end
    PG -->|"<b>①</b> 🆕 HTTPS · h2"| NG
    NG -->|"<b>②</b> 🆕 HTTP/1.1 上游"| A1
    NG -.->|"🔜 负载均衡"| A2
    A1 -.->|"🔜 扇出 + 补发"| RD
    A2 -.->|"🔜 扇出 + 补发"| RD
    classDef renderer fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef service fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef outside fill:#f3f4f6,stroke:#6b7280,color:#374151
    class PG renderer
    class A1,A2 service
    class NG,RD outside
    %% fix-style: generated below, do not edit
    classDef faded opacity:0.6,stroke-dasharray:4 3
    class A2,RD faded
    style BR fill:#dbeafe55,stroke:#2563eb,stroke-opacity:0.5,color:#1e3a8a
    style GWY fill:#f3f4f655,stroke:#6b7280,stroke-opacity:0.5,color:#374151
    style N1 fill:#dcfce755,stroke:#16a34a,stroke-opacity:0.5,color:#14532d
    style N2 fill:#dcfce755,stroke:#16a34a,stroke-opacity:0.5,color:#14532d
    style ST fill:#f3f4f655,stroke:#6b7280,stroke-opacity:0.5,color:#374151
    linkStyle 2,3,4 stroke:#9ca3af,stroke-opacity:0.7,color:#6b7280
```

实线 ①② 是第一阶段（单实例 + 网关）；虚线是第二阶段（多实例，ADR-008）。浏览器只在 TLS 上使用 HTTP/2（Node 官方文档：没有已知浏览器支持明文 HTTP/2），所以 HTTPS 是解除 6 连接上限的前提。

## Key Data Flow / Sequence

### 命令的结果在 14 步内回到网页

```mermaid
%%{init:{"theme":"base","themeVariables":{"fontSize":"14px","primaryColor":"#f3f4f6","primaryBorderColor":"#d1d5db","primaryTextColor":"#111827","lineColor":"#4b5563","actorBkg":"#ffffff","actorBorder":"#6b7280","actorLineColor":"#9ca3af","noteBkgColor":"#ffffff","noteBorderColor":"#9ca3af","noteTextColor":"#374151","signalColor":"#4b5563","sequenceNumberColor":"#ffffff","fontFamily":"Segoe UI, Microsoft YaHei, PingFang SC, sans-serif"},"sequence":{"width":120,"height":50,"actorMargin":40,"mirrorActors":false,"messageFontSize":14}}}%%
sequenceDiagram
    %% level: L2
    autonumber
    box rgba(219,234,254,0.45) 浏览器 · 网页
        participant PG@{ "type": "boundary", "alias": "网页" }
    end
    box rgba(220,252,231,0.45) Node.js 服务 · demo-sse.js
        participant CONN as handleEvents
        participant HUB@{ "type": "queue", "alias": "EventHub" }
        participant CM as handleCommand
    end
    Note over PG,HUB: 阶段 A：建立事件通道（每个页面一次）
    PG->>CONN: GET /events<br/>(Last-Event-ID)
    CONN-->>PG: ✅ 200 text/event-stream<br/>retry: 200
    CONN->>HUB: replayAfter(lastId)<br/>subs.add(conn)
    Note over PG,CM: 阶段 B：每条命令
    PG->>CM: POST /commands<br/>(Idempotency-Key)
    CM-->>PG: ✅ 202 + commandId
    CM->>HUB: publish(command.accepted)
    HUB->>CONN: conn.send(evt)
    CONN--)PG: id: n · command.accepted
    loop 每 15 ms，共 3 次
        CM->>HUB: publish(command.progress)
        HUB->>CONN: conn.send(evt)
        CONN--)PG: command.progress<br/>(pct 33 / 66 / 99)
    end
    CM->>HUB: publish(command.done)
    HUB->>CONN: conn.send(evt)
    CONN--)PG: command.done
    Note over CONN,PG: 空闲时每 15 s 发一行 ": ping"
```

①-③ 建立事件通道，④-⑤ 提交命令，⑥-⑭ 是事件回推。命令通道在 ⑤ 就结束了，后面的结果只走事件通道。

| # | 参与方 | 动作 | 源码 |
|---|---|---|---|
| 1 | 网页 | `GET /events`，重连时带 `Last-Event-ID` | `demo-sse.js:311`（demo 里是 `SSEClient`） |
| 2 | `handleEvents` | 返回 `200` + `text/event-stream`，`flushHeaders()`，先发 `retry: 200` | `demo-sse.js:96`、`demo-sse.js:147` |
| 3 | `handleEvents` | 先 `replayAfter` 补发，再加入 `subs`，两步在同一个同步块里 | `demo-sse.js:150` |
| 4 | 网页 | `POST /commands`，带 `Idempotency-Key` | `demo-sse.js:377` |
| 5 | `handleCommand` | 返回 `202` + `commandId`，然后开始执行 | `demo-sse.js:186` |
| 6 | `handleCommand`（`runCommand`） | `publish('command.accepted')`，`EventHub` 分配 `id` | `demo-sse.js:193` |
| 7 | `EventHub` | 对每个订阅者调用 `conn.send(evt)` | `demo-sse.js:76` |
| 8 | `handleEvents` | 写出 SSE 帧（`id`、`event`、`data`） | `demo-sse.js:54` |
| 9 | `handleCommand`（`runCommand`） | 每 15 ms `publish('command.progress')`，共 3 次 | `demo-sse.js:195` |
| 10 | `EventHub` | 同步骤 7 | `demo-sse.js:76` |
| 11 | `handleEvents` | 同步骤 8 | `demo-sse.js:54` |
| 12 | `handleCommand`（`runCommand`） | `publish('command.done')` | `demo-sse.js:199` |
| 13 | `EventHub` | 同步骤 7 | `demo-sse.js:76` |
| 14 | `handleEvents` | 同步骤 8，命令的最后一个事件 | `demo-sse.js:54` |

### 断线后补发，补不齐就 resync

```mermaid
%%{init:{"theme":"base","themeVariables":{"fontSize":"14px","primaryColor":"#f3f4f6","primaryBorderColor":"#6b7280","primaryTextColor":"#111827","lineColor":"#4b5563","tertiaryColor":"#ffffff","edgeLabelBackground":"rgba(255,255,255,0.7)","fontFamily":"Segoe UI, Microsoft YaHei, PingFang SC, sans-serif"},"themeCSS":".edgeLabel,.edgeLabel p{background-color:transparent}.labelBkg{background-color:rgba(255,255,255,0.7)}","flowchart":{"nodeSpacing":40,"wrappingWidth":360}}}%%
flowchart TB
    %% level: L1
    A["<b>浏览器 EventSource</b><br/>断线，等 retry 后重连"] -->|"<b>①</b> GET /events<br/>Last-Event-ID: N"| Q1(["handleEvents · Last-Event-ID 是纯数字?"])
    Q1 -->|"<b>②</b> 是 ✅"| Q2(["EventHub · 缓冲仍覆盖 N+1?"])
    Q1 -.->|"否：不补发"| S["<b>订阅</b><br/>只推新事件"]
    Q2 -->|"<b>③</b> 是 ✅ 补发 id > N"| S
    Q2 -.->|"<b>④</b> 否 ⚠ 发 resync 再补发缓冲内事件"| R["<b>页面全量刷新</b><br/>丢弃本地状态，重新拉取"]
    R -->|"<b>⑤</b> 随后继续接收"| S
    classDef renderer fill:#dbeafe,stroke:#2563eb,color:#1e3a8a
    classDef service fill:#dcfce7,stroke:#16a34a,color:#14532d
    classDef decision fill:#ffffff,stroke:#334155,color:#0f172a,stroke-width:1.5px
    class A,R renderer
    class S service
    class Q1,Q2 decision
    %% fix-style: generated below, do not edit
    classDef faded opacity:0.6,stroke-dasharray:4 3
    class R faded
    linkStyle 2,4 stroke:#9ca3af,stroke-opacity:0.7,color:#6b7280
```

实线 ②③ 是无缺口补发，④⑤ 是缓冲溢出的路径。`resync` 不带 `id`，所以不会改变浏览器的 `lastEventId`（`demo-sse.js:154`，场景 2 验证）。

## Interface / Contract

| Interface | Direction | Transport | Payload | Sync/Async | Error |
|---|---|---|---|---|---|
| `POST /commands` | 网页 → 服务 | HTTPS，`application/json` | `type` 及业务字段；请求头 `Idempotency-Key` | Async（`202` 后异步执行） | `400` 非法 JSON；`413` 请求体超过 1e6 字符 |
| `POST /commands`（重复键） | 网页 → 服务 | 同上 | 同一个 `Idempotency-Key` | Sync | 无；返回 `200` + `Idempotent-Replayed: true` |
| `GET /events` | 服务 → 网页 | HTTPS，`text/event-stream` | 请求头 `Last-Event-ID`（纯数字） | Async（长连接） | 非 `200` 或 MIME 不对：浏览器不重连；认证失败码 TBD |

事件目录（`demo-sse.js:191-199`、`demo-sse.js:154`）：

| 事件 | Payload | 带 id |
|---|---|---|
| `command.accepted` | `commandId`、`type` | 是 |
| `command.progress` | `commandId`、`pct`（33 / 66 / 99） | 是 |
| `command.done` | `commandId`、`result` | 是 |
| `resync` | `reason`、`lastId` | 否 |
| `: ping`（注释行） | 无 | 否，不产生事件 |

## State / Lifecycle

### 浏览器侧：只有三种状态，401 会直接进入 CLOSED

```mermaid
%%{init:{"theme":"base","themeVariables":{"fontSize":"14px","primaryColor":"#f3f4f6","primaryBorderColor":"#6b7280","primaryTextColor":"#111827","lineColor":"#4b5563","fontFamily":"Segoe UI, Microsoft YaHei, PingFang SC, sans-serif"}}}%%
stateDiagram-v2
    [*] --> CONNECTING: new EventSource()
    CONNECTING --> OPEN: 200 + text/event-stream
    OPEN --> CONNECTING: 流结束或网络错误，等 retry，带 Last-Event-ID
    CONNECTING --> CLOSED: 非 200、MIME 不对、204
    OPEN --> CLOSED: close()
    CONNECTING --> CLOSED: close()
    CLOSED --> [*]
```

转移规则来自 WHATWG HTML Standard；`OPEN → CONNECTING` 的自动重连带 `Last-Event-ID`，已用 Node 的实验性 `EventSource` 验证（`demo-sse.js:616`，场景 8）。服务端只有一条清理路径：`res` 的 `close`，掉线、踢出和 `closeAllStreams()` 都会触发它（`demo-sse.js:140`）。

## Non-Functional Requirements

| Category | Requirement |
|---|---|
| 保活 | 心跳 15 s（`heartbeatMs`，`demo-sse.js:88`），必须小于链路最小空闲超时（nginx `proxy_read_timeout` 默认 60 s） |
| 内存 | 单连接发送缓冲上限 1 MiB（`maxBuffered`，`demo-sse.js:88`），超限踢出 |
| 补发 | 环形缓冲 100 条（`bufferSize`，`demo-sse.js:88`）；生产容量 TBD |
| 重连 | demo 用 `retry: 200` ms；生产建议 1–5 s 并加抖动（`demo-sse.js:146`） |
| 命令体 | 超过 1e6 字符返回 `413`（`demo-sse.js:166`） |
| 连接数 | HTTP/1.1 浏览器每域名 6 条；HTTP/2 默认协商 100 条流（MDN） |
| 运行时 | Node.js v22+；demo 在 v24.4.1 验证 |

## Key Decisions

| ID | Decision | Status | Alternatives | Reason | Impact |
|---|---|---|---|---|---|
| ADR-001 | 命令走 `POST`，事件走 SSE，分两条通道 | Proposed | 在 `POST` 响应里流式返回；WebSocket | 命令可重试、可幂等，结果与连接解耦 | 页面要自己把事件对回命令 |
| ADR-002 | 事件通道用 SSE | Proposed | WebSocket；长轮询 | 单向推送够用，浏览器内建重连和 `Last-Event-ID` | 只能传 UTF-8 文本；`EventSource` 不能带自定义头 |
| ADR-003 | 事件带递增 `id`，环形缓冲补发，溢出发 `resync` | Proposed | 不补发；全量重放 | 断线不丢事件，缓冲有界（场景 2 验证） | 至少一次投递，页面要去重；离线过久要全量刷新 |
| ADR-004 | 命令用 `Idempotency-Key` 去重 | Proposed | 服务端按内容去重 | 网络重发不会重复执行（场景 1 验证） | 键到 `commandId` 的映射需要过期策略（R-008） |
| ADR-005 | 对外 HTTPS + HTTP/2，网关关闭缓冲 | Proposed | HTTP/1.1 明文；Node 直接终结 TLS | 解除 6 连接上限，避免混合内容（场景 7 验证） | 需要证书和网关配置；TLS 终结位置待定（R-006） |
| ADR-006 | 慢消费者：发送缓冲超限即踢掉 | Proposed | 等 `drain`；无限缓冲 | 等 `drain` 会让事件堆积乱序，内存无界（场景 5 验证） | 被踢的客户端靠补发恢复 |
| ADR-007 | 🆕 鉴权：同源 Cookie 会话；需要令牌时用一次性 ticket | Proposed | query 带长期令牌；`fetch` 读流带 `Authorization` | `EventSource` 不能带自定义头，ticket 短期且一次性 | 多一次 `POST` 换 ticket；细节 TBD |
| ADR-008 | 🔜 多实例用 Redis Pub/Sub 扇出，Streams 存补发数据 | Proposed | 粘性会话；每实例各自内存缓冲 | 补发数据必须跨实例可见 | 新增 Redis 依赖；容量与裁剪 TBD |
| ADR-009 | 优雅关闭：先结束 SSE 响应，再 `server.close()` | Proposed | 只调用 `server.close()` | `server.close()` 会一直等 SSE 长连接（场景 6 验证） | 关闭前可先发 `retry` 引导客户端换实例 |

## Risks / Open Issues

| ID | Issue / Risk | Impact | Status | Owner |
|---|---|---|---|---|
| R-001 | 补发缓冲容量（demo 为 100 条）与离线时长的关系未定 | Medium | Open | TBD |
| R-002 | 多实例补发依赖共享存储，目前只有单实例内存缓冲 | High | Open | TBD |
| R-003 | `EventSource` 读不到状态码，401 直接进入 `CLOSED` | Medium | Open | TBD |
| R-004 | 网关缓冲或空闲超时会让事件延迟或断流，本仓库没有 nginx 实测 | High | Open | TBD |
| R-005 | 浏览器侧未实测，`EventSource` 行为只用 Node 实验性实现验证 | Medium | Open | TBD |
| R-006 | TLS 终结在网关还是 Node 进程，尚未决定 | Medium | Open | TBD |
| R-007 | 重连没有抖动，服务重启时所有客户端同时重连 | Medium | Open | TBD |
| R-008 | `Idempotency-Key` 映射不过期，内存只增不减（`demo-sse.js:176`） | Medium | Open | TBD |

## 待确认项

- [ ] `demo-sse.js` 提交后，把代码基线更新为包含它的提交（现在的 `98c8d05` 不含该文件）
- [ ] nginx 之后事件是否逐条到达（`curl -N` 验证），对应 R-004
- [ ] 真实浏览器里 `EventSource` 的重连和 `Last-Event-ID` 行为，对应 R-005
- [ ] NestJS `@Sse()` 的集成方式和优雅关闭行为未验证
- [ ] ticket 方案的有效期、存储和校验流程 TBD（ADR-007）
- [ ] Redis Streams 的容量与裁剪策略 TBD（ADR-008）
