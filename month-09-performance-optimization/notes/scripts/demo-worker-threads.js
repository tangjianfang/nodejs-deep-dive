/**
 * demo-worker-threads.js
 * Worker Threads 实战：CPU 密集型任务（Fibonacci）及 Worker Pool
 */

'use strict';

const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os');

// ─── Worker 代码（在 Worker 线程中执行）────────────────────────────────────────

if (!isMainThread) {
  function fib(n) {
    if (n <= 1) return n;
    return fib(n - 1) + fib(n - 2);
  }

  function isPrime(n) {
    if (n < 2) return false;
    for (let i = 2; i <= Math.sqrt(n); i++) if (n % i === 0) return false;
    return true;
  }

  // 统一的任务入口：返回值会被包进 { result } 发回主线程
  function runTask(task, data) {
    if (task === 'fibonacci') return fib(data.n);
    if (task === 'primes') {
      // 统计 [start, limit] 区间内的素数（start 缺省为 2），便于把区间切成多段并行
      let count = 0, largest = 0;
      for (let i = Math.max(2, data.start || 2); i <= data.limit; i++) {
        if (isPrime(i)) { count++; largest = i; }
      }
      return { count, largest };
    }
    throw new Error(`unknown task: ${task}`);
  }

  if (workerData.task === '__pool__') {
    // 池化 Worker：常驻，反复接收主线程发来的任务，不退出
    parentPort.on('message', ({ task, data }) => {
      try {
        parentPort.postMessage({ result: runTask(task, data) });
      } catch (err) {
        parentPort.postMessage({ error: err.message });
      }
    });
  } else {
    // 一次性 Worker：执行 workerData 里的任务，发回结果后结束
    parentPort.postMessage({ result: runTask(workerData.task, workerData.data) });
    process.exit(0);
  }

  return; // 不再往下执行主线程代码
}

// ─── 主线程代码 ────────────────────────────────────────────────────────────────

function runInWorker(task, data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: { task, data } });
    worker.once('message', ({ result }) => resolve(result));
    worker.once('error',   reject);
  });
}

// ─── Worker Pool ──────────────────────────────────────────────────────────────

class WorkerPool {
  constructor(size = os.availableParallelism()) {
    this._queue    = [];
    this._workers  = [];
    this._free     = [];

    for (let i = 0; i < size; i++) {
      this._spawnWorker();
    }
  }

  _spawnWorker() {
    // 复用同一个文件；'__pool__' 让 Worker 常驻并通过 postMessage 接收任务
    const worker = new Worker(__filename, { workerData: { task: '__pool__', data: {} } });

    worker.on('message', ({ result, error }) => {
      const task = worker._currentTask;
      if (!task) return;
      worker._currentTask = null;
      this._free.push(worker);
      this._runNext();
      if (error) task.reject(new Error(error));
      else       task.resolve(result);
    });

    worker.on('error', (err) => {
      // Worker 抛出未捕获异常后已终止：从池里移除，拒绝它手上的任务，再补一个新的
      const task = worker._currentTask;
      worker._currentTask = null;
      this._workers = this._workers.filter(w => w !== worker);
      this._free    = this._free.filter(w => w !== worker);
      if (task) task.reject(err);
      this._spawnWorker();
      this._runNext();
    });

    this._workers.push(worker);
    this._free.push(worker);
  }

  run(task, data) {
    return new Promise((resolve, reject) => {
      this._queue.push({ task, data, resolve, reject });
      this._runNext();
    });
  }

  _runNext() {
    if (!this._queue.length || !this._free.length) return;
    const { task, data, resolve, reject } = this._queue.shift();
    const worker = this._free.shift();
    worker._currentTask = { resolve, reject };
    worker.postMessage({ task, data });
  }

  async destroy() {
    await Promise.all(this._workers.map(w => w.terminate()));
  }
}

// ─── Demo 1：单线程 vs Worker Thread 对比 ─────────────────────────────────────

async function demoFibonacciComparison() {
  console.log('=== Demo 1：Fibonacci 单线程 vs Worker Thread ===\n');

  function fibSync(n) {
    if (n <= 1) return n;
    return fibSync(n - 1) + fibSync(n - 2);
  }

  const N = 42;

  // 单线程（阻塞事件循环）
  console.log(`计算 fib(${N}) 单线程...`);
  let start = Date.now();
  const syncResult = fibSync(N);
  const syncTime   = Date.now() - start;
  console.log(`  结果: ${syncResult}, 耗时: ${syncTime}ms`);
  console.log(`  ⚠️  期间事件循环被完全阻塞！`);

  // Worker Thread（不阻塞）
  console.log(`\n计算 fib(${N}) Worker Thread...`);

  // 检测事件循环是否被阻塞
  let ticks = 0;
  const tickTimer = setInterval(() => ticks++, 10);

  start = Date.now();
  const [workerResult] = await Promise.all([
    runInWorker('fibonacci', { n: N }),
    sleep(1), // 模拟其他 I/O
  ]);
  const workerTime = Date.now() - start;
  clearInterval(tickTimer);

  console.log(`  结果: ${workerResult}, 耗时: ${workerTime}ms`);
  console.log(`  ✅ 事件循环运行了 ${ticks} 次 tick（未被阻塞）`);
}

