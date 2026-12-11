# Node.js 调试与性能分析

## 1. --inspect 调试

```bash
# 启动调试模式
node --inspect app.js             # 监听 127.0.0.1:9229（默认）
node --inspect=0.0.0.0:9229 app.js # ⚠️ 绑定公网地址不安全：能连上调试端口就等于能在进程里执行任意代码
node --inspect-brk app.js         # 在第一行暂停（调试启动问题）
# 远程调试请用 SSH 隧道：ssh -L 9229:127.0.0.1:9229 user@host，不要直接暴露端口

# Chrome DevTools: chrome://inspect
# VSCode: launch.json
{
  "type": "node",
  "request": "attach",
  "port": 9229,
  "restart": true
}
```

---

## 2. 内存泄漏诊断

### 2.1 常见泄漏模式

```javascript
// ❌ 泄漏 1：全局缓存无上限
const cache = {};
function getUser(id) {
  if (!cache[id]) cache[id] = fetchUser(id); // 永远增长！
  return cache[id];
}

// ❌ 泄漏 2：EventEmitter 未清理监听器
const emitter = new EventEmitter();
function setupListener() {
  emitter.on('data', handleData); // 每次调用都增加监听器！
}

// ❌ 泄漏 3：闭包持有大对象
function createHandler() {
  const HUGE_BUFFER = Buffer.alloc(50 * 1024 * 1024); // 50MB
  return function handler(req) {
    // HUGE_BUFFER 永远不会被 GC
    console.log(HUGE_BUFFER.length);
  };
}
```

### 2.2 诊断工具

```javascript
// 监控内存使用
setInterval(() => {
  const used = process.memoryUsage();
  console.log({
    heapUsed:  `${(used.heapUsed  / 1024 / 1024).toFixed(1)} MB`,
    heapTotal: `${(used.heapTotal / 1024 / 1024).toFixed(1)} MB`,
    rss:       `${(used.rss       / 1024 / 1024).toFixed(1)} MB`,
    external:  `${(used.external  / 1024 / 1024).toFixed(1)} MB`,
  });
}, 5000);

// Heap Snapshot（Chrome DevTools 分析）
const v8 = require('v8');
const snapshot = v8.writeHeapSnapshot(); // 写入 .heapsnapshot 文件（同步，会阻塞事件循环，需要额外内存）
```

```bash
# 线上无需改代码即可抓快照
node --heapsnapshot-signal=SIGUSR2 app.js   # 收到 SIGUSR2 时写快照（Linux/macOS：kill -USR2 <pid>）
node --heapsnapshot-near-heap-limit=3 app.js # 堆接近上限（OOM 前）自动写快照，最多 3 次
node --heap-prof app.js                      # 采样式堆分配 profile（.heapprofile），看"谁在分配"
```

---

## 3. CPU 性能分析

```bash
# 方法 1: --cpu-prof（推荐的内置方式，v22.4+ / v20.16+ 起为稳定特性）
node --cpu-prof app.js
# 进程退出时在当前目录生成 CPU.<日期>.<pid>...cpuprofile
# → 用 Chrome DevTools（Performance / Profiler）或 VS Code 直接打开，可看火焰图
# 可选：--cpu-prof-dir=./prof  --cpu-prof-name=app.cpuprofile

# 方法 1b: --prof（V8 原生 tick profiler，文本报告）
node --prof app.js
# 运行一段时间后 Ctrl+C，生成 isolate-*.log
node --prof-process isolate-*.log > profile.txt

# 方法 2: clinic.js
npm install -g clinic
clinic flame -- node app.js  # 火焰图
clinic bubbleprof -- node app.js  # 异步分析
clinic doctor -- node app.js  # 综合诊断
```

```javascript
// 方法 3: Performance API
const { performance, PerformanceObserver } = require('perf_hooks');

const observer = new PerformanceObserver((list) => {
  list.getEntries().forEach((entry) => {
    console.log(`${entry.name}: ${entry.duration.toFixed(2)}ms`);
  });
});
observer.observe({ entryTypes: ['measure'] });

performance.mark('start');
// ... 要测量的代码 ...
performance.mark('end');
performance.measure('my-operation', 'start', 'end');
```

---

## 4. 异步堆栈追踪

```bash
# 异步调用栈：Node.js 12+（V8 7.3+）默认就有 "zero-cost async stack traces"，
# 对 await 链自动补全 `at async fn (...)` 帧，不需要任何 flag
# （注：不存在 --async-context 这个选项；裸回调 / 手写 .then 链仍然会丢栈）

# 更好的错误堆栈（TypeScript / 打包产物的源码映射）：
# 内置 --enable-source-maps（v12.12+），不再需要 source-map-support（该包已多年未更新）
node --enable-source-maps app.js
```

---

## 5. 实践 Checklist

- [ ] 用 `--inspect-brk` 在 Chrome DevTools 中调试 Node.js 代码
- [ ] 运行 `demo-memory-leak.js`，用 Heap Snapshot 找到泄漏对象
- [ ] 用 `--cpu-prof`（或 `--prof`）生成 CPU profile，找出热点函数
- [ ] 用 `process.memoryUsage()` 监控内存增长趋势
