# SSE 深度解析 — 「HTTPS 发命令 + SSE 回推事件」通信模式

> 📌 版本说明（2026-12）：规范部分以 WHATWG HTML Standard 的 *Server-sent events* 一节为准；Node.js 行为以 v24.4.1 本机实测 + v26 官方文档为准。配套脚本：`scripts/demo-sse.js`（零依赖，8 个带断言的场景）。
> 验证范围：服务端、事件流解析器、`Last-Event-ID` 补发、HTTP/2 多路复用都在 Node 里实测过；浏览器侧的代码片段**没有在真实浏览器里运行**，原生 `EventSource` 的重连行为是用 Node 的实验性实现（`--experimental-eventsource`）验证的。

---

## 1. 场景：命令走 HTTPS，事件走 SSE 回推

网页要做的事经常是「发一个动作，然后持续看到它的进展和结果」（设备操作、导出任务、AI 流式输出、部署进度……）。拆成两条通道最自然：

```
             ① HTTPS  POST /api/commands        命令通道：普通请求—响应，立即返回 202
 网页  ─────────────────────────────────────────▶  服务端
  ▲                                                  │ ② 异步执行（队列 / 设备 / 外部服务 …）
  │   ③ SSE  GET /api/events                         │
  └──────────────────────────────────────────────────┘
      事件通道：一条长连接，服务端单向推送
      id: 42 / event: command.progress / data: {"commandId":"…","pct":66}
```

| 通道 | 方向 | 语义 | 特点 |
|------|------|------|------|
| 命令通道 | 网页 → 服务端 | `POST` → `202 Accepted`（已接受、未完成） | 可重试、可加幂等键、可用常规鉴权 / 限流 / CSRF 防护 |
| 事件通道 | 服务端 → 网页 | `text/event-stream` 长连接 | 浏览器内建重连 + `Last-Event-ID` 续传；只是普通 HTTP 响应，不需要协议升级 |

这个形态在真实协议里很常见：MCP 的 Streamable HTTP 传输就是「每条消息一次 HTTP POST，回复是一个 JSON 对象或一条请求范围内的 SSE 流」（MCP 规范 2026-07-28 版 *Transports* 一节）；常见 LLM API 的流式输出也是 POST + SSE。

### 什么时候选 SSE，什么时候不选

| 需求 | 选择 |
|------|------|
| 服务端单向推送：进度、通知、日志、行情、状态变化 | **SSE** |
| 双向、低延迟、高频（聊天、游戏、协同编辑） | WebSocket（见 `websocket.md`） |
| 要传二进制 | WebSocket；SSE 只能是 UTF-8 文本（规范明确要求），二进制要自己 Base64 |
| 极低频更新、不想维护长连接 | 长轮询 / 短轮询 |
| 需要自定义请求头或 POST 请求的流式响应 | `fetch` 读流（见 §3），或 `eventsource` 库 |

---

## 2. 协议：事件流格式与重连语义（WHATWG 规范）

### 2.1 格式

- MIME 类型 `text/event-stream`，**必须 UTF-8**。
- 事件由若干「字段行」组成，**一个空行 = 分发这个事件**。
- 只认 4 个字段：`event`、`data`、`id`、`retry`；其它字段名一律忽略，且**区分大小写**（`Event:` 不是 `event:`）。
- 以 `:` 开头的行是**注释**，会被丢弃——这就是心跳的载体。
- 行结束符可以是 `\r\n`、`\r`、`\n` 三种之一；流开头的一个 UTF-8 BOM 会被剥掉。
- 一行里第一个 `:` 之后是值，**只去掉一个**前导空格；没有冒号的行，整行是字段名、值为空串。

```
retry: 3000                         ← 重连等待（毫秒，只接受纯数字）

id: 42                              ← 设置 lastEventId
event: command.progress             ← 事件类型；缺省时类型是 "message"
data: {"commandId":"c1","pct":66}   ← 多个 data 行用 \n 连接，末尾换行去掉
                                    ← 空行：分发
: ping                              ← 注释，心跳
```

分发规则里几个容易踩的点（`demo-sse.js` 场景 3 全部覆盖）：

