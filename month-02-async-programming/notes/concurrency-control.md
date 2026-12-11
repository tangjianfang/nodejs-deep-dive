# 🚦 并发控制模式

> 目标：**在 Node.js 中，如何安全地"多任务并发"而不搞垮系统？**

---

## 目录

1. 四种并发模式速览
2. 串行执行 — 最简单的"不并发"
3. 并行执行 — 全速并跑的陷阱
4. 限流并发 — p-limit 原理实现
5. 批处理 — p-map（有界并发 map、错误聚合、分块）
6. 队列 — p-queue（优先级、暂停/恢复、速率限制、取消）
7. AbortController — 取消长时间运行的异步
8. AsyncLocalStorage — 异步上下文追踪
9. 指数退避重试
10. Checklist

---

## 1. 四种并发模式速览

| 模式 | API | 特点 | 适用场景 |
|------|-----|------|----------|
| 串行 | `for...of` + `await` | 按顺序，慢但安全 | 有副作用的操作、数据库写入 |
| 全并行 | `Promise.all` | 全速，可能打爆资源 | 无关联的读操作，数量可控 |
| 限流 | `p-limit` | 同时最多 N 个 | API 调用、数据库连接池 |
| 优先级队列 | `p-queue` | 有序、可暂停 | 任务调度、后台工作 |

> 对数组做"有界并发 map"见第 5 节（`p-map`），`p-queue` 的完整用法见第 6 节。

---

## 2. 串行执行

```js
// for...of + await = 串行（前一个完成才运行下一个）
async function processItems(items) {
  for (const item of items) {
    await process(item); // 必须等
  }
}

// ⚠️ 陷阱：forEach 不会等待 async
items.forEach(async (item) => {
  await process(item); // forEach 不关心这个 Promise！
});
// 上面的 await 没有意义，所有任务实际上是"同时启动的"

// 同样的陷阱：.map() + forEach
const promises = items.map(async (item) => {
  // 这里是并行的（见下面并行执行）
  return await process(item);
});
await Promise.all(promises); // 正确收集结果
```

**串行的性能代价**：
- 10 个任务，每个 100ms → 串行需要 1000ms
- 全并行需要 ≈100ms
- 限流 3 并发需要 ≈400ms

---

## 3. 全并行 & 陷阱

```js
// ✅ 正确并行
const results = await Promise.all(items.map((item) => process(item)));

// ❌ 如果 items 有 10000 条？同时发 10000 个网络请求
// → 数据库连接池耗尽、目标 API 被 DDoS、内存溢出
```

---

## 4. 限流并发（p-limit 原理）

```js
// 自实现限流 - 核心原理
function createLimit(concurrency) {
  let active = 0;
  const queue = [];

  return function limit(fn) {
    return new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
  };

  function next() {
    if (active >= concurrency || queue.length === 0) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve(fn())
      .then(resolve, reject)
      .finally(() => {
        active--;
        next(); // 完成一个，再取下一个
      });
  }
}

// 使用
const limit = createLimit(3); // 最多 3 个并发

const results = await Promise.all(
  urls.map((url) => limit(() => fetch(url).then(r => r.json())))
);
```

> 完整实现见 `scripts/demo-concurrent-limiter.js`

---

## 5. 批处理 — p-map

> 实测版本：`p-map@7.1.2`（Node >=18，纯 ESM），示例在 Node v24.4.1 上验证。

**解决什么问题**：`Promise.all(items.map(fn))` 会把所有任务同时发出去（见第 3 节）。`p-map` 是它的"带并发上限"版本：对一批数据做异步 map，同时最多跑 `concurrency` 个，结果仍按输入顺序返回。

**原理一句话**：和第 4 节的 `createLimit` 同源——任务队列 + 活跃计数 + 完成一个就拉取下一个；区别是 `pMap` 按下标把结果写进数组，所以顺序与输入一致，和谁先完成无关。