// ─── Demo 2：并行计算（多个 Worker）──────────────────────────────────────────

async function demoParallelComputation() {
  console.log('\n=== Demo 2：并行计算素数 ===\n');

  const LIMIT = 3000000;
  const CPU   = Math.min(os.availableParallelism(), 4);

  // 串行
  console.log(`串行找 1-${LIMIT} 的素数（单 Worker）...`);
  let start = Date.now();
  const serialResult = await runInWorker('primes', { limit: LIMIT });
  const serialTime   = Date.now() - start;
  console.log(`  找到 ${serialResult.count} 个素数，耗时: ${serialTime}ms`);

  // 并行（把 [1, LIMIT] 切成 CPU 段，每段交给一个 Worker）
  console.log(`\n并行找 1-${LIMIT} 的素数（${CPU} 个 Worker）...`);
  const chunkSize = Math.ceil(LIMIT / CPU);
  start = Date.now();

  const chunks = Array.from({ length: CPU }, (_, i) => ({
    start: i * chunkSize + 1,                      // 各段首尾相接、互不重叠
    end:   Math.min((i + 1) * chunkSize, LIMIT),
  }));

  const results = await Promise.all(
    chunks.map(c => runInWorker('primes', { start: c.start, limit: c.end }))
  );
  const parallelTime = Date.now() - start;
  const total = results.reduce((sum, r) => sum + r.count, 0);
  console.log(`  完成，共 ${total} 个素数（与串行结果一致: ${total === serialResult.count}），耗时: ${parallelTime}ms`);
  console.log(`  加速比: ${(serialTime / parallelTime).toFixed(2)}x (${CPU} 个 Worker；大数段计算更慢，各段负载不均，达不到线性加速)`);
}

// ─── Demo 3：不适合 Worker Threads 的场景 ─────────────────────────────────────

async function demoWhenNotToUse() {
  console.log('\n=== Demo 3：Worker Thread 的开销 ===\n');

  // Worker 创建开销
  const CREATE_COUNT = 5;
  let start = Date.now();
  await Promise.all(
    Array.from({ length: CREATE_COUNT }, () => runInWorker('fibonacci', { n: 1 }))
  );
  const overhead = Date.now() - start;
  console.log(`创建 ${CREATE_COUNT} 个 Worker 总开销: ${overhead}ms`);
  console.log(`平均每个 Worker: ${(overhead / CREATE_COUNT).toFixed(0)}ms`);
  console.log('💡 小任务不适合 Worker（创建成本 > 计算成本），应使用 Worker Pool');
}

// ─── Demo 4：Worker Pool（复用 Worker，省掉反复创建的开销）─────────────────────

async function demoWorkerPool() {
  console.log('\n=== Demo 4：Worker Pool ===\n');

  const POOL_SIZE = Math.min(os.availableParallelism(), 4);
  const pool = new WorkerPool(POOL_SIZE);

  const TASKS = 20;
  const start = Date.now();
  const results = await Promise.all(
    Array.from({ length: TASKS }, (_, i) => pool.run('fibonacci', { n: 20 + (i % 5) }))
  );
  console.log(`${TASKS} 个小任务由 ${POOL_SIZE} 个常驻 Worker 完成，耗时: ${Date.now() - start}ms`);
  console.log(`  前 5 个结果: ${results.slice(0, 5).join(', ')}  (fib(20)..fib(24))`);

  // 任务里抛错：Pool 会拒绝该任务，并保持可用
  await pool.run('no-such-task', {}).catch(err => console.log(`  ✅ 错误任务被拒绝: ${err.message}`));
  console.log(`  之后池仍可用: fib(10) = ${await pool.run('fibonacci', { n: 10 })}`);

  await pool.destroy();
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── 主程序 ────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`可用并行度 os.availableParallelism(): ${os.availableParallelism()}\n`);
  await demoFibonacciComparison();
  await demoParallelComputation();
  await demoWhenNotToUse();
  await demoWorkerPool();

  console.log('\n=== 总结 ===');
  console.log('✅ 适合 Worker: 纯 CPU 计算（图像处理、自实现的加解密/压缩、大 JSON 解析；内置 crypto 的异步 API 本来就在线程池里）');
  console.log('❌ 不适合 Worker: I/O 操作（已经是异步非阻塞）');
  console.log('💡 生产环境: 使用 Worker Pool，避免频繁创建销毁');
}

main().catch(console.error);