| 情况 | 结果 |
|------|------|
| 没有 `data` 的事件（只有 `id` / `retry` / `event`） | **不分发** |
| `id` 里含 `U+0000` | 该 `id` 行被忽略 |
| `id:`（空值） | 把 lastEventId 重置为空 |
| `lastEventId` | 分发后**不会清空**，一直沿用到服务端再次设置 |
| 流结束时最后一个事件没有空行 | **丢弃** |
| 块边界落在 UTF-8 多字节字符或 `\r\n` 中间 | 解析器必须能处理（解码时用 `stream: true`；缓冲区以 `\r` 结尾时要等下一块） |

### 2.2 重连语义

| 情况 | 浏览器行为 |
|------|-----------|
| 响应体正常结束 / 网络错误 | 进入 `CONNECTING`，等 `retry` 指定的时间（缺省由浏览器决定，规范说「大约几秒」）后重连，**带上 `Last-Event-ID` 请求头**（lastEventId 非空时） |
| HTTP **204** | **停止重连**（服务端告诉客户端「别再来了」的标准做法） |
| 状态码不是 200，或 `Content-Type` 不是 `text/event-stream` | **连接失败，不重连**，`readyState` 变 `CLOSED`，触发 `error` |
| 301 / 307 | 跟随重定向 |

> 🔑 实践含义：**服务端要让客户端永久放弃，就返回 204；想让它重连，就正常结束或断开**。鉴权失败返回 401 会让 `EventSource` 直接进入 `CLOSED`——而且 `error` 事件里没有状态码，页面只能自己再发一个请求去探测原因。

---

## 3. 浏览器端：`EventSource` 与它的限制

```js
const es = new EventSource('/api/events');           // 同源：自动带 Cookie
es.onopen = () => {};                                // readyState: 0 CONNECTING / 1 OPEN / 2 CLOSED
es.addEventListener('command.done', (e) => {         // 带 event: 字段的事件要用 addEventListener
  const { commandId, result } = JSON.parse(e.data);  // 没有 event: 字段的事件才会走 onmessage
  console.log(e.lastEventId, commandId, result);
});
es.onerror = () => {
  // CONNECTING：浏览器正在自动重连；CLOSED：永久失败（401 / 错误的 MIME / close()），需要自己处理
};
es.close();                                          // 主动关闭，不会再重连
```

跨域时要 `new EventSource(url, { withCredentials: true })`，服务端同时返回 `Access-Control-Allow-Origin: <具体源>`（不能是 `*`）和 `Access-Control-Allow-Credentials: true`。

### 3.1 限制

| 限制 | 原因 / 影响 | 绕开办法 |
|------|-------------|---------|
| 只有 `url` 和 `withCredentials` 两个构造参数 | 不能自定义请求头（没法带 `Authorization`）、不能换方法、不能带请求体 | Cookie 会话；一次性短期 ticket；或用 `fetch` 读流 |
| 不能读状态码 / 错误详情 | `error` 事件是个普通 Event | 失败后另发一个 `fetch` 探测（如 `/api/me`） |
| **HTTP/1.1 下每个浏览器 + 域名最多 6 条连接** | MDN 标注 Chrome / Firefox 都是 "Won't fix"；多开几个标签页就会占满 | 用 HTTP/2（流数量由双方协商，默认 100）；或多标签页共用一条连接（规范点名的做法是 SharedWorker） |
| 只能传 UTF-8 文本 | 规范要求 | JSON；二进制走别的通道 |

### 3.2 要自定义请求头 / POST：用 `fetch` 读流

```js
const res = await fetch('/api/events', {
  headers: { Authorization: `Bearer ${token}`, 'Last-Event-ID': lastId ?? '' },
});
// res.body 是 ReadableStream，可用 for await 迭代；解析器见 demo-sse.js 的 createSSEParser()
```

自己做就要自己实现**重连、退避、Last-Event-ID**。库的选择（均为 2026-12 的 npm 数据）：

| 库 | 状态 | 说明 |
|----|------|------|
| `eventsource` 5.x | 活跃（5.1.7，2026-12） | WHATWG 兼容的 EventSource 实现，Node ≥ 22.12；构造函数接受自定义 `fetch`，用来加请求头 |
| `eventsource-parser` 4.x | 活跃（4.1.3，2026-10） | 只做流解析，不管连接；适合配合自己的 `fetch` |
| `@microsoft/fetch-event-source` | **最后一次发布是 2021-04**（2.0.1） | 思路可参考，新项目不建议依赖 |