```js
import pMap from 'p-map';

const users = await pMap(
  userIds,
  async (id, index) => {                    // mapper(element, index)
    const res = await fetch(`https://api.example.com/users/${id}`);
    return res.json();
  },
  { concurrency: 5 }                        // 同时最多 5 个 mapper 在跑
);
// users[i] 对应 userIds[i]，即使后面的请求先完成
```

```js
// 原理（简化版，没有 stopOnError / pMapSkip；完整版见 scripts/demo-concurrent-limiter.js 的 miniPMap）
async function miniPMap(items, mapper, { concurrency = Infinity } = {}) {
  const results = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {           // 领下一个下标
      const i = next++;
      results[i] = await mapper(items[i], i); // 按下标写入 → 顺序与输入一致
    }
  }

  // N 个 worker 同时循环 = 任意时刻最多 N 个 mapper 在跑
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}
```

**选项与导出**

| 选项 / 导出 | 默认 | 说明 |
|------|------|------|
| `concurrency` | `Infinity` | 同时 pending 的 mapper 数，须为 ≥1 的整数或 `Infinity`，否则抛 `TypeError`（实测 `0`、`1.5`、`'2'` 都抛）。**忘了配 = `Promise.all`** |
| `stopOnError` | `true` | 首个 mapper 失败是否立刻 reject，见下文"错误处理" |
| `signal` | — | `AbortSignal`；abort 后 `pMap` 以 `AbortError`（`DOMException`）reject，且不再启动新的 mapper |
| `pMapSkip` | — | mapper 返回它 → 这一项不进结果数组 |
| `pMapStop` | — | mapper 返回它 → 像 `break` 一样停止迭代，只返回它之前的结果 |
| `pMapSettled` | — | 类似 `Promise.allSettled`：不会因 mapper 报错而 reject，返回 `{ status, value / reason }` 数组 |
| `pMapIterable` | — | 返回异步迭代器，边产出边消费，可配 `backpressure`；默认按输入顺序产出 |

- `mapper(element, index)` 可以返回值或 Promise（同步函数也行）。**mapper 拿不到 `signal`**（实测只有 2 个参数），要中断在跑的任务，得在闭包里自己用同一个 `AbortSignal`。
- `input` 可以是数组、任意 Iterable 或 AsyncIterable（实测 async generator 可用）；input 里的 Promise 会先被 `await`，再传给 mapper。

```js
import pMap, { pMapSkip } from 'p-map';

const odds = await pMap([1, 2, 3, 4], async (n) => (n % 2 ? n : pMapSkip), { concurrency: 2 });
// → [1, 3]  结果比输入短，下标不再一一对应！
```

**与 `Promise.all(arr.map())` 的区别**

| | `Promise.all(arr.map(fn))` | `pMap(arr, fn, { concurrency: n })` |
|---|---|---|
| 并发 | 全部同时启动（实测 10 个任务峰值并发 = 10） | 峰值 ≤ n（实测 n=3 时峰值 = 3） |
| 结果顺序 | 与输入一致 | 与输入一致（实测完成顺序 10/20/30ms，结果仍按输入顺序） |
| 首个失败后 | reject，其余任务照跑 | reject，**不再启动**还没开始的任务；已经在跑的照跑 |
| 拿到全部错误 | 不行 | `stopOnError: false` → `AggregateError` |

**错误处理与聚合**

```js
// ① 默认 stopOnError: true — 首个失败立刻 reject
// ② stopOnError: false — 全部跑完，再用 AggregateError 汇总
try {
  await pMap(ids, fetchOne, { concurrency: 3, stopOnError: false });
} catch (e) {
  if (e instanceof AggregateError) {
    for (const err of e.errors) console.error(err); // 按 input 顺序，不是失败的先后顺序
  }
}
```

实测要点（`[1..6]`，`concurrency: 3`，2 号任务抛错）：
- `stopOnError: true`：捕获到错误时只有 1、2、3 启动过，4~6 不再启动；但 1、3 **已经在跑，仍会跑完**，不会被取消。
- `stopOnError: false`：全部跑完才 reject；`e.errors` 只含失败项，**成功项的结果拿不到**（`e.message` 为空字符串）。需要"部分成功"就用 `pMapSettled`，或在 mapper 里 `try/catch` 后返回 `{ ok: false, error }`。

**分块（chunk）vs 有界并发 map**

```js
// 分块：批内并行、批间串行，每批要等最慢的那个
for (let i = 0; i < items.length; i += 4) {
  await Promise.all(items.slice(i, i + 4).map(fn));
}

