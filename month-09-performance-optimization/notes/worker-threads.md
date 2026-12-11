# Worker Threads 深度解析

## 1. Node.js 并发模型

```
单线程（默认）:
  Main Thread ─── Event Loop ─── V8 ─── libuv
                      │
                      ├── 网络 I/O（epoll / kqueue / IOCP，不占线程池）
                      └── fs / dns.lookup / crypto / zlib 的异步 API（交给 libuv 线程池，默认 4 线程）

Worker Threads（CPU 密集型）:
  Main Thread ─┬─ Worker 1 ─ V8 (独立堆)
               ├─ Worker 2 ─ V8
               └─ Worker 3 ─ V8
  
  通信: postMessage（复制）或 SharedArrayBuffer（共享）
```

---

## 2. 什么时候用 Worker Threads？

| 场景 | 推荐方案 |
|------|---------|
| 图片/视频处理 | Worker Thread |
| 自定义的密集计算（JS 实现的加密 / 压缩 / 校验等）| Worker Thread |
| 内置 crypto 的 pbkdf2 / scrypt / argon2 / randomBytes | 用异步版本即可（已在 libuv 线程池执行；`*Sync` 版本才会阻塞）|
| JSON 大文件解析 | Worker Thread（注意 postMessage 结构化克隆本身的拷贝开销）|
| 机器学习推理 | Worker Thread |
| 文件 I/O | 默认即可（libuv 线程池）|
| HTTP 请求 | 默认即可（非阻塞）|

---

## 3. 基本用法

```javascript
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

if (isMainThread) {
  // 主线程
  const worker = new Worker(__filename, {
    workerData: { numbers: [1, 2, 3, 4, 5] },
  });

  worker.on('message', result => console.log('结果:', result));
  worker.on('error', err => console.error('错误:', err));
  worker.on('exit', code => console.log('退出代码:', code));
} else {
  // Worker 线程
  const { numbers } = workerData;
  const sum = numbers.reduce((a, b) => a + b, 0);
  parentPort.postMessage({ sum });
}
```

> 线程之间想直接对话（不经过主线程转发），可用 `worker_threads.postMessageToThread(threadId, value)`
> （v22.5+ / v20.19+，目前稳定性为 1.1 Active development，仅作了解）；
> 需要广播可用 `BroadcastChannel`。

---

## 4. Worker Pool 模式

```javascript
const { Worker } = require('worker_threads');
const os = require('os');

class WorkerPool {
  // os.availableParallelism()（v18.14+）是官方给出的"默认并行度"估计，推荐用它代替 os.cpus().length
  constructor(workerFile, poolSize = os.availableParallelism()) {
    this._workerFile = workerFile;
    this._workers = [];
    this._queue = [];
    this._available = [];

    for (let i = 0; i < poolSize; i++) this._spawn();
  }

  _spawn() {
    const worker = new Worker(this._workerFile);
    worker.on('message', (result) => {
      const { resolve } = worker._currentTask;
      worker._currentTask = null;
      this._available.push(worker);
      resolve(result);
      this._runNext();
    });
    worker.on('error', (err) => {
      // 'error' 表示 Worker 里抛出了未捕获异常，该 Worker 已经终止，不能再放回池里
      const task = worker._currentTask;
      worker._currentTask = null;
      this._workers = this._workers.filter(w => w !== worker);
      if (task) task.reject(err);
      this._spawn();       // 补一个新 Worker，保持池大小
      this._runNext();
    });
    this._workers.push(worker);
    this._available.push(worker);
  }

  run(data) {
    return new Promise((resolve, reject) => {
      this._queue.push({ data, resolve, reject });
      this._runNext();
    });
  }

  _runNext() {
    if (this._queue.length === 0 || this._available.length === 0) return;
    const task   = this._queue.shift();
    const worker = this._available.shift();
    worker._currentTask = task;
    worker.postMessage(task.data);
  }

  async destroy() {
    await Promise.all(this._workers.map(w => w.terminate()));
  }
}
```

---

## 5. SharedArrayBuffer & Atomics

```javascript
// 主线程和 Worker 共享内存（零拷贝）
const sharedBuffer = new SharedArrayBuffer(4 * Int32Array.BYTES_PER_ELEMENT);
const sharedArray  = new Int32Array(sharedBuffer);

// 原子操作，线程安全
Atomics.add(sharedArray, 0, 1);     // 原子 ++
Atomics.load(sharedArray, 0);        // 原子读
Atomics.store(sharedArray, 0, 100); // 原子写

// 等待/通知（类似 mutex）
Atomics.wait(sharedArray, 0, 0);     // 若 [0] 当前等于 0 就阻塞，直到被 notify 唤醒（或超时）
Atomics.notify(sharedArray, 0, 1);   // 通知一个等待的线程
// ⚠️ Atomics.wait 会阻塞当前线程：放在 Worker 里用；主线程用它会冻结事件循环，
//    主线程请改用非阻塞的 Atomics.waitAsync()（返回 Promise）
```

---

## 6. 实践 Checklist

- [ ] 运行 `demo-worker-threads.js`，对比单线程与多线程 Fibonacci
- [ ] 实现一个简单的 WorkerPool，并行处理图片缩放任务
- [ ] 用 SharedArrayBuffer 实现线程间共享计数器
- [ ] 测量大 JSON 文件解析移到 Worker 后的主线程响应时间改善