> Node 自己也有实验性的全局 `EventSource`：需要 `--experimental-eventsource`（v22.3.0 / v20.18.0 加入，v26 文档仍标注 *Stability: 1 - Experimental*）。v24.4.1 上不加参数时 `typeof EventSource === 'undefined'`。

---

## 4. 设计「命令通道 + 事件通道」

### 4.1 事件信封与关联

```jsonc
// 事件通道（SSE）：id 由服务端单调递增生成，用于续传与去重
id: 42
event: command.progress
data: {"commandId":"7f1c…","pct":66}
```

- **命令通道只负责「收下」**：校验 → 落队列 → `202 Accepted` + `Location: /commands/{id}`，不要在 POST 里等结果。
- **关联 ID**：事件里带 `commandId`，页面用它把事件对回命令。
- ⚠️ **竞态**：命令的事件可能比 POST 的响应更早到达页面。两种解法：①关联 ID 由**客户端生成**（先登记再发请求）；②先收下所有事件，等拿到 `commandId` 后再配对（`demo-sse.js` 场景 1 的做法）。
- **幂等**：POST 带 `Idempotency-Key`，服务端对同一个键只执行一次，重复提交返回同一个 `commandId`（场景 1 验证）。网络抖动导致的重发不会重复执行。
- **语义是 at-least-once**：断线补发可能让客户端看到重复事件，用 `id` 去重（只处理比已处理的 id 更大的事件）。

### 4.2 `Last-Event-ID` 补发与缓冲溢出

```js
// 先补发、再订阅 —— 这两步必须在同一个同步块里，中间不能 await，否则会漏事件或重复
const { events, gap } = hub.replayAfter(lastId);
if (gap) conn.send({ type: 'resync', data: { reason: 'buffer-overflow' } }); // 不带 id
for (const e of events) conn.send(e);
hub.subs.add(conn);
```

- 服务端只能保留最近 N 个事件（环形缓冲）。客户端离线太久时缓冲里已经没有连续的数据，这时**不能假装补齐**：发一个 `resync` 事件，让页面丢弃本地状态、重新拉全量（场景 2 验证）。
- `resync` 事件**不带 `id`**，这样不会改变客户端的 lastEventId。

### 4.3 与 WebSocket 的对比（补充 `websocket.md` 第 9 节）

| 维度 | SSE | WebSocket | fetch 读流（SSE 格式） |
|------|-----|-----------|----------------------|
| 方向 | 服务端 → 客户端 | 双向 | 服务端 → 客户端（可与 POST 同一个请求） |
| 自动重连 + 续传 | **浏览器内建**（`retry` + `Last-Event-ID`） | 自己写 | 自己写 |
| 自定义请求头 | ✗（EventSource） | ✗（浏览器 API 不支持，常把 token 放 query / 子协议） | ✓ |
| 二进制 | ✗（UTF-8 文本） | ✓ | ✗（SSE 格式）/ ✓（别的格式） |
| 协议 | 普通 HTTP 响应 | 需要 `Upgrade` 握手 | 普通 HTTP |
| HTTP/1.1 连接占用 | 每条流占 1 条连接（上限 6） | 握手之后是独立的 WebSocket 连接，不再是 HTTP 请求 | 同 SSE |
| 中间层要求 | 必须关闭缓冲、心跳 | 需要支持 Upgrade | 同 SSE |

---

## 5. 为什么这个模式要上 HTTPS

1. **混合内容**：HTTPS 页面里发往 `http://` 的请求属于混合内容，会被浏览器拦截（MDN：除可自动升级的图片 / 音视频外，其它混合内容一律阻止）。`localhost` / `127.0.0.1` 这类回环地址被当作安全来源，是例外。所以事件通道和命令通道都应该是 `https://`。
2. **HTTP/2 只在 TLS 上可用**：Node 官方文档写明「目前没有已知的浏览器支持未加密的 HTTP/2」，所以 HTTP/2 的多路复用要靠 HTTPS 才能拿到。这直接决定了 §3.1 的 6 连接上限能不能解除。
3. **Cookie 安全**：会话 Cookie 要 `Secure`，才能放心用「Cookie 鉴权的 EventSource」。
4. **本地开发的证书**：自签名证书会被浏览器拒绝，EventSource 失败时也没有详细错误；本地用 mkcert 之类的本地 CA 工具生成受信任的证书比较省心（mkcert 最近一次发版是 2022-04，仓库未归档，仍可用但更新很少）。

