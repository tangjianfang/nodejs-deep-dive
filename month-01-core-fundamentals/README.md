# Month 01 — Node.js 核心基础与底层原理

## 📅 时间：2025年2月

## 🎯 本月目标

- 深入理解 V8 引擎工作原理
- 彻底搞懂 Event Loop 六个阶段
- 掌握 Node.js 模块系统底层机制

## 📝 学习进度


| 任务            | 状态 | 完成日期   |
| --------------- | ---- | ---------- |
| V8 引擎原理     | ✅   | 2025-02-11 |
| Event Loop 深入 | ✅   | 2025-02-28 |
| 模块系统分析    | ✅   | 2025-02-28 |
| 手写 require()  | ✅   | 2025-02-28 |
| 分享 PPT 准备   | ✅   | 2025-02-28 |

## 📂 目录结构

```
month-01-core-fundamentals/
├── README.md
├── notes/
│   ├── v8-engine.md              # V8 引擎原理
│   ├── event-loop.md             # Event Loop 六阶段
│   ├── module-system.md          # CommonJS / ESM 模块机制
│   └── scripts/
│       ├── demo-jit-warmup.js    # JIT 预热演示
│       ├── demo-hidden-class.js  # Hidden Class 演示
│       ├── demo-ic.js            # Inline Cache 演示
│       ├── demo-my-require.js    # 手写 require 实现
│       └── data/                 # 性能分析数据
└── sharing/
    └── slides.md
```

## 学习资源

- [Node.js 官方文档](https://nodejs.org/en/docs)
- [Node.js Event Loop 指南](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick)
- [V8 官方博客](https://v8.dev/blog)
- [Node.js Modules 文档（CommonJS）](https://nodejs.org/api/modules.html)
- [Node.js ECMAScript Modules 文档（ESM）](https://nodejs.org/api/esm.html)
