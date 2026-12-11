# 📝 推荐博客 / 文章 / 规范

> 按主题分组；「月份」对应 [ROADMAP 月份导航](../ROADMAP.md#toc)（M01 核心基础 → M12 综合项目）。
> 规范（RFC / WHATWG）建议当作查证材料，按需读相关章节，不必通读。
> 书籍见 [books.md](books.md)，工具见 [tools.md](tools.md)。

## 一、Node.js 官方

| 名称 | 说明 | 月份 |
|------|------|------|
| [Node.js 官方博客](https://nodejs.org/en/blog) | 官方博客，按公告、发布、安全漏洞等分类归档 | 全年 |
| [Node.js 安全发布公告](https://nodejs.org/en/blog/vulnerability) | 历次安全发布的官方说明，可对照自己项目的 Node.js 版本 | M07, M11 |
| [Node.js Releases](https://nodejs.org/en/about/previous-releases) | 各版本的 Current / LTS 状态与维护周期 | M01, M11 |
| [Learn Node.js](https://nodejs.org/learn) | 官方学习指南入口，覆盖事件循环、流、HTTP、测试、诊断等主题 | 全年 |
| [The Node.js Event Loop](https://nodejs.org/learn/asynchronous-work/event-loop-timers-and-nexttick) | 事件循环各阶段、定时器与 `process.nextTick()` 的官方讲解 | M01 |
| [Don't Block the Event Loop (or the Worker Pool)](https://nodejs.org/learn/asynchronous-work/dont-block-the-event-loop) | 如何避免阻塞事件循环与线程池 | M01, M09 |
| [The V8 JavaScript Engine](https://nodejs.org/learn/getting-started/the-v8-javascript-engine) | Node.js 官方对 V8 引擎的入门介绍 | M01 |
| [Backpressuring in Streams](https://nodejs.org/learn/modules/backpressuring-in-streams) | 流的背压机制与正确的处理方式 | M03 |
| [Anatomy of an HTTP Transaction](https://nodejs.org/learn/http/anatomy-of-an-http-transaction) | 一次 HTTP 事务在 Node.js `http` 模块中的完整流程 | M04 |
| [Security Best Practices](https://nodejs.org/learn/getting-started/security-best-practices) | Node.js 官方安全最佳实践 | M07 |
| [Discovering Node.js's test runner](https://nodejs.org/learn/test-runner/introduction) | 内置测试运行器（`node:test`）入门 | M08 |
| [Debugging Node.js](https://nodejs.org/learn/getting-started/debugging) | 使用 `--inspect` 等方式调试 Node.js 程序 | M08 |
| [诊断指南：Memory](https://nodejs.org/learn/diagnostics/memory) | 官方内存问题诊断指南 | M08, M09 |
| [诊断指南：Flame Graphs](https://nodejs.org/learn/diagnostics/flame-graphs) | 官方火焰图使用指南 | M09 |
| [诊断指南：Poor Performance](https://nodejs.org/learn/diagnostics/poor-performance) | 官方性能问题排查指南 | M09 |

## 二、V8 / libuv / 事件循环底层

| 名称 | 说明 | 月份 |
|------|------|------|
| [V8 Blog](https://v8.dev/blog) | V8 团队官方博客，讲解编译器、垃圾回收、语言特性等引擎层面的设计 | M01 |
| [V8: Hidden classes](https://v8.dev/docs/hidden-classes) | V8 官方文档对隐藏类（hidden class）的说明 | M01 |
| [Elements kinds in V8](https://v8.dev/blog/elements-kinds) | V8 数组元素种类（elements kinds）及其对性能的影响 | M01 |
| [JavaScript engine fundamentals: Shapes and Inline Caches](https://mathiasbynens.be/notes/shapes-ics) | 引擎如何用 Shapes 与内联缓存（IC）加速属性访问 | M01 |
| [Sparkplug — a non-optimizing JavaScript compiler](https://v8.dev/blog/sparkplug) | V8 的基线编译器 Sparkplug 的设计 | M01 |
| [Maglev — V8's Fastest Optimizing JIT](https://v8.dev/blog/maglev) | V8 的 Maglev 优化 JIT | M01 |
| [Trash talk: the Orinoco garbage collector](https://v8.dev/blog/trash-talk) | V8 垃圾回收器 Orinoco 的设计 | M01, M09 |
| [Code caching for JavaScript developers](https://v8.dev/blog/code-caching-for-devs) | V8 代码缓存如何减少脚本的编译开销 | M01, M09 |
| [Faster async functions and promises](https://v8.dev/blog/fast-async) | V8 如何优化 `async` / `await` 与 Promise | M02 |
| [libuv: Design overview](https://docs.libuv.org/en/v1.x/design.html) | libuv 设计概览：事件循环、handle 与 request | M01 |
| [libuv: Thread pool work scheduling](https://docs.libuv.org/en/v1.x/threadpool.html) | libuv 线程池的任务调度机制 | M01, M09 |
| [Tasks, microtasks, queues and schedules](https://jakearchibald.com/2015/tasks-microtasks-queues-and-schedules/) | 以浏览器为例讲清任务与微任务队列；Node.js 的阶段划分以上面的官方事件循环文章为准 | M01, M02 |
| [MDN: JavaScript 执行模型](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Execution_model) | MDN 对事件循环与执行模型的说明 | M01 |
| [Promises/A+ Specification](https://promisesaplus.com/) | Promise 的行为规范，手写 Promise 的依据 | M02 |
| [MDN: Promise](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise) | Promise 的 API 与语义参考 | M02 |
| [WHATWG Streams Standard](https://streams.spec.whatwg.org/) | Web Streams 规范，对照 Node.js 的流实现阅读 | M03 |
| [MDN: Streams API](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API) | Web Streams 的概念与用法 | M03 |

## 三、Node.js 核心成员与社区博客

### 核心成员

下列作者（Joyee Cheung、Yagiz Nizipli、James M Snell、Matteo Collina）均列于 [nodejs/node README](https://github.com/nodejs/node#tsc-technical-steering-committee) 的 TSC 成员名单中。

| 名称 | 说明 | 月份 |
|------|------|------|
| [Joyee Cheung's Blog](https://joyeecheung.github.io/blog/) | 记录 Node.js 与 V8 的核心实现细节，如 `require(esm)`、启动快照 | M01 |
| [require(esm) in Node.js: from experiment to stability](https://joyeecheung.github.io/blog/2025/12/30/require-esm-in-node-js-from-experiment-to-stability/) | `require(esm)` 从实验到稳定的过程，对照模块系统一章阅读 | M01 |
| [How Node.js and V8 keep each other working](https://joyeecheung.github.io/blog/2026/05/18/how-nodejs-and-v8-keep-each-other-working/) | Node.js 与 V8 之间的协作流程与常见挑战 | M01 |
| [Yagiz Nizipli's Blog](https://www.yagiz.co/) | Node.js 性能与 URL 解析（Ada）相关文章 | M04, M09 |
| [Performance metrics and benchmarking on Node.js](https://www.yagiz.co/performance-metrics-and-benchmarking-nodejs) | Node.js 性能指标与基准测试的做法 | M09 |
| [jasnell.me](https://www.jasnell.me/) | James M Snell 的博客，记录其对 Node.js 的贡献与实验性提案 | M01 |
| [Platformatic Blog](https://blog.platformatic.dev/) | Matteo Collina 等人撰写，围绕 Node.js 性能与生态实践 | M09 |
| [Query Pipelining in node-postgres](https://blog.platformatic.dev/query-pipelining-in-node-postgres-2-3x-throughput-with-one-line-of-code) | node-postgres 查询管线化对吞吐的影响 | M06, M09 |

### 社区博客与清单

| 名称 | 说明 | 月份 |
|------|------|------|
| [Node.js Design Patterns Blog](https://nodejsdesignpatterns.com/blog/) | 同名图书的配套博客，主题为 Node.js 日常开发与最佳实践 | M01–M03 |
| [Node.js race conditions](https://nodejsdesignpatterns.com/blog/node-js-race-conditions) | Node.js 中的竞态条件及其规避 | M02 |
| [JavaScript async iterators](https://nodejsdesignpatterns.com/blog/javascript-async-iterators) | 异步迭代器的用法 | M02, M03 |
| [Node.js stream consumer utilities](https://nodejsdesignpatterns.com/blog/node-js-stream-consumer) | 流的消费工具函数 | M03 |
| [Node.js Path Traversal: Prevention & Security Guide](https://nodejsdesignpatterns.com/blog/nodejs-path-traversal-security) | 路径穿越漏洞的成因与防范 | M07 |
| [Node.js Best Practices](https://github.com/goldbergyoni/nodebestpractices) | 社区维护的 Node.js 最佳实践清单 | 全年 |

## 四、Web 框架与 ORM（M05–M06）

| 名称 | 说明 | 月份 |
|------|------|------|
| [Express: Using middleware](https://expressjs.com/en/guide/using-middleware/) | Express 中间件的类型与执行方式 | M05 |
| [Express: Production best practices — performance and reliability](https://expressjs.com/en/advanced/best-practice-performance/) | Express 生产环境的性能与可靠性实践 | M05, M09 |
| [Express: Production best practices — security](https://expressjs.com/en/advanced/best-practice-security/) | Express 生产环境的安全实践 | M07 |
| [Koa: Guide](https://github.com/koajs/koa/blob/master/docs/guide.md) | Koa 官方指南，含编写中间件、用 `koa-compose` 组合中间件等内容 | M05 |
| [koajs/compose](https://github.com/koajs/compose) | `koa-compose` 源码，洋葱模型中间件组合的实现 | M05 |
| [Fastify: Getting Started](https://fastify.dev/docs/latest/Guides/Getting-Started/) | Fastify 官方入门指南 | M05 |
| [Fastify: Lifecycle](https://fastify.dev/docs/latest/Reference/Lifecycle/) | Fastify 请求生命周期与钩子的执行顺序 | M05 |
| [Fastify: Benchmarks](https://fastify.dev/benchmarks/) | Fastify 官方基准测试页面 | M05 |
| [NestJS: Custom providers](https://docs.nestjs.com/fundamentals/custom-providers) | NestJS 依赖注入的自定义 provider 写法 | M05 |
| [NestJS: Injection scopes](https://docs.nestjs.com/fundamentals/injection-scopes) | provider 的作用域（默认、请求级、瞬态） | M05 |
| [NestJS: Authentication](https://docs.nestjs.com/security/authentication) | NestJS 官方认证示例 | M07 |
| [NestJS: Testing](https://docs.nestjs.com/fundamentals/testing) | NestJS 单元测试与端到端测试 | M08 |
| [NestJS: Microservices](https://docs.nestjs.com/microservices/basics) | NestJS 微服务模块概览 | M10 |
| [Trilon Blog](https://trilon.io/blog) | Trilon Consulting 博客，NestJS 相关文章，作者含 Kamil Mysliwiec | M05 |
| [Prisma Blog](https://www.prisma.io/blog) | Prisma 官方博客，ORM 与数据库相关文章和更新 | M06 |
| [Prisma Data Guide](https://www.prisma.io/dataguide) | Prisma 整理的数据库与数据建模通用指南 | M06 |

> Fastify 没有独立的官方博客页面（`fastify.dev/blog` 返回 404），请直接阅读上面的官方文档。

## 五、HTTP / TLS / 实时通信（M04）

| 名称 | 说明 | 月份 |
|------|------|------|
| [High Performance Browser Networking](https://hpbn.co/) | Ilya Grigorik 的网络性能在线书，涵盖 TCP、TLS、HTTP/2 与 WebSocket 等 | M04 |
| [http2 explained](https://http2-explained.haxx.se/) | HTTP/2 协议详解 | M04 |
| [The Illustrated TLS 1.3 Connection](https://tls13.xargs.org/) | 逐字节展示一次 TLS 1.3 连接 | M04 |
| [MDN: HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP) | MDN 的 HTTP 参考与指南入口 | M04 |
| [MDN: CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) | 跨源资源共享（CORS）详解 | M04, M07 |
| [MDN: HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching) | HTTP 缓存机制 | M09 |
| [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110) | HTTP 语义（方法、状态码、头部）的权威规范 | M04 |
| [RFC 9111: HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111) | HTTP 缓存规范 | M09 |
| [RFC 9112: HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112) | HTTP/1.1 报文格式与连接管理 | M04 |
| [RFC 9113: HTTP/2](https://www.rfc-editor.org/rfc/rfc9113) | HTTP/2 规范 | M04 |
| [RFC 8446: TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446) | TLS 1.3 规范 | M04 |
| [MDN: Using server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) | SSE 的浏览器端用法与事件流格式 | M04 |
| [WHATWG HTML Standard: Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) | SSE 的规范原文（`EventSource` 与事件流解析规则） | M04 |
| [RFC 6455: The WebSocket Protocol](https://www.rfc-editor.org/rfc/rfc6455) | WebSocket 协议规范（握手与帧格式） | M04 |
| [WHATWG WebSockets Standard](https://websockets.spec.whatwg.org/) | 浏览器 `WebSocket` API 的规范 | M04 |
| [MDN: WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API) | WebSocket API 的概念与用法 | M04 |

## 六、认证授权与安全（M07）

| 名称 | 说明 | 月份 |
|------|------|------|
| [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/) | OWASP 安全备忘单总入口 | M07 |
| [OWASP: Node.js Security](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html) | 面向 Node.js 的安全备忘单 | M07 |
| [OWASP: Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) | 认证实现的安全要点 | M07 |
| [OWASP: Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) | 口令存储（哈希算法与参数）建议 | M07 |
| [OWASP: Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) | 会话管理的安全要点 | M07 |
| [OWASP: OAuth2](https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html) | OAuth 2.0 的安全实践 | M07 |
| [OWASP: REST Security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html) | REST API 的安全要点 | M07 |
| [OWASP Top 10](https://owasp.org/projects/top-ten) | Web 应用最常见的十类安全风险 | M07 |
| [OWASP API Security Top 10](https://api-security.owasp.org/) | API 场景下最常见的安全风险 | M07 |
| [RFC 6749: OAuth 2.0 Authorization Framework](https://www.rfc-editor.org/rfc/rfc6749) | OAuth 2.0 核心规范 | M07 |
| [RFC 7636: PKCE](https://www.rfc-editor.org/rfc/rfc7636) | OAuth 2.0 授权码流程的 PKCE 扩展 | M07 |
| [RFC 9700: Best Current Practice for OAuth 2.0 Security](https://www.rfc-editor.org/rfc/rfc9700) | OAuth 2.0 安全最佳实践（BCP） | M07 |
| [RFC 7519: JSON Web Token (JWT)](https://www.rfc-editor.org/rfc/rfc7519) | JWT 规范 | M07 |
| [RFC 8725: JWT Best Current Practices](https://www.rfc-editor.org/rfc/rfc8725) | JWT 安全最佳实践 | M07 |
| [RFC 9068: JWT Profile for OAuth 2.0 Access Tokens](https://www.rfc-editor.org/rfc/rfc9068) | 用 JWT 作为 OAuth 2.0 访问令牌的规范 | M07 |

## 七、数据库、缓存与队列（M06）

| 名称 | 说明 | 月份 |
|------|------|------|
| [PostgreSQL Documentation](https://www.postgresql.org/docs/current/) | PostgreSQL 官方文档（当前版本） | M06 |
| [PostgreSQL: Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html) | 事务隔离级别与并发行为 | M06 |
| [Use The Index, Luke](https://use-the-index-luke.com/) | SQL 索引与查询调优在线书 | M06 |
| [MongoDB Manual](https://www.mongodb.com/docs/manual/) | MongoDB 官方手册 | M06 |
| [Mongoose Documentation](https://mongoosejs.com/docs/) | Mongoose 官方文档 | M06 |
| [Redis Documentation](https://redis.io/docs/latest/) | Redis 官方文档 | M06 |
| [Distributed Locks with Redis](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/) | Redis 官方对分布式锁（Redlock）的说明 | M06 |
| [How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) | Martin Kleppmann 对 Redlock 的分析，与上一篇对照阅读 | M06, M10 |
| [BullMQ Documentation](https://docs.bullmq.io/) | BullMQ 官方文档 | M06 |

## 八、测试、调试与性能（M08–M09）

| 名称 | 说明 | 月份 |
|------|------|------|
| [The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html) | 测试金字塔的实践指南 | M08 |
| [The Testing Trophy and Testing Classifications](https://kentcdodds.com/blog/the-testing-trophy-and-testing-classifications) | Testing Trophy 与测试分类，与测试金字塔对照阅读 | M08 |
| [Node.js Testing Best Practices](https://github.com/goldbergyoni/nodejs-testing-best-practices) | Node.js 测试最佳实践与示例 | M08 |
| [Chrome DevTools: Fix memory problems](https://developer.chrome.com/docs/devtools/memory-problems) | DevTools 内存问题排查（堆快照、分配分析等）的官方文档；Node.js 进程可通过 `--inspect` 接入 DevTools | M08, M09 |
| [Flame Graphs (Brendan Gregg)](https://www.brendangregg.com/flamegraphs.html) | 火焰图的提出者对其原理与用法的讲解 | M09 |
| [Google SRE Book: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) | 监控的基本原则，含「四个黄金信号」 | M09 |
| [Google SRE Book 目录](https://sre.google/sre-book/table-of-contents/) | 免费在线阅读的 SRE 全书 | M09, M12 |
| [OpenTelemetry for JavaScript: Node.js](https://opentelemetry.io/docs/languages/js/getting-started/nodejs/) | 在 Node.js 应用中接入 OpenTelemetry 的入门指南 | M09, M10 |
| [Prometheus: Metric and label naming](https://prometheus.io/docs/practices/naming/) | 指标与标签命名规范 | M09 |
| [Prometheus: Metric types](https://prometheus.io/docs/concepts/metric_types/) | Counter、Gauge、Histogram、Summary 四种指标类型 | M09 |

## 九、微服务与事件驱动（M10）

| 名称 | 说明 | 月份 |
|------|------|------|
| [microservices.io: Patterns](https://microservices.io/patterns/) | Chris Richardson 整理的微服务模式目录 | M10 |
| [Pattern: Saga](https://microservices.io/patterns/data/saga.html) | 用 Saga 管理跨服务的数据一致性 | M10 |
| [Pattern: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html) | 事务性发件箱：保证数据库写入与消息发布一致 | M10 |
| [Martin Fowler: Microservices](https://martinfowler.com/articles/microservices.html) | 微服务架构风格的经典文章 | M10 |
| [Martin Fowler: CQRS](https://martinfowler.com/bliki/CQRS.html) | CQRS 模式简介 | M10 |
| [Martin Fowler: Circuit Breaker](https://martinfowler.com/bliki/CircuitBreaker.html) | 熔断器模式简介 | M10 |
| [Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency) | Stripe 对 API 幂等性设计的讲解 | M10 |
| [gRPC Documentation](https://grpc.io/docs/) | gRPC 官方文档 | M10 |
| [gRPC: Node.js](https://grpc.io/docs/languages/node/) | gRPC 官方的 Node.js 指南 | M10 |
| [Protocol Buffers Documentation](https://protobuf.dev/) | Protocol Buffers 官方文档 | M10 |
| [Apache Kafka Documentation](https://kafka.apache.org/documentation/) | Kafka 官方文档 | M10 |

## 十、DevOps 与系统设计（M11–M12）

| 名称 | 说明 | 月份 |
|------|------|------|
| [Docker: Building best practices](https://docs.docker.com/build/building/best-practices/) | Docker 官方的镜像构建最佳实践 | M11 |
| [docker-node: Best Practices](https://github.com/nodejs/docker-node/blob/main/docs/BestPractices.md) | Node.js 官方 Docker 镜像仓库中的最佳实践文档 | M11 |
| [Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) | Deployment 的概念与滚动更新 | M11 |
| [Kubernetes: Liveness, Readiness and Startup Probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/) | 配置存活、就绪与启动探针 | M11 |
| [GitHub Actions: Building and testing Node.js](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs) | 用 GitHub Actions 构建并测试 Node.js 项目 | M11 |
| [GitHub Actions: Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use) | GitHub Actions 的安全使用参考 | M11 |
| [The Twelve-Factor App](https://12factor.net/) | 云原生应用的十二条设计原则 | M11, M12 |
| [System Design Primer](https://github.com/donnemartin/system-design-primer) | 大规模系统设计的学习资料合集 | M12 |

> 链接最后核对：2026-12-11
