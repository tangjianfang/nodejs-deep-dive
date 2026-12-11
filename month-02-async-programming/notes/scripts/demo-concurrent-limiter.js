/**
 * 🚦 demo-concurrent-limiter.js
 * 并发控制器：限制最大并发数
 * 附：零依赖的迷你 pMap 与迷你优先级队列（演示 p-map / p-queue 的原理）
 *
 * 运行：node demo-concurrent-limiter.js
 */

'use strict';

// ─────────────────────────────────────────────
// 1. 核心实现：ConcurrentLimiter
// ─────────────────────────────────────────────

class ConcurrentLimiter {
  #maxConcurrent;
  #active = 0;
  #queue = [];
  #completed = 0;
  #failed = 0;

  constructor(maxConcurrent = 5) {
    if (maxConcurrent < 1) throw new RangeError('maxConcurrent must be >= 1');
    this.#maxConcurrent = maxConcurrent;
  }

  /**
   * 添加一个任务（返回 Promise）
   * @param {() => Promise} fn 任务函数
   * @param {{ timeout?: number }} options
   */
  add(fn, { timeout } = {}) {
    return new Promise((resolve, reject) => {
      const task = { fn, resolve, reject, timeout };
      this.#queue.push(task);
      this.#next();
    });
  }

  #next() {
    if (this.#active >= this.#maxConcurrent || this.#queue.length === 0) return;

    this.#active++;
    const { fn, resolve, reject, timeout } = this.#queue.shift();
    console.log(`  [limiter] active=${this.#active} queue=${this.#queue.length}`);

    let task = Promise.resolve().then(() => fn());

    // 超时包装
    if (timeout) {
      task = Promise.race([
        task,
        new Promise((_, r) =>
          setTimeout(() => r(new Error(`Task timeout after ${timeout}ms`)), timeout)
        ),
      ]);
    }

    task.then(
      (value) => {
        this.#completed++;
        resolve(value);
      },
      (reason) => {
        this.#failed++;
        reject(reason);
      }
    ).finally(() => {
      this.#active--;
      this.#next(); // 完成一个，提取下一个
    });
  }

  get stats() {
    return {
      active: this.#active,
      queued: this.#queue.length,
      completed: this.#completed,
      failed: this.#failed,
    };
  }
}

// ─────────────────────────────────────────────
// 2. 模拟任务
// ─────────────────────────────────────────────

function simulateApiCall(id, delayMs) {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve({ id, data: `result-${id}`, time: delayMs });
    }, delayMs);
  });
}

// ─────────────────────────────────────────────
// 3. 演示
// ─────────────────────────────────────────────

async function main() {
  const TOTAL_TASKS = 20;
  const MAX_CONCURRENT = 3;

  console.log(`\n📊 并发控制器演示`);
  console.log(`任务总数: ${TOTAL_TASKS}`);
  console.log(`最大并发: ${MAX_CONCURRENT}`);
  console.log('─'.repeat(50));

  // ── 对比 1：无限制并发 ───────────────────────
  console.log('\n❌ 无限制并发（Promise.all）:');
  const unlimited_start = Date.now();
  const tasks = Array.from({ length: TOTAL_TASKS }, (_, i) =>
    simulateApiCall(i, 100 + Math.random() * 50)
  );
  await Promise.all(tasks);
  console.log(`   耗时: ${Date.now() - unlimited_start}ms（同时发起${TOTAL_TASKS}个请求）`);

  // ── 对比 2：限流并发 ─────────────────────────
  console.log(`\n✅ 限流并发（最多 ${MAX_CONCURRENT} 个）:`);
  const limiter = new ConcurrentLimiter(MAX_CONCURRENT);
  const limited_start = Date.now();

  const results = await Promise.all(
    Array.from({ length: TOTAL_TASKS }, (_, i) =>
      limiter.add(() => simulateApiCall(i, 100 + Math.random() * 50))
    )
  );

  const duration = Date.now() - limited_start;
  console.log(`   耗时: ${duration}ms`);
  console.log(`   完成任务: ${results.length}个`);
  console.log(`   最终统计:`, limiter.stats);

  // ── 验证并发数精确性 ─────────────────────────
  console.log('\n🔍 验证并发数精确性:');
  const precisionLimiter = new ConcurrentLimiter(MAX_CONCURRENT);
  let maxObservedConcurrent = 0;
  let currentConcurrent = 0;

  await Promise.all(
    Array.from({ length: 15 }, (_, i) =>
      precisionLimiter.add(async () => {
        currentConcurrent++;
        maxObservedConcurrent = Math.max(maxObservedConcurrent, currentConcurrent);
        await new Promise((r) => setTimeout(r, 50));
        currentConcurrent--;
        return i;
      })
    )
  );

  console.log(`   最大观测并发数: ${maxObservedConcurrent}`);
  console.log(`   设定最大并发数: ${MAX_CONCURRENT}`);
  console.log(`   验证结果: ${maxObservedConcurrent <= MAX_CONCURRENT ? '✅ PASS' : '❌ FAIL'}`);

  // ── 超时测试 ─────────────────────────────────
  console.log('\n⏱️  超时测试:');
  const timeoutLimiter = new ConcurrentLimiter(5);
  const tasks2 = [
    timeoutLimiter.add(() => simulateApiCall(1, 50), { timeout: 200 }),   // 成功
    timeoutLimiter.add(() => simulateApiCall(2, 50), { timeout: 200 }),   // 成功
    timeoutLimiter.add(() => simulateApiCall(3, 500), { timeout: 200 }),  // 超时
  ];

  const settled = await Promise.allSettled(tasks2);
  settled.forEach(({ status, value, reason }, i) => {
    const icon = status === 'fulfilled' ? '✅' : '❌';
    const msg = status === 'fulfilled' ? `id=${value.id}` : reason.message;
    console.log(`   任务${i + 1}: ${icon} ${status} - ${msg}`);
  });
}