### 5.1 HTTP/1.1 vs HTTP/2 的实测（`demo-sse.js` 场景 7）

```
HTTP/1.1：8 个 SSE 请求，只有 6 个连上，服务端 TCP 连接数 = 6        ← 用 maxSockets=6 的 Agent 模拟浏览器上限
HTTP/2  ：8 条 SSE 流共用 1 条 TLS 连接（ALPN=h2），事件全部送达
```

HTTP/2 的并发流上限由 `SETTINGS_MAX_CONCURRENT_STREAMS` 决定，RFC 9113 建议「不要小于 100」。

```js
// 同一份 handler 同时服务 HTTP/2 和 HTTP/1.1 回退
const server = http2.createSecureServer({ key, cert, allowHTTP1: true }, handler);
```

> ⚠️ **HTTP/2 里不能设置 `Connection: keep-alive`**。Node 的兼容 API 不会抛错，而是**丢掉这个头并打一条 `UnsupportedWarning`**（v24.4.1 实测），日志里会一直刷警告。处理函数里按 `req.httpVersionMajor >= 2` 区分。

---

## 6. Node.js 服务端实现要点

```js
function handleEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',   // no-transform：别让中间层压缩 / 改写
    'X-Accel-Buffering': 'no',                    // 让 nginx 不要缓冲这条响应
    ...(req.httpVersionMajor >= 2 ? {} : { Connection: 'keep-alive' }),
  });
  res.flushHeaders();                             // 立刻发出响应头，否则客户端迟迟不触发 onopen
  // …
}
```

| 要点 | 做法 | 为什么 |
|------|------|--------|
| 序列化 | `data` 按行拆开，每行前加 `data: ` | **防事件注入**：data 里的 `\n\nevent: evil` 会被当成新事件（场景 3 验证） |
| 心跳 | 每隔十几秒写一行注释 `: ping\n\n` | 规范建议约 15 秒一次；必须**小于链路上最小的空闲超时**（nginx 的 `proxy_read_timeout` 默认 60 秒） |
| 掉线检测 | 监听 `res.on('close')`，用 `res.writableEnded` 区分「正常结束」和「掉线」 | v24.4.1 实测客户端中断时 `res` 的 `close`（`writableEnded=false`）和 `req` 的 `close` 都会触发；`res` 的语义最直接 |
| 清理 | 在 `close` 里 `clearInterval(heartbeat)`、从订阅集合删除 | 否则定时器和连接对象泄漏 |
| 慢消费者 | 写之前检查 `res.writableLength`，超限就 `res.destroy()` | `write()` 返回 `false` 只表示该降速；SSE 不能「等 drain 再发」（事件会堆积乱序）。踢掉后客户端重连，凭 `Last-Event-ID` 补发（场景 5 验证） |
| 超时 | `server.timeout` 默认 `0`（不超时）；`requestTimeout` 默认 300000 ms 只管**接收请求**；`headersTimeout` 默认取 60000 与 `requestTimeout` 的较小值 | 这些**不会**打断一条长期 SSE 响应；真正会切断连接的是反向代理 / 负载均衡的空闲超时 |
| 压缩 | 不要压缩事件流；若用了 `compression` 中间件，每次写完调用 `res.flush()` | 压缩器会攒数据，事件到不了客户端（`compression` 文档给出了 `res.flush()`） |
| 优雅关闭 | **先 `res.end()` 所有 SSE 响应，再 `server.close()`** | 见下 |

### 优雅关闭：`server.close()` 不会结束 SSE（场景 6、7 实测）

```js
server.close(() => console.log('closed'));   // 只要还有 SSE 连接，这个回调就一直不会触发
for (const conn of streams) conn.end();       // 主动结束所有 SSE 响应
server.closeIdleConnections();                // 响应结束后 keep-alive 连接变空闲，再收掉
```

- 结束前可以先发一个 `shutdown` 事件并带 `retry`，引导客户端换到另一个实例。
- HTTP/2 同理：`session.close()` 是优雅关闭，**会等所有流结束**，而 SSE 流不会自己结束——要先结束流（或直接 `session.destroy()`）。
- 与 M11 的 Kubernetes 优雅关闭衔接：`preStop` / `SIGTERM` → 停止接收新连接 → 结束 SSE → 等待在途命令 → 退出。

---

## 7. 反向代理与基础设施

SSE 在生产里出问题，**十有八九是中间层缓冲或空闲超时**：

