# 🛠️ 推荐工具

> 按用途分组；「月份」对应 [ROADMAP 月份导航](../ROADMAP.md#toc)（M01 核心基础 → M12 综合项目）。
> 所列 GitHub 项目在 2026-12-11 核对时均未归档，且最近一次推送不早于 2025-05；说明只写工具是做什么的，具体能力以各自官方文档为准。
> 文章与规范见 [blogs.md](blogs.md)，书籍见 [books.md](books.md)。

## 一、Node.js 版本管理

| 名称 | 说明 | 月份 |
|------|------|------|
| [nvm](https://github.com/nvm-sh/nvm) | 管理多个 Node.js 版本的 POSIX 兼容 bash 脚本（macOS / Linux / WSL） | M01 起 |
| [nvm-windows](https://github.com/nvm-windows/nvm) | Windows 上的 Node.js 版本管理器，与上面的 nvm 是互相独立的项目 | M01 起 |
| [fnm](https://github.com/Schniz/fnm) | 用 Rust 编写的 Node.js 版本管理器，主打快速、简单 | M01 起 |
| [mise](https://mise.jdx.dev/) | 通用的开发工具版本管理器，可管理 [Node.js 版本](https://mise.jdx.dev/lang/node.html) | M01 起 |

> [Volta](https://github.com/volta-cli/volta) 的 README 已声明项目不再维护，并建议迁移到 mise，因此不再推荐新用户使用。

## 二、调试与性能分析

| 名称 | 说明 | 月份 |
|------|------|------|
| [Chrome DevTools](https://developer.chrome.com/docs/devtools) | 浏览器内置的调试与分析面板；Node.js 进程用 `--inspect` 启动后可接入，见 [Debugging Node.js](https://nodejs.org/learn/getting-started/debugging) | M08, M09 |
| [Node.js Inspector 模块文档](https://nodejs.org/api/inspector.html) | `node:inspector` 的官方 API 文档，可在代码中使用 V8 Inspector | M08, M09 |
| [Flame Graphs 官方指南](https://nodejs.org/learn/diagnostics/flame-graphs) | Node.js 官方的火焰图诊断指南 | M09 |
| [0x](https://github.com/davidmarkclements/0x) | 一条命令为 Node.js 进程生成交互式火焰图，用于定位热点路径 | M09 |
| [autocannon](https://github.com/mcollina/autocannon) | 用 Node.js 编写的 HTTP/1.1 压测工具 | M08, M09 |
| [k6](https://grafana.com/docs/k6/latest/) | 现代化的压测工具，用 JavaScript 编写测试脚本（[源码](https://github.com/grafana/k6)） | M09 |
| [h2load (nghttp2)](https://nghttp2.org/documentation/h2load-howto.html) | nghttp2 自带的 HTTP/2 压测工具，[手册页](https://nghttp2.org/documentation/h2load.1.html) | M04, M09 |

## 三、可观测性

| 名称 | 说明 | 月份 |
|------|------|------|
| [pino](https://getpino.io/) | 主打低开销的 JSON 日志库（[源码](https://github.com/pinojs/pino)） | M09 |
| [Prometheus client for Node.js](https://github.com/prometheus/client_js) | 在 Node.js 中暴露 Prometheus 指标。npm 包名现为 `@prometheus-io/client`，此前以 `prom-client` 发布，该旧包在 npm 上已标记弃用 | M09 |
| [OpenTelemetry JS](https://opentelemetry.io/docs/languages/js/) | OpenTelemetry 的 JavaScript 实现，用于给应用接入分布式追踪与指标（[源码](https://github.com/open-telemetry/opentelemetry-js)） | M09, M10 |
| [Prometheus](https://prometheus.io/docs/introduction/overview/) | 监控系统与时序数据库 | M09 |
| [Grafana](https://grafana.com/docs/grafana/latest/) | 可视化平台，可对接 Prometheus 等数据源展示指标、日志与链路 | M09 |
| [Jaeger](https://www.jaegertracing.io/) | CNCF 的分布式链路追踪平台 | M10 |

## 四、测试

| 名称 | 说明 | 月份 |
|------|------|------|
| [node:test](https://nodejs.org/api/test.html) | Node.js 内置的测试运行器 | M08 |
| [Vitest](https://vitest.dev/) | 由 Vite 驱动的测试框架 | M08 |
| [Jest](https://jestjs.io/) | 常用的 JavaScript 测试框架 | M08 |
| [c8](https://github.com/bcoe/c8) | 基于 Node.js 内置能力输出覆盖率报告，可与 Istanbul 的 reporter 配合 | M08 |
| [supertest](https://github.com/forwardemail/supertest) | 基于 superagent 的 HTTP 服务测试库（原 `ladjs/supertest`，现由 forwardemail 维护） | M05, M07, M08 |
| [nock](https://github.com/nock/nock) | Node.js 的 HTTP 服务模拟库 | M08 |
| [undici MockAgent](https://github.com/nodejs/undici/blob/main/docs/docs/api/MockAgent.md) | undici 提供的 `MockAgent`，拦截经 undici 发出的 HTTP 请求并返回预设响应（[undici 文档](https://undici.nodejs.org/)） | M08 |
| [Testcontainers for Node.js](https://node.testcontainers.org/) | 在测试中按需启动一次性的数据库等 Docker 容器（[源码](https://github.com/testcontainers/testcontainers-node)） | M06, M08 |

## 五、网络、HTTPS 与实时通信调试

| 名称 | 说明 | 月份 |
|------|------|------|
| [curl](https://curl.se/) | 命令行传输工具，调试 HTTP / HTTPS 的首选；配套电子书 [Everything curl](https://everything.curl.dev/) | M04 |
| [Wireshark](https://www.wireshark.org/) | 开源网络协议分析器，用于抓包并逐层查看流量（[文档](https://www.wireshark.org/docs/)） | M04 |
| [OpenSSL `req`](https://docs.openssl.org/master/man1/openssl-req/) | 生成证书请求与自签名证书的命令，可用于搭建本地 HTTPS 环境 | M04, M07 |
| [step CLI (smallstep)](https://smallstep.com/docs/step-cli/) | 处理 X.509 证书、JWT 等的命令行工具（[源码](https://github.com/smallstep/cli)） | M04, M07 |
| [wscat](https://github.com/websockets/wscat) | 命令行 WebSocket 客户端，用于调试 WebSocket 服务 | M04 |
| [websocat](https://github.com/vi/websocat) | 类似 netcat / curl 的 WebSocket 命令行客户端 | M04 |
| [jwt.io](https://jwt.io/) | JWT 在线调试器，可解码、校验、生成令牌。注意不要把生产环境的真实令牌粘贴到任何在线工具里 | M07 |

## 六、安全扫描

| 名称 | 说明 | 月份 |
|------|------|------|
| [npm audit](https://docs.npmjs.com/cli/commands/npm-audit) | npm 内置的依赖漏洞审计命令 | M07, M11 |
| [OSV-Scanner](https://google.github.io/osv-scanner/) | 基于 [osv.dev](https://osv.dev) 漏洞数据的依赖漏洞扫描器（[源码](https://github.com/google/osv-scanner)） | M07, M11 |
| [Trivy](https://trivy.dev/) | 扫描容器镜像、代码仓库、Kubernetes 等中的漏洞、错误配置与密钥泄漏（[源码](https://github.com/aquasecurity/trivy)） | M11, M12 |
| [Gitleaks](https://github.com/gitleaks/gitleaks) | 在代码仓库中查找泄漏的密钥 | M07, M11 |
| [ZAP (Zed Attack Proxy)](https://github.com/zaproxy/zaproxy) | 开源 Web 应用安全扫描器，用于开发和测试阶段发现漏洞 | M07 |

## 七、容器与 Kubernetes

| 名称 | 说明 | 月份 |
|------|------|------|
| [Docker Compose](https://docs.docker.com/compose/) | 用一个文件编排本地多容器环境 | M11 |
| [dive](https://github.com/wagoodman/dive) | 逐层查看 Docker 镜像内容，分析镜像体积 | M11 |
| [hadolint](https://github.com/hadolint/hadolint) | Dockerfile 静态检查工具 | M11 |
| [kind](https://kind.sigs.k8s.io/) | 在 Docker 容器中运行本地 Kubernetes 集群 | M11 |
| [minikube](https://minikube.sigs.k8s.io/docs/) | 在本机运行本地 Kubernetes 集群，用于学习与测试 | M11 |
| [kubectl](https://kubernetes.io/docs/reference/kubectl/) | Kubernetes 命令行工具的官方参考 | M11 |

## 八、API 与数据库调试

| 名称 | 说明 | 月份 |
|------|------|------|
| [Bruno](https://www.usebruno.com/) | 开源的 API 调试客户端（[文档](https://docs.usebruno.com/)） | M05, M10 |
| [Postman](https://www.postman.com/) | 商业 API 平台，提供图形界面的请求调试（[文档](https://learning.postman.com/docs/)） | M05, M10 |
| [grpcurl](https://github.com/fullstorydev/grpcurl) | 面向 gRPC 服务的命令行调用工具，类似 cURL | M10 |
| [Prisma Studio](https://www.prisma.io/docs/studio/getting-started) | 浏览与编辑 Prisma 项目数据库记录的可视化工具 | M06 |
| [RedisInsight](https://redis.io/insight/) | Redis 官方图形界面（[源码](https://github.com/redis/RedisInsight)） | M06 |
| [MongoDB Compass](https://www.mongodb.com/products/tools/compass) | MongoDB 图形界面（[源码](https://github.com/mongodb-js/compass)） | M06 |
| [Bull Board](https://github.com/felixmosh/bull-board) | Bull / BullMQ 队列的 Web 面板，可查看任务状态 | M06 |

## 维护状态说明

以下是核对时发现、因而未列入推荐的情况，供阅读笔记时参考：

- **clinic.js**：仓库 `clinicjs/node-clinic` 最近一次推送为 2024-09，其子项目（doctor、flame、bubbleprof）为 2023 年，近两年没有更新；可改用上面的 0x、Chrome DevTools 与官方 Flame Graphs 指南。
- **mkcert**：最近一次发版为 2022-04，默认分支最近一次提交为 2024-04（README 修订）；本地 HTTPS 证书可改用 OpenSSL 或 step CLI。
- **Volta**：见第一节，官方已声明不再维护。

> 链接最后核对：2026-12-11
