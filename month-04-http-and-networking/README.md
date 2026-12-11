# Month 04 — HTTP & Networking

> **学习周期**：第 13 ~ 16 周  
> **核心主题**：HTTP/1.1 vs HTTP/2、TCP 协议栈、WebSocket、SSE（HTTPS 命令 + 事件回推）、TLS/HTTPS、Node.js net 模块  
> **技术栈**：Node.js `http`/`http2`/`net`/`tls` 内置模块

---

## 任务进度

| # | 任务 | 类型 | 状态 | 完成日期 |
|---|------|------|------|----------|
| 1 | HTTP 协议精讲（请求/响应、状态码、头部） | 笔记 | ⬜ | — |
| 2 | HTTP/2 特性与 TLS 原理 | 笔记 | ⬜ | — |
| 3 | WebSocket 协议与实现 | 笔记 | ⬜ | — |
| 4 | Demo：手写 mini HTTP 服务器 | 脚本 | ⬜ | — |
| 5 | Demo：WebSocket 聊天室 | 脚本 | ⬜ | — |
| 6 | Demo：HTTP/2 Server Push 实验 | 脚本 | ⬜ | — |
| 7 | 月度分享 slides | 分享 | ⬜ | — |

---

## 目录结构

```
month-04-http-and-networking/
├── README.md
├── notes/
│   ├── http-internals.md         # HTTP/1.1 深度解析
│   ├── http2-and-tls.md          # HTTP/2 + HTTPS 原理
│   ├── websocket.md              # WebSocket 协议
│   ├── sse.md                    # SSE：HTTPS 命令 + 事件回推
│   └── scripts/
│       ├── demo-mini-http-server.js
│       ├── demo-websocket.js
│       ├── demo-sse.js
│       └── demo-http2.js
└── sharing/
    └── slides.md
```

---

## 学习资源

- [HTTP 语义 RFC 9110](https://www.rfc-editor.org/rfc/rfc9110) / [HTTP/1.1 报文 RFC 9112](https://www.rfc-editor.org/rfc/rfc9112)（取代 RFC 7230-7235）
- [HTTP/2 RFC 9113](https://www.rfc-editor.org/rfc/rfc9113)（取代 RFC 7540）
- [HTTP/3 RFC 9114](https://www.rfc-editor.org/rfc/rfc9114)
- [WebSocket RFC 6455](https://tools.ietf.org/html/rfc6455)
- [WHATWG HTML：Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) / [MDN：Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- [Node.js http 模块文档](https://nodejs.org/api/http.html)
- [High Performance Browser Networking (Grigorik)](https://hpbn.co/)