```nginx
location /api/events {
    proxy_pass http://node_upstream;
    proxy_http_version 1.1;     # nginx 1.29.7 之前默认是 1.0，需要显式设置；之后默认 1.1
    proxy_buffering off;        # 默认 on：nginx 会先把上游响应攒在缓冲区里；也可以让上游返回 X-Accel-Buffering: no
    proxy_read_timeout 1h;      # 默认 60s，且只计「两次读之间」的空闲时间；心跳间隔必须比它小
}
```

- `X-Accel-Buffering: no` 响应头能让 nginx 对这条响应关闭缓冲（可被 `proxy_ignore_headers` 禁用）。
- 其它 CDN / 网关 / WAF 的缓冲与超时参数各不相同，上线前用 `curl -N https://…/api/events`（`-N` 关闭 curl 自身缓冲）实际看事件是否**逐条**到达。
- 规范也提醒：某些旧代理会在短暂超时后掐断 HTTP 连接，所以才需要定期发注释行；分块（chunking）在跨层时可能带来意料之外的问题。

---

## 8. 横向扩展

单实例用内存里的 `EventHub` 就够了；多实例时，事件产生的实例和用户连接的实例通常不是同一个：

```
命令 ─▶ 实例 A ─▶ 发布到 Redis ─┬─▶ 实例 A ─▶ 连在 A 的 SSE 客户端
                              └─▶ 实例 B ─▶ 连在 B 的 SSE 客户端
```

| 需求 | 方案 |
|------|------|
| 把事件送到所有实例 | Redis Pub/Sub（M06）：每个实例订阅，再分发给本机的 SSE 连接 |
| 断线补发（`Last-Event-ID`）跨实例可用 | 事件要放进**共享存储**：Redis Streams（`XADD` 写入、`XRANGE` 按 id 读取）。Stream 的 id（形如 `1700000000000-0`）可以直接当 SSE 的 `id` |
| 负载均衡 | 不需要会话粘滞，前提是补发数据在共享存储里 |
| 容量 | 每条 SSE 连接占 1 个文件描述符 + 一份发送缓冲：要设**每用户连接数上限**和**慢消费者踢出**；注意重连风暴（服务重启后所有客户端同时重连）——`retry` 加随机抖动 |

> 以上 Redis 方案是设计示意，本仓库没有 `package.json`，没有在这里运行。

---

## 9. NestJS：`@Sse()`

```ts
import { Controller, Sse, MessageEvent } from '@nestjs/common';
import { Observable, map } from 'rxjs';

@Controller('api')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Sse('events')                      // 默认 GET；SseOptions 里可以改 method
  stream(): Observable<MessageEvent> {
    return this.events.stream$.pipe(
      map((e) => ({ id: String(e.id), type: e.type, data: e.payload })),   // MessageEvent: data / id / type / retry / comment
    );
  }
}
```

- `@nestjs/common` 12.x 的类型定义里，`MessageEvent` 有 `data`、`id`、`type`、`retry`、`comment` 五个可选字段；`@Sse()` 的选项里有 `method`（默认 `GET`）。
- `Last-Event-ID` 要自己读：`@Headers('last-event-id')`，补发逻辑仍然是 §4.2。
- 心跳、慢消费者依然要自己处理；优雅关闭时要在关闭钩子（如 `OnApplicationShutdown`）里主动结束 SSE 流，原理见 §6。Nest 的 `app.close()` 对仍在推送的 SSE 流具体怎么处理，本笔记没有验证，请在项目里实测。

---

## 10. 安全

| 风险 | 做法 |
|------|------|
| **鉴权**（EventSource 不能带 `Authorization`） | ①同源 + `HttpOnly; Secure; SameSite` 的会话 Cookie；②先 `POST /api/events/ticket` 换**一次性、几十秒过期**的 ticket，再 `new EventSource('/api/events?ticket=…')`（query 会进访问日志，所以必须一次性 + 短期）；③`fetch` 读流时直接用请求头 |
| **命令通道的 CSRF** | `SameSite` Cookie + CSRF token，或要求自定义请求头（会触发 CORS 预检，跨站表单发不了）；校验 `Origin` |
| **事件注入** | 序列化时按行拆 `data`，过滤 `event` / `id` 里的换行（`formatEvent()`，场景 3 验证） |
| **资源耗尽** | 每用户 / 每 IP 的连接数上限；慢消费者踢出；命令通道限流 |
| **跨域** | `withCredentials` 时 CORS 不能用 `*`；只放行明确的源 |
| **敏感数据** | 事件流是明文 JSON，别把令牌、内部 ID 推给不该看的订阅者——**按用户 / 租户过滤事件**，不要广播后让前端去滤 |