// 有界并发：任何一个完成，立刻补位
await pMap(items, fn, { concurrency: 4 });
```

| | 分块 | 有界并发 map |
|---|---|---|
| 调度 | 木桶效应：批内有慢任务，其余并发槽空转 | 槽位不空转 |
| 耗时（8 个任务 `[100,20,20,20,100,20,20,20]` ms，每批 / 并发 = 4） | 理论 200ms，实测约 216ms | 理论 120ms，实测约 140ms |
| 适用 | 批本身就是业务单位：一次 `INSERT` 1000 行、调用批量接口、每批之后要提交 checkpoint / 事务边界 | 任务彼此独立，只想控制同时在跑多少：HTTP 请求、文件读写 |

两者可以组合：先按业务切成批，再用 `pMap` 并发处理多个批。

**常见坑**

1. **纯 ESM**：`p-map` 没有 CommonJS 导出。CommonJS 里用动态 `import()`：
   ```js
   // .cjs 或没有 "type": "module" 的 .js
   const { default: pMap } = await import('p-map'); // 须在 async 函数内
   ```
   Node ≥ 22.12 起 `require('p-map')` 也能用（无顶层 await 的 ESM；22.13 起不再有实验警告），但拿到的是命名空间对象，要用 `.default`（实测 `typeof require('p-map').default === 'function'`）；22.0~22.11 只能用动态 `import()`。
2. **input 里放"已经在跑的 Promise"**：`pMap(urls.map((u) => fetch(u)), ...)` 里 `fetch` 在传入前就发出去了，`concurrency` 管不住。input 放数据，异步动作放 mapper。
3. **`concurrency` 不是速率**：它限制"同时在跑几个"，不限制"每秒启动几个"。要限速用 `p-queue` 的 `interval` / `intervalCap`（见第 6 节）。
4. **CPU 密集的同步 mapper 不会因并发变快**：单线程里还是一个接一个算，要用 `worker_threads`（见 M09）。
5. **结果全部驻留内存**：输入很大且结果不需要一次性拿到时，用 `pMapIterable` 配合 `for await` 边产出边消费。

> 零依赖的 `miniPMap`（含 `stopOnError`、`PMAP_SKIP`、AggregateError 与分块对比）见 `scripts/demo-concurrent-limiter.js`。

---

## 6. 队列 — p-queue

> 实测版本：`p-queue@10.0.0`（Node >=22，纯 ESM），示例在 Node v24.4.1 上验证。

**解决什么问题**：`p-limit` / `p-map` 只回答"同时最多几个"。真实的后台任务调度还需要**优先级**、**暂停 / 恢复**、**速率限制**（每秒最多 N 次）、**超时**、**取消**，以及"什么时候全部做完"的通知。`p-queue` 是进程内存里的"带并发上限的任务队列"，把这些放在一起。

**原理一句话**：还是第 4 节那套——等待队列（按优先级有序）+ 活跃计数（`pending`）+ 任务结束后从队首拉下一个；暂停、速率窗口、`concurrency` 都只是"能不能启动下一个"这个判断上的额外条件。

```js
import PQueue from 'p-queue';

const queue = new PQueue({ concurrency: 2 });

// add() 返回的 Promise 在任务"完成"时才 settle，值是 fn 的返回值（不是入队时）
const users = await Promise.all(ids.map((id) => queue.add(() => fetchUser(id))));
// 结果与 ids 顺序一致；同时最多 2 个 fetchUser 在跑

await queue.onIdle(); // 排队区空 且 没有运行中的任务
```

`add()` 的 `fn` 可以是同步函数（实测 `add(() => 42)` 得到 `42`）；`queue.addAll([fn1, fn2])` 等价于对每个函数调用 `add`，按顺序返回全部结果。

**构造选项**

| 选项 | 默认 | 说明 |
|------|------|------|
| `concurrency` | `Infinity` | 同时运行的任务数，整数 ≥1 或 `Infinity`；运行时可改：`queue.concurrency = 3`（实测） |
| `autoStart` | `true` | `false` 时 `add` 的任务不启动，直到 `queue.start()`（实测） |
| `timeout` | 无 | 任务**开始运行后**允许的毫秒数；单个任务可用 `add(fn, { timeout })` 覆盖 |
| `interval` + `intervalCap` | `0` + `Infinity` | 速率限制：每个 `interval` 毫秒内最多**启动** `intervalCap` 个任务 |
| `strict` | `false` | `true` = 滑动窗口，需非零 `interval` + 有限 `intervalCap`（README 的说明；本次只验证选项可用，未验证窗口边界行为） |

`add(fn, options)` 的选项：`priority`（默认 `0`）、`id`、`timeout`、`signal`。

**优先级**

```js
const queue = new PQueue({ concurrency: 1 });