// ─────────────────────────────────────────────
// 4. 迷你 pMap：有界并发的 map（零依赖，演示 p-map 的原理）
// ─────────────────────────────────────────────

const PMAP_SKIP = Symbol('pMapSkip'); // 对应 p-map 的 pMapSkip：mapper 返回它 → 结果里不放这一项

/**
 * 原理：启动 min(concurrency, 元素数) 个 worker，每个 worker 循环"领下一个下标 → 执行 → 写入 results[下标]"。
 * 任意时刻最多 concurrency 个 mapper 在跑；结果按下标写入，所以顺序与 input 一致，和谁先完成无关。
 */
async function miniPMap(input, mapper, { concurrency = Infinity, stopOnError = true } = {}) {
  if (concurrency !== Infinity && !(Number.isInteger(concurrency) && concurrency >= 1)) {
    throw new TypeError('concurrency must be an integer >= 1 or Infinity');
  }
  const items = Array.from(input);
  const results = new Array(items.length);
  const failures = []; // stopOnError: false 时收集 { index, error }
  let nextIndex = 0;
  let stopped = false;

  async function worker() {
    while (!stopped && nextIndex < items.length) {
      const index = nextIndex++;
      try {
        results[index] = await mapper(await items[index], index);
      } catch (error) {
        if (stopOnError) {
          stopped = true; // 不再领新任务；已经在跑的 mapper 不会被取消
          throw error;
        }
        failures.push({ index, error });
      }
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (failures.length > 0) {
    failures.sort((a, b) => a.index - b.index); // 按 input 顺序，而不是失败的先后顺序
    throw new AggregateError(failures.map((f) => f.error), `${failures.length} mapper(s) failed`);
  }
  return results.filter((value) => value !== PMAP_SKIP);
}

// ─────────────────────────────────────────────
// 5. 迷你优先级队列（零依赖，演示 p-queue 的原理）
// ─────────────────────────────────────────────

/**
 * 原理：等待区是"按优先级排好序"的数组 + pending 计数；有空位或任务完成时，从队首取下一个。
 * - priority 越大越先出队；同优先级按添加顺序（FIFO）
 * - 优先级只影响"还在排队"的任务，已经在运行的不受影响
 */
class MiniPriorityQueue {
  #concurrency;
  #pending = 0;
  #waiting = [];
  #paused = false;
  #idleWaiters = [];

  constructor({ concurrency = 1 } = {}) {
    this.#concurrency = concurrency;
  }

  add(fn, { priority = 0 } = {}) {
    return new Promise((resolve, reject) => {
      // 从队尾往前找插入位置：遇到优先级 >= 自己的就停（保证同优先级 FIFO）
      let i = this.#waiting.length;
      while (i > 0 && this.#waiting[i - 1].priority < priority) i--;
      this.#waiting.splice(i, 0, { fn, priority, resolve, reject });
      this.#tryStart();
    });
  }

  pause() { this.#paused = true; } // 只是不再启动新任务，已在运行的继续
  start() { this.#paused = false; this.#tryStart(); }

  get size() { return this.#waiting.length; }   // 排队中的任务数
  get pending() { return this.#pending; }       // 运行中的任务数

  onIdle() {
    if (this.#isIdle()) return Promise.resolve();
    return new Promise((resolve) => this.#idleWaiters.push(resolve));
  }

  #isIdle() {
    return this.#waiting.length === 0 && this.#pending === 0;
  }

  #tryStart() {
    while (!this.#paused && this.#pending < this.#concurrency && this.#waiting.length > 0) {
      const { fn, resolve, reject } = this.#waiting.shift();
      this.#pending++;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          this.#pending--;
          this.#tryStart(); // 完成一个，再取下一个
          if (this.#isIdle()) this.#idleWaiters.splice(0).forEach((r) => r());
        });
    }
  }
}

// ─────────────────────────────────────────────
// 6. 演示：迷你 pMap 与迷你优先级队列
//    断言只比较"事件先后顺序"和宽松的并发区间，不依赖精确耗时
// ─────────────────────────────────────────────

async function demoPMapAndQueue() {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const check = (label, ok) => console.log(`   ${ok ? '✅ PASS' : '❌ FAIL'} ${label}`);

  console.log('\n' + '─'.repeat(50));
  console.log('\n📦 迷你 pMap（对应 p-map）');

  // ── 并发上限 + 结果顺序 ──────────────────────
  let current = 0;
  let maxObserved = 0;
  const ids = Array.from({ length: 10 }, (_, i) => i);
  const doubled = await miniPMap(ids, async (n) => {
    current++;
    maxObserved = Math.max(maxObserved, current);
    await sleep(n % 3 === 0 ? 30 : 5); // 故意让完成顺序和 input 顺序不一致
    current--;
    return n * 2;
  }, { concurrency: 3 });
  check(`最大并发 ${maxObserved}（应在 2~3 之间）`, maxObserved >= 2 && maxObserved <= 3);
  check('结果顺序与 input 一致', doubled.join() === ids.map((n) => n * 2).join());

  // ── pMapSkip ─────────────────────────────────
  const odds = await miniPMap([1, 2, 3, 4], async (n) => (n % 2 ? n : PMAP_SKIP), { concurrency: 2 });
  check(`PMAP_SKIP：结果 [${odds}] 不含被跳过的项（长度比 input 短）`, odds.join() === '1,3');

  // ── stopOnError: true（默认）─────────────────
  const started = [];
  const firstError = await miniPMap([0, 1, 2, 3, 4, 5], async (n) => {
    started.push(n);
    await sleep(n === 1 ? 5 : 30);
    if (n === 1) throw new Error('boom-1');
    return n;
  }, { concurrency: 3 }).catch((e) => e);
  check(`stopOnError=true：reject 为首个错误 (${firstError.message})`, firstError.message === 'boom-1');
  check(`stopOnError=true：出错后不再启动新任务 (started=[${started}])`, started.join() === '0,1,2');

  // ── stopOnError: false ───────────────────────
  const aggregated = await miniPMap([0, 1, 2, 3, 4, 5], async (n) => {
    await sleep(n === 1 ? 40 : 5); // err-4 比 err-1 先失败
    if (n === 1 || n === 4) throw new Error(`err-${n}`);
    return n;
  }, { concurrency: 3, stopOnError: false }).catch((e) => e);
  const errorNames = aggregated.errors?.map((e) => e.message).join();
  check(
    `stopOnError=false：AggregateError.errors 按 input 顺序 [${errorNames}]`,
    aggregated instanceof AggregateError && errorNames === 'err-1,err-4'
  );

  // ── 分块（chunk）vs 有界并发 ─────────────────
  const durations = [100, 20, 20, 20, 100, 20, 20, 20]; // 每批 4 个，每批各有 1 个慢任务
  const trace = async (runAll) => {
    const events = [];
    await runAll(async (i) => {
      events.push(`start:${i}`);
      await sleep(durations[i]);
      events.push(`end:${i}`);
    });
    return events;
  };
  const chunked = await trace(async (task) => {
    for (let i = 0; i < durations.length; i += 4) {
      await Promise.all(durations.slice(i, i + 4).map((_, j) => task(i + j)));
    }
  });
  const pooled = await trace((task) => miniPMap(durations, (_, i) => task(i), { concurrency: 4 }));
  const before = (events, a, b) => events.indexOf(a) < events.indexOf(b);
  check('分块：第 2 批要等第 1 批最慢的任务结束才开始（end:0 早于 start:4）', before(chunked, 'end:0', 'start:4'));
  check('有界并发：有任务完成就立刻补位（start:4 早于 end:0）', before(pooled, 'start:4', 'end:0'));

  console.log('\n🎫 迷你优先级队列（对应 p-queue）');

  // ── 优先级 ───────────────────────────────────
  const queue = new MiniPriorityQueue({ concurrency: 1 });
  const order = [];
  const job = (name) => async () => {
    order.push(name);
    await sleep(5);
  };
  queue.add(job('A'));                    // 队列空闲，立刻开始运行
  queue.add(job('B'));                    // priority 0
  queue.add(job('C'), { priority: 5 });
  queue.add(job('D'), { priority: 5 });   // 与 C 同优先级：按添加顺序
  queue.add(job('E'), { priority: -1 });
  queue.add(job('F'), { priority: 100 }); // 最后加入、优先级最高，但 A 已经在运行，只能排在 A 之后
  await queue.onIdle();
  check(`执行顺序 ${order.join('')}（期望 AFCDBE）`, order.join('') === 'AFCDBE');

  // ── pause / start ────────────────────────────
  const paused = new MiniPriorityQueue({ concurrency: 2 });
  paused.pause();
  let ran = false;
  const result = paused.add(async () => {
    ran = true;
    return 'ok';
  });
  await sleep(20);
  check('pause()：暂停期间任务留在队列里，不会启动', !ran && paused.size === 1 && paused.pending === 0);
  paused.start();
  check(`start()：恢复后任务执行并返回结果 (${await result})`, ran);
}

main().then(demoPMapAndQueue).catch(console.error);