---

## 11. 调试与测试

```bash
curl -N -H 'Accept: text/event-stream' https://localhost:8443/api/events     # -N：不缓冲，逐条看到事件
curl -N -H 'Last-Event-ID: 41' https://localhost:8443/api/events             # 手工验证补发
```

- 事件流是纯文本，用 `curl -N` 比浏览器更容易判断「是不是被中间层缓冲了」。
- 测解析器：**在每个字节位置切一刀**再比较结果（`demo-sse.js` 场景 3），这样才能覆盖多字节字符和 `\r\n` 被切开的情况。
- 测重连：服务端 `destroy()` 掉连接，断言补发的 id 序列无缺口无重复（场景 2、8）。

---

## 12. `demo-sse.js` 场景一览

| # | 验证内容 | 关键结论 |
|---|----------|----------|
| 1 | POST 命令 + SSE 事件，按 `commandId` 关联；幂等键 | 事件顺序 accepted → progress×3 → done，id 单调递增；重复提交只执行 1 次；非法 JSON 返回 400 |
| 2 | `Last-Event-ID` 补发；缓冲溢出 | 补发 `[3,4,5]` 无缺口无重复；缓冲只剩 8,9,10 时先发 `resync` |
| 3 | 解析器 | 在**每个字节位置**切分结果都一致；BOM / CR / LF / 注释 / NUL id / 事件注入均符合规范 |
| 4 | 心跳 | `: ping` 注释保活，不产生事件 |
| 5 | 慢消费者 | 不读数据的客户端在缓冲超限后被踢，不拖垮服务端 |
| 6 | 掉线检测与优雅关闭 | `res` 的 `close`（`writableEnded=false`）可靠；`server.close()` 在有 SSE 连接时不会完成 |
| 7 | 6 连接上限 vs HTTP/2 | HTTP/1.1：8 请求只连上 6；HTTP/2：8 条流共用 1 条 TLS 连接。没有 `openssl` 时自动跳过 HTTP/2 部分 |
| 8 | 原生 `EventSource` | 断线后自动重连并带 `Last-Event-ID`，补发 `[1,2,3,4]`（需要 `--experimental-eventsource`） |

做过变异测试：去掉 `\r` 防切分保护、去掉 data 按行拆分、补发边界差一、解码器去掉 `stream: true`——对应的场景都会失败。

---

## 13. 练习 Checklist

- [ ] 能画出「命令通道 + 事件通道」的时序图，并解释为什么命令接口返回 `202`
- [ ] 能解释事件里 `id` / `retry` / `event` 各自的作用，以及 `Last-Event-ID` 是谁发给谁的
- [ ] 能说出 204 与 401 对 `EventSource` 重连行为的不同影响
- [ ] 能解释 HTTP/1.1 下 6 连接上限的成因，以及为什么 HTTP/2 + TLS 能解决
- [ ] 实现一个会在每个字节位置被切分的流解析器，并通过全部切分点的测试
- [ ] 为 SSE 接口加心跳、慢消费者踢出和优雅关闭，并用 `curl -N` 验证逐条到达
- [ ] 给出一个跨多实例的补发方案（Redis Streams），说明缓冲溢出时怎么处理
- [ ] 说出 nginx 后面 SSE 不工作的三个常见原因（缓冲、空闲超时、HTTP 版本）

---

## 参考

- [WHATWG HTML Standard — Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html)
- [MDN — Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- [MDN — Mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content)
- [RFC 9113 — HTTP/2](https://www.rfc-editor.org/rfc/rfc9113)（§6.5.2 `SETTINGS_MAX_CONCURRENT_STREAMS`）
- [nginx — ngx_http_proxy_module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)
- [Node.js — http2](https://nodejs.org/api/http2.html) / [http](https://nodejs.org/api/http.html) / [globals（EventSource）](https://nodejs.org/api/globals.html#class-eventsource)
- [MCP — Transports](https://modelcontextprotocol.io/specification/latest/basic/transports)
- [`eventsource`](https://github.com/EventSource/eventsource) / [`eventsource-parser`](https://github.com/rexxars/eventsource-parser)