queue.add(() => run('A'));                    // 队列空闲 → 立刻开始运行
queue.add(() => run('B'));                    // priority 0
queue.add(() => run('C'), { priority: 5 });
queue.add(() => run('D'), { priority: 5 });   // 与 C 同优先级：按添加顺序
queue.add(() => run('E'), { priority: -1 });
queue.add(() => run('F'), { priority: 100 }); // 最后加入、优先级最高
// 实测执行顺序：A F C D B E
```

- 数值越大越先执行；同优先级 FIFO。
- **优先级只影响还在排队的任务**：A 已经在运行，F 再高也不会抢占，只能排在 A 之后。
- 排队中的任务可以改优先级：`queue.add(fn, { id: 'x' })` 之后 `queue.setPriority('x', 5)`（实测生效）。

**速率限制**

```js
// 每 1000ms 最多启动 2 个任务；和 concurrency 是两个互相独立的限制
const queue = new PQueue({ interval: 1000, intervalCap: 2 });
```

实测 `interval: 100, intervalCap: 2` 加入 5 个任务，启动时刻落在第 0、0、1、1、2 个窗口。默认是固定窗口，窗口边界附近可能出现突发；需要严格不超限用 `strict: true`。

**暂停 / 恢复**

```js
queue.pause();   // 不再启动新任务；已经在运行的继续跑完
queue.start();   // 恢复
```

实测（`concurrency: 1`，任务 1 运行中 `pause()`）：任务 1 正常结束，任务 2 一直留在队列（`size=1, pending=0`），`start()` 之后才执行。

**等待：`onEmpty` / `onIdle` / `onSizeLessThan`**

| 方法 | 何时 resolve | 实测（3 个任务，`concurrency: 1`） |
|------|------|------|
| `onSizeLessThan(n)` | 排队数 < n | `n=2` 时 resolve 于 `size=1, pending=1` |
| `onEmpty()` | 排队区空了（最后一个已开始，仍可能在跑） | `size=0, pending=1` |
| `onIdle()` | 排队区空 且 没有运行中的任务 | `size=0, pending=0` |

它们都是**一次性**的 Promise；要"每次空闲都通知"用下面的 `idle` 事件。`onSizeLessThan` 用来做生产者侧的背压：

```js
for (const job of hugeJobList) {
  await queue.onSizeLessThan(100);            // 排队数达到 100 就在这里等，避免内存里堆积海量任务
  queue.add(() => handle(job)).catch(logError);
}
await queue.onIdle();
```

**超时与取消**

```js
const queue = new PQueue({ concurrency: 2, timeout: 5000 });

try {
  // fn 的第一个参数是 { signal }：把它传给 fetch，超时 / 取消时才能真正中止请求
  await queue.add(({ signal }) => fetch(url, { signal }));
} catch (e) {
  if (e.name === 'TimeoutError') console.log('任务超时');
}
```

```js
const controller = new AbortController();
const job = queue.add(({ signal }) => doWork(signal), { signal: controller.signal });
controller.abort();
```

| 场景 | 实测行为 |
|------|------|
| 超时 | `add()` 以 `TimeoutError` reject，并发槽立刻释放（`pending=0`）；**任务本身不会被杀**，不处理 `signal` 就继续跑完。计时从任务开始运行起算，不含排队时间 |
| 排队中 `abort()` | 任务移出队列，`fn` 不会执行，`add()` 以 `AbortError` reject；`abort(new Error('x'))` 则 reject 为该 error 本身 |
| 运行中 `abort()` | `add()` 立刻 reject、并发槽释放，但 `fn` 继续跑完——`fn` 要自己监听 `signal` |
| `queue.clear()` | 清空排队区，这些任务的 `add()` 以 `AbortError` reject；运行中的任务不受影响 |
| 没有 `signal` 也没有 `timeout` | `fn` 收到的是 `{ signal: undefined }` |

> ⚠️ 判断超时要用 `e.name === 'TimeoutError'`。README 示例写的是 `instanceof TimeoutError`，但在 Node v24.4.1 + p-queue 10.0.0 实测为 `false`（v24.4.1 上 `class X extends DOMException` 的实例 `instanceof X` 本身就是 `false`；更新的 Node 版本未验证）；按 `name` 判断可靠，也能匹配 `AbortSignal.timeout()` 抛出的错误。

**错误与事件**

任务抛错时：`add()` 的 Promise reject，**队列继续处理后面的任务**（实测抛错任务之后的任务仍成功），同时触发 `error` 事件。

```js
// 队列是 EventTarget：用 addEventListener，不是 EventEmitter 的 .on()
queue.addEventListener('error', (e) => logger.error(e.detail));      // detail = 错误
queue.addEventListener('completed', (e) => logger.info(e.detail));   // detail = 返回值
queue.addEventListener('idle', () => logger.info('全部完成'));        // 每次变空闲都触发
```

| 事件 | 触发时机 |
|------|------|
| `add` | 每次有任务加入 |
| `active` | 每个任务开始运行 |
| `completed` | 任务成功完成（`event.detail` 为结果） |
| `error` | 任务抛错 / 超时 / 运行中被 abort（`event.detail` 为错误） |
| `next` | 每个任务结束（无论成败） |
| `empty` / `idle` / `pendingZero` | 排队区空 / 空且无运行任务 / 无运行任务 |
| `rateLimit` / `rateLimitCleared` | 进入 / 离开被速率限制的状态 |

实测 3 个任务（1 个抛错）：`add=3 active=3 completed=2 error=1 idle=1 next=3`；`typeof queue.on === 'undefined'`。

**常见坑**

1. **`add()` 返回的 Promise 必须处理**：`error` 事件监听器不会"吃掉"这个 rejection。实测 `queue.add(async () => { throw new Error('x') })` 没有 `catch`，进程以未处理的 rejection 退出（exit code 1）。统一写 `queue.add(fn).catch(...)`，或放进 `try/await`。
2. **`await` 每个 `add()` 会把队列变成串行**：`for (...) await queue.add(...)` 要等上一个完成才会加入下一个，与 `concurrency` 无关（实测 `concurrency: 4` 峰值并发 = 1）。先全部 `add`，再 `Promise.all` / `onIdle()`。
3. **优先级不抢占**：只改变排队中任务的顺序，已在运行的不受影响（见上）。
4. **超时 / abort 只释放并发槽，不会杀任务**：要真正中止，必须把 `signal` 传给底层 API（`fetch`、`timers/promises` 等）。
5. **纯 ESM**：用法同第 5 节（动态 `import('p-queue')`，或 Node ≥ 22.12 的 `require(...).default`）。
6. **只存在于内存**：进程退出任务就丢，没有持久化、重试、跨进程。需要这些请看 [BullMQ 与队列](../../month-06-database-integration/notes/bullmq-and-queues.md)。

**选型**

| 需求 | 选择 |
|------|------|
| 对数组做有界并发 map，要结果有序 | `p-map` |
| 零散任务，只需并发上限 | `p-limit`（第 4 节） |
| 优先级 / 暂停 / 速率限制 / 超时 / 取消 / 事件 | `p-queue` |
| 跨进程、持久化、重试、延迟任务 | BullMQ（Redis） |

```js
// 原理（简化版）：有序等待区 + pending 计数 + 完成后拉取下一个
add(fn, { priority = 0 } = {}) {
  return new Promise((resolve, reject) => {
    let i = this.#waiting.length;
    while (i > 0 && this.#waiting[i - 1].priority < priority) i--; // 同优先级保持 FIFO
    this.#waiting.splice(i, 0, { fn, priority, resolve, reject });
    this.#tryStart();
  });
}

#tryStart() {
  while (!this.#paused && this.#pending < this.#concurrency && this.#waiting.length > 0) {
    const { fn, resolve, reject } = this.#waiting.shift();
    this.#pending++;
    Promise.resolve().then(fn).then(resolve, reject).finally(() => {
      this.#pending--;
      this.#tryStart(); // 完成一个，再取下一个
    });
  }
}
```

> 完整的零依赖 `MiniPriorityQueue`（含 `pause` / `start` / `onIdle`）与可运行断言见 `scripts/demo-concurrent-limiter.js`。

---

## 7. AbortController — 取消异步操作

```js
// 创建可取消的请求
const controller = new AbortController();

try {
  const response = await fetch('https://example.com/slow-endpoint', {
    // 手动取消 + 5 秒超时：任意一个触发都会中止请求
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
  });
  return await response.json();
} catch (e) {
  if (e.name === 'TimeoutError') {
    console.log('请求超时');              // AbortSignal.timeout 触发
  } else if (e.name === 'AbortError') {
    console.log('Request was aborted');    // controller.abort() 触发
  } else {
    throw e;
  }
}

// 手动取消
controller.abort();
// ⚠️ 若写成 controller.abort(new Error('x'))，fetch 会直接以这个 reason reject，
//    e.name 就不再是 'AbortError'，上面的判断会漏掉
```

**取消 setTimeout / setInterval**：
```js
function createCancellableDelay(ms) {
  const controller = new AbortController();
  const promise = new Promise((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    controller.signal.addEventListener('abort', () => {
      clearTimeout(id);
      reject(controller.signal.reason ?? new Error('aborted'));
    });
  });
  return { promise, abort: () => controller.abort() };
}
```

> Node.js 内置了更省事的写法：`import { setTimeout as sleep } from 'node:timers/promises'; await sleep(1000, undefined, { signal });`，被取消时以 `AbortError`（`code: 'ABORT_ERR'`）reject。

---

## 8. AsyncLocalStorage — 异步上下文

```js
import { AsyncLocalStorage } from 'node:async_hooks';

const requestStore = new AsyncLocalStorage();

// 中间件：在请求开始时建立上下文
function requestMiddleware(req, res, next) {
  const store = { requestId: crypto.randomUUID(), startTime: Date.now() };
  // run() 中的所有异步代码都能访问这个 store
  requestStore.run(store, next);
}

// 任意深度的调用都能获取 requestId，无需传参
function logQuery(sql) {
  const store = requestStore.getStore();
  console.log(`[${store?.requestId ?? 'no-context'}] Query: ${sql}`);
}

async function userService(userId) {
  logQuery(`SELECT * FROM users WHERE id = ${userId}`);
  // ...
}

// Express 使用示例
app.use(requestMiddleware);
app.get('/users/:id', async (req, res) => {
  // requestId 可从 AsyncLocalStorage 获取，不需要显式传入
  const user = await userService(req.params.id); // logQuery 能访问到 requestId
  res.json(user);
});
```

> 完整链路追踪实现见 `scripts/demo-async-local-storage.js`

---

## 9. 指数退避重试

```js
async function withRetry(fn, { maxAttempts = 3, baseDelay = 300, jitter = true } = {}) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt === maxAttempts) throw e;

      const delay = baseDelay * Math.pow(2, attempt - 1); // 指数退避
      const actualDelay = jitter
        ? delay + Math.random() * delay * 0.3  // 加抖动，避免惊群
        : delay;

      console.log(`Attempt ${attempt} failed, retrying in ${actualDelay}ms...`);
      await new Promise((r) => setTimeout(r, actualDelay));
    }
  }
}

// 使用
const data = await withRetry(
  () => fetch('/api/unstable-endpoint').then(r => r.json()),
  { maxAttempts: 5, baseDelay: 500 }
);
```

---

## 10. Checklist

- [ ] 区分 `Promise.all` vs 串行 `for...of` + `await` 的性能与安全性权衡
- [ ] 能手写一个 `createLimit(n)` 函数（基于队列 + active 计数器）
- [ ] 能说清 `Promise.all(arr.map())` 与 `pMap(..., { concurrency })` 的区别，以及"分块"与"有界并发 map"的取舍
- [ ] 知道 `stopOnError` 的两种模式：默认首错即停（已启动的任务不会被取消），`false` 时等全部结束并用 `AggregateError` 汇总
- [ ] 知道 `p-queue` 的优先级只影响排队中的任务，超时 / abort 只释放并发槽而不会终止任务
- [ ] 知道 `p-map` / `p-queue` 是纯 ESM（CommonJS 用动态 `import()`），且 `queue.add()` 返回的 Promise 一定要处理
- [ ] 理解 `AsyncLocalStorage.run()` 创建异步上下文的机制
- [ ] 能实现带 jitter 的指数退避重试函数
- [ ] 知道 `forEach(async)` 的陷阱以及正确的替代方式
