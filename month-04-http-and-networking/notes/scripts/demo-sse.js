/**
 * demo-sse.js — 「HTTPS 发命令 + SSE 回推事件」通信模式演示（零依赖，自带断言）
 *
 * 模式：
 *   网页 ──POST /commands（HTTPS，返回 202 + commandId）──▶ 服务端
 *   网页 ◀──GET /events（SSE 长连接，事件带 id，可凭 Last-Event-ID 补发）── 服务端
 *
 * 运行：
 *   node demo-sse.js
 *   node --experimental-eventsource demo-sse.js   # 额外用原生 EventSource 验证自动重连（v22.3+，实验性）
 *
 * 场景（全部带断言，失败时退出码为 1）：
 *   1. 命令通道 + 事件通道：按 commandId 关联事件；Idempotency-Key 防重复执行
 *   2. 断线重连：Last-Event-ID 补发；缓冲溢出时发 resync 让客户端全量刷新
 *   3. 流解析器：chunk 边界 / BOM / CRLF·CR·LF / 注释 / 多行 data / id 含 NUL / 事件注入
 *   4. 心跳：注释行 ": ping" 保活，且不产生事件
 *   5. 慢消费者：发送缓冲超限就踢掉，避免内存被一个不读数据的客户端撑爆
 *   6. 掉线检测与优雅关闭：server.close() 不会结束 SSE 长连接，必须主动结束
 *   7. HTTP/1.1 的 6 连接上限（模拟） vs HTTP/2 单连接多路复用（需要 openssl 生成自签名证书）
 *   8. 原生 EventSource 自动重连（仅在带 --experimental-eventsource 时运行）
 *
 * 注意：事件流本身是 UTF-8 文本；本脚本只依赖 Node 内置模块（需要 Node v22+）。
 */
'use strict';

const http = require('node:http');
const http2 = require('node:http2');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(pred, timeoutMs = 3000, label = 'condition') {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > timeoutMs) throw new Error(`等待超时：${label}`);
    await sleep(5);
  }
}

// ─────────────────────────────────────────────────────────────
// 一、服务端：事件序列化、事件中心（带重放缓冲）、SSE 连接、命令入口
// ─────────────────────────────────────────────────────────────

/**
 * 按规范把一个事件序列化成事件流文本。
 * 关键：data 里的换行必须拆成多行 "data: ..."，否则攻击者能在 data 里夹带 "\n\nevent: ..." 伪造事件。
 */
function formatEvent({ id, type, data, retry }) {
  let out = '';
  if (retry != null) out += `retry: ${Number(retry)}\n`;
  if (id != null) out += `id: ${String(id).replace(/[\r\n\0]/g, '')}\n`;
  if (type) out += `event: ${String(type).replace(/[\r\n]/g, '')}\n`;
  const payload = typeof data === 'string' ? data : JSON.stringify(data);
  for (const line of payload.split(/\r\n|\r|\n/)) out += `data: ${line}\n`;
  return out + '\n'; // 空行 = 事件分发
}

class EventHub {
  constructor({ bufferSize = 100 } = {}) {
    this.seq = 0;
    this.bufferSize = bufferSize;
    this.buffer = []; // 环形缓冲：只保留最近 bufferSize 个事件，用于 Last-Event-ID 补发
    this.subs = new Set();
  }

  publish(type, data) {
    const evt = { id: ++this.seq, type, data };
    this.buffer.push(evt);
    if (this.buffer.length > this.bufferSize) this.buffer.shift();
    for (const conn of this.subs) conn.send(evt);
    return evt;
  }

  /** 返回 lastId 之后的事件；gap=true 表示缓冲里已经没有连续的数据，客户端必须全量刷新 */
  replayAfter(lastId) {
    const events = this.buffer.filter((e) => e.id > lastId);
    const oldest = this.buffer.length ? this.buffer[0].id : this.seq + 1;
    return { events, gap: lastId + 1 < oldest };
  }
}

function createApp({ heartbeatMs = 15000, maxBuffered = 1 << 20, bufferSize = 100 } = {}) {
  const hub = new EventHub({ bufferSize });
  const stats = { slowDropped: 0, commandsRun: 0, closeLog: [] };
  const idempotency = new Map(); // Idempotency-Key -> commandId
  const streams = new Set(); // 所有活跃的 SSE 连接

  function handleEvents(req, res) {
    const isH2 = req.httpVersionMajor >= 2;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform', // no-transform：别让中间层压缩 / 改写
      'X-Accel-Buffering': 'no', // 告诉 nginx 不要缓冲这条响应
      // HTTP/2 禁止 connection-specific 头：Node 会丢弃它并发出 UnsupportedWarning，所以按协议版本区分
      ...(isH2 ? {} : { Connection: 'keep-alive' }),
    });
    res.flushHeaders(); // 立刻把响应头发出去，客户端才会触发 onopen

    let closed = false;
    const conn = {
      res,
      write(chunk) {
        if (closed) return;
        // 慢消费者策略：write() 返回 false 只说明该降速了；SSE 不能"等 drain"（事件会堆积乱序），
        // 所以直接看缓冲区长度，超限就断开，客户端重连后凭 Last-Event-ID 补发
        if (res.writableLength > maxBuffered) {
          stats.slowDropped++;
          conn.destroy();
          return;
        }
        res.write(chunk);
      },
      send(evt) {
        conn.write(formatEvent(evt));
      },
      end() {
        if (closed) return;
        res.end(); // 'close' 事件会触发清理
      },
      destroy() {
        res.destroy(); // 模拟网络故障 / 踢掉连接
      },
    };

    const heartbeat = setInterval(() => conn.write(': ping\n\n'), heartbeatMs); // 注释行：保活，不产生事件
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      hub.subs.delete(conn);
      streams.delete(conn);
    };
    // 掉线检测用 res 的 'close'：响应正常结束或底层连接中断都会触发，res.writableEnded 可区分两者
    res.on('close', () => {
      stats.closeLog.push(`res.close(writableEnded=${res.writableEnded})`);
      cleanup();
    });
    req.on('close', () => stats.closeLog.push('req.close'));

    // 演示用 retry: 200ms（生产建议 1~5 秒并在服务端 / 网关做退避，避免重连风暴）
    conn.write('retry: 200\n\n');

    // 以下几行必须在同一个同步块里：先补发、再订阅，中间不能有 await，否则会漏事件或重复
    const raw = req.headers['last-event-id'];
    const lastId = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : null;
    if (lastId !== null) {
      const { events, gap } = hub.replayAfter(lastId);
      if (gap) conn.send({ type: 'resync', data: { reason: 'buffer-overflow', lastId } }); // 无 id：不改变客户端的 lastEventId
      for (const evt of events) conn.send(evt);
    }
    hub.subs.add(conn);
    streams.add(conn);
  }

  async function handleCommand(req, res) {
    req.setEncoding('utf8');
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1e6) return res.writeHead(413).end();
    }
    let cmd;
    try {
      cmd = JSON.parse(body);
    } catch {
      return res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"bad json"}');
    }

    const key = req.headers['idempotency-key'];
    if (key && idempotency.has(key)) {
      // 重复提交：返回同一个 commandId，不再执行
      return res
        .writeHead(200, { 'Content-Type': 'application/json', 'Idempotent-Replayed': 'true' })
        .end(JSON.stringify({ commandId: idempotency.get(key) }));
    }
    const commandId = randomUUID();
    if (key) idempotency.set(key, commandId);

    // 命令通道只负责"收下"：202 Accepted，结果走事件通道
    res.writeHead(202, { 'Content-Type': 'application/json', Location: `/commands/${commandId}` });
    res.end(JSON.stringify({ commandId }));
    runCommand(commandId, cmd);
  }

  async function runCommand(commandId, cmd) {
    stats.commandsRun++;
    hub.publish('command.accepted', { commandId, type: cmd.type });
    for (const pct of [33, 66, 99]) {
      await sleep(15);
      hub.publish('command.progress', { commandId, pct });
    }
    await sleep(15);
    hub.publish('command.done', { commandId, result: `ok:${cmd.type}` });
  }

  function handler(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && pathname === '/events') return handleEvents(req, res);
    if (req.method === 'POST' && pathname === '/commands') return handleCommand(req, res);
    res.writeHead(404).end();
  }

  return {
    hub,
    stats,
    handler,
    streams,
    /** 优雅关闭的第一步：结束所有 SSE 响应（server.close() 自己不会结束它们） */
    closeAllStreams() {
      for (const conn of [...streams]) conn.end();
    },
  };
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}

// ─────────────────────────────────────────────────────────────
// 二、客户端：规范兼容的事件流解析器（对应浏览器 EventSource 内部的解析逻辑）
// ─────────────────────────────────────────────────────────────

/**
 * 增量解析器：push(text) 可以按任意边界切分；回调收到 { type, data, lastEventId }。
 * 规则来自 WHATWG HTML Standard "Server-sent events" 一节。
 */
function createSSEParser({ onEvent, onRetry = () => {} }) {
  let buf = '';
  let dataLines = [];
  let eventType = '';
  let lastEventId = ''; // 规范：缓冲不会在分发后清空，会一直沿用到服务端再次设置

  function dispatch() {
    if (dataLines.length === 0) {
      eventType = ''; // 没有 data 的事件不分发（例如只有 retry 或 id）
      return;
    }
    onEvent({ type: eventType || 'message', data: dataLines.join('\n'), lastEventId });
    dataLines = [];
    eventType = '';
  }

  function processLine(line) {
    if (line === '') return dispatch();
    if (line.startsWith(':')) return; // 注释（心跳）
    const i = line.indexOf(':');
    let field = line;
    let value = '';
    if (i !== -1) {
      field = line.slice(0, i);
      value = line.slice(i + 1);
      if (value.startsWith(' ')) value = value.slice(1); // 只去掉一个前导空格
    }
    switch (field) {
      case 'event':
        eventType = value;
        break;
      case 'data':
        dataLines.push(value);
        break;
      case 'id':
        if (!value.includes('\0')) lastEventId = value; // 含 NUL 的 id 被忽略
        break;
      case 'retry':
        if (/^\d+$/.test(value)) onRetry(Number(value));
        break;
      default:
        break; // 未知字段忽略（字段名区分大小写）
    }
  }

  return {
    push(text) {
      buf += text;
      let pos = 0;
      const re = /\r\n|\r|\n/g;
      for (;;) {
        re.lastIndex = pos;
        const m = re.exec(buf);
        if (!m) break;
        // 缓冲区正好以 \r 结尾：可能是被切开的 \r\n，等下一块再判断
        if (m[0] === '\r' && m.index + 1 === buf.length) break;
        processLine(buf.slice(pos, m.index));
        pos = m.index + m[0].length;
      }
      buf = buf.slice(pos);
    },
    /** 流结束：规范要求丢弃未以空行结束的事件，只处理末尾悬空的 \r */
    end() {
      if (buf.endsWith('\r')) this.push('\n');
    },
  };
}

/** 把任意"字节块可迭代对象"（fetch 的 response.body、http 的 IncomingMessage、http2 stream）解析成事件 */
async function consumeSSE(byteChunks, parserOptions) {
  const decoder = new TextDecoder('utf-8'); // 默认会剥掉开头的 BOM；stream:true 处理被切开的多字节字符
  const parser = createSSEParser(parserOptions);
  for await (const chunk of byteChunks) parser.push(decoder.decode(chunk, { stream: true }));
  parser.push(decoder.decode());
  parser.end();
}

class SSEClient {
  constructor(port, { lastEventId = null, agent, path: urlPath = '/events' } = {}) {
    this.events = [];
    this.raw = '';
    this.retry = null;
    this.status = null;
    this.ended = false;
    const headers = { Accept: 'text/event-stream' };
    if (lastEventId !== null) headers['Last-Event-ID'] = String(lastEventId);
    this.req = http.get({ host: '127.0.0.1', port, path: urlPath, headers, agent }, (res) => {
      this.status = res.statusCode;
      this.contentType = res.headers['content-type'];
      const tee = (async function* (self) {
        for await (const chunk of res) {
          self.raw += chunk.toString('latin1');
          yield chunk;
        }
      })(this);
      consumeSSE(tee, {
        onEvent: (e) => this.events.push(e),
        onRetry: (ms) => (this.retry = ms),
      })
        .catch(() => {})
        .finally(() => (this.ended = true));
    });
    this.req.on('error', () => {});
  }
  get ids() {
    return this.events.filter((e) => e.type !== 'resync').map((e) => Number(e.lastEventId));
  }
  close() {
    this.req.destroy();
  }
}

// ─────────────────────────────────────────────────────────────
// 三、场景
// ─────────────────────────────────────────────────────────────

const results = [];
async function scenario(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✅ ${name}  (${Date.now() - started}ms)`);
  } catch (err) {
    results.push({ name, ok: false });
    console.log(`❌ ${name}\n   ${err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n   ') : err}`);
  }
}

async function withApp(options, fn) {
  const app = createApp(options);
  const server = http.createServer(app.handler);
  const port = await listen(server);
  try {
    await fn({ app, server, port });
  } finally {
    app.closeAllStreams();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

async function main() {
  await scenario('1. 命令通道(POST) + 事件通道(SSE)：按 commandId 关联，幂等键防重复', () =>
    withApp({}, async ({ app, port }) => {
      const client = new SSEClient(port);
      await until(() => client.status === 200, 2000, 'SSE 连接建立');
      assert.match(client.contentType, /^text\/event-stream/);

      // 浏览器里这一步就是 fetch('/commands', { method: 'POST', ... })
      const post = (body, key) =>
        fetch(`http://127.0.0.1:${port}/commands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
          body: JSON.stringify(body),
        });

      const r1 = await post({ type: 'calibrate' }, 'k-1');
      assert.equal(r1.status, 202);
      const { commandId } = await r1.json();
      await until(() => client.events.some((e) => e.type === 'command.done'), 2000, 'command.done');

      const mine = client.events.filter((e) => JSON.parse(e.data).commandId === commandId);
      assert.deepEqual(
        mine.map((e) => e.type),
        ['command.accepted', 'command.progress', 'command.progress', 'command.progress', 'command.done'],
      );
      const ids = client.ids;
      assert.deepEqual(ids, [...ids].sort((a, b) => a - b), 'id 应单调递增');
      assert.equal(new Set(ids).size, ids.length, 'id 不应重复');

      const r2 = await post({ type: 'calibrate' }, 'k-1'); // 同一个幂等键再提交一次
      assert.equal(r2.status, 200);
      assert.equal(r2.headers.get('idempotent-replayed'), 'true');
      assert.equal((await r2.json()).commandId, commandId);
      assert.equal(app.stats.commandsRun, 1, '命令只应执行一次');

      // 非法 JSON：直接发原始请求体，应得到 400，且不会产生任何命令
      const bad = await fetch(`http://127.0.0.1:${port}/commands`, { method: 'POST', body: 'not-json{' });
      assert.equal(bad.status, 400);
      assert.equal(app.stats.commandsRun, 1);
      client.close();
    }),
  );

  await scenario('2. 断线重连：Last-Event-ID 补发无缺口无重复；缓冲溢出时发 resync', async () => {
    await withApp({}, async ({ app, port }) => {
      const a = new SSEClient(port);
      await until(() => a.status === 200);
      app.hub.publish('tick', { n: 1 });
      app.hub.publish('tick', { n: 2 });
      await until(() => a.ids.length === 2);
      const lastId = a.ids.at(-1);
      a.close(); // 断线
      await until(() => app.hub.subs.size === 0, 2000, '服务端清理订阅');

      app.hub.publish('tick', { n: 3 }); // 断线期间产生的事件
      app.hub.publish('tick', { n: 4 });
      app.hub.publish('tick', { n: 5 });

      const b = new SSEClient(port, { lastEventId: lastId }); // 浏览器的 EventSource 会自动带上这个头
      await until(() => b.ids.length === 3);
      assert.deepEqual(b.ids, [3, 4, 5]);
      assert.deepEqual(
        b.events.map((e) => JSON.parse(e.data).n),
        [3, 4, 5],
      );
      b.close();
    });

    await withApp({ bufferSize: 3 }, async ({ app, port }) => {
      for (let n = 1; n <= 10; n++) app.hub.publish('tick', { n });
      const c = new SSEClient(port, { lastEventId: 2 }); // 想要 3.. 但缓冲里只剩 8,9,10
      await until(() => c.events.length === 4);
      assert.equal(c.events[0].type, 'resync', '缓冲溢出必须先告诉客户端全量刷新');
      assert.deepEqual(c.ids, [8, 9, 10]);
      c.close();
    });
  });

  await scenario('3. 解析器：任意 chunk 边界、BOM、CRLF/CR/LF、注释、多行 data、NUL id、事件注入', async () => {
    const text =
      '﻿: 开头的 BOM 会被剥掉\r\n' +
      'retry: 1500\r\n' +
      'id: 1\r\nevent: greet\r\ndata: 你好，世界 🌏\r\n\r\n' + // 多字节字符，会被 chunk 边界切开
      'data: 第一行\rdata: 第二行\n\n' + // CR 与 LF 混用，多行 data 用 \n 连接
      'id: bad\0id\ndata: nul-id\n\n' + // 含 NUL 的 id 被忽略，lastEventId 保持 1
      'data\n\n' + // 没有冒号：字段名是 data，值为空串 → 一个 data 为空串的事件
      'Event: ignored-case\ndata: x\n\n' + // 字段名区分大小写，Event 不是 event
      'event: orphan\n\n' + // 没有 data 的事件不分发
      'data: 未结束的事件不会分发'; // 流结束时没有空行 → 丢弃

    const bytes = Buffer.from(text, 'utf8');
    const parse = async (chunks) => {
      const events = [];
      let retry = null;
      await consumeSSE(chunks, { onEvent: (e) => events.push(e), onRetry: (ms) => (retry = ms) });
      return { events, retry };
    };

    const baseline = await parse([bytes]);
    assert.equal(baseline.retry, 1500);
    assert.deepEqual(baseline.events, [
      { type: 'greet', data: '你好，世界 🌏', lastEventId: '1' },
      { type: 'message', data: '第一行\n第二行', lastEventId: '1' },
      { type: 'message', data: 'nul-id', lastEventId: '1' },
      { type: 'message', data: '', lastEventId: '1' },
      { type: 'message', data: 'x', lastEventId: '1' },
    ]);

    // 在每一个字节位置切一刀（含切在 UTF-8 多字节字符和 \r\n 中间），结果必须与不切分一致
    for (let cut = 1; cut < bytes.length; cut++) {
      const got = await parse([bytes.subarray(0, cut), bytes.subarray(cut)]);
      assert.deepEqual(got, baseline, `在字节 ${cut} 处切分结果不一致`);
    }
    // 极端情况：一次只给 1 个字节
    const oneByOne = await parse(Array.from(bytes, (b) => Buffer.from([b])));
    assert.deepEqual(oneByOne, baseline);

    // 事件注入：data 里夹带换行 + "event: evil"，序列化器必须把它拆成多行 data，解析后仍是 1 个事件
    const evil = 'a\n\nevent: evil\ndata: pwned';
    const injected = await parse([Buffer.from(formatEvent({ id: 7, type: 'note', data: evil }))]);
    assert.equal(injected.events.length, 1);
    assert.equal(injected.events[0].type, 'note');
    assert.equal(injected.events[0].data, evil);
  });

  await scenario('4. 心跳：注释行保活，不产生事件', () =>
    withApp({ heartbeatMs: 30 }, async ({ port }) => {
      const client = new SSEClient(port);
      await until(() => (client.raw.match(/^: ping$/gm) || []).length >= 3, 2000, '至少 3 次心跳');
      assert.equal(client.events.length, 0, '心跳是注释行，不应变成事件');
      assert.equal(client.retry, 200);
      client.close();
    }),
  );

  await scenario('5. 慢消费者：发送缓冲超限即踢掉（客户端不读数据）', () =>
    withApp({ maxBuffered: 256 * 1024, bufferSize: 10 }, async ({ app, port }) => {
      const sock = net.connect(port, '127.0.0.1');
      sock.on('error', () => {});
      sock.write('GET /events HTTP/1.1\r\nHost: x\r\nAccept: text/event-stream\r\n\r\n');
      sock.pause(); // 只发请求，不读响应：内核接收缓冲填满后，服务端的 res.writableLength 开始增长
      await until(() => app.hub.subs.size === 1, 2000, '慢客户端已订阅');

      const big = 'x'.repeat(64 * 1024);
      for (let i = 0; i < 600 && app.stats.slowDropped === 0; i++) {
        app.hub.publish('blob', big);
        if (i % 20 === 0) await sleep(1); // 让出事件循环，让套接字有机会真正写出
      }
      await until(() => app.stats.slowDropped === 1 && app.hub.subs.size === 0, 3000, '慢消费者被踢');
      sock.destroy();
    }),
  );

  await scenario('6. 掉线检测与优雅关闭：server.close() 不会结束 SSE，必须先主动结束', async () => {
    // (a) 客户端掉线：res 的 close 一定触发
    await withApp({}, async ({ app, port }) => {
      const client = new SSEClient(port);
      await until(() => app.hub.subs.size === 1);
      client.close();
      await until(() => app.hub.subs.size === 0, 2000, '掉线后订阅被清理');
      assert.ok(app.stats.closeLog.some((l) => l === 'res.close(writableEnded=false)'), app.stats.closeLog.join());
      console.log(`   · 客户端掉线时触发的事件：${app.stats.closeLog.join(' → ')}`);
    });

    // (b) 优雅关闭
    const app = createApp();
    const server = http.createServer(app.handler);
    const port = await listen(server);
    const client = new SSEClient(port);
    await until(() => app.hub.subs.size === 1);
    let closed = false;
    server.close(() => (closed = true));
    await sleep(150);
    assert.equal(closed, false, 'server.close() 会一直等 SSE 长连接结束');
    app.closeAllStreams(); // 主动结束所有 SSE 响应（也可以先发一个 "shutdown" 事件并带 retry，引导客户端换实例）
    await until(() => client.ended, 2000, '客户端看到流结束');
    server.closeIdleConnections(); // 响应结束后 keep-alive 连接变成空闲，再收掉
    await until(() => closed, 2000, 'server.close 回调');
    client.close();
  });

  await scenario('7. HTTP/1.1 每源 6 连接上限（模拟）vs HTTP/2 单连接多路复用', async () => {
    // (a) 用 maxSockets=6 的 Agent 模拟浏览器对 HTTP/1.1 的限制：第 7 个起排队，永远拿不到响应
    await withApp({}, async ({ port, server }) => {
      let connections = 0;
      server.on('connection', () => connections++);
      const agent = new http.Agent({ maxSockets: 6, keepAlive: false });
      const clients = Array.from({ length: 8 }, () => new SSEClient(port, { agent }));
      await sleep(300);
      const connected = clients.filter((c) => c.status === 200).length;
      assert.equal(connected, 6);
      assert.equal(connections, 6);
      console.log(`   · HTTP/1.1：8 个 SSE 请求，只有 ${connected} 个连上，服务端 TCP 连接数 = ${connections}`);
      clients.forEach((c) => c.close());
      agent.destroy();
    });

    // (b) HTTP/2：需要 TLS（浏览器只在 TLS 上用 h2），这里用 openssl 临时生成自签名证书
    const tls = makeSelfSignedCert();
    if (!tls) {
      console.log('   · 跳过 HTTP/2 部分：找不到可用的 openssl（可手动安装后重跑）');
      return;
    }
    const app = createApp();
    const server = http2.createSecureServer({ ...tls, allowHTTP1: true }, app.handler);
    let tlsConnections = 0;
    let sessions = 0;
    server.on('secureConnection', () => tlsConnections++);
    server.on('session', () => sessions++);
    const port = await listen(server);

    const session = http2.connect(`https://localhost:${port}`, { ca: tls.cert });
    session.on('error', () => {});
    const statuses = [];
    const received = [];
    const streams = Array.from({ length: 8 }, (_, i) => {
      const stream = session.request({ ':path': '/events', accept: 'text/event-stream' });
      stream.on('response', (headers) => {
        statuses.push(headers[':status']);
        assert.equal(headers['connection'], undefined, 'HTTP/2 响应里不应有 connection 头');
      });
      consumeSSE(stream, { onEvent: (e) => received.push([i, e.type]) }).catch(() => {});
      return stream;
    });
    await until(() => statuses.length === 8, 3000, '8 条 HTTP/2 流都拿到响应头');
    assert.equal(session.alpnProtocol, 'h2');
    assert.equal(tlsConnections, 1, '8 条 SSE 流共用 1 条 TLS 连接');
    assert.equal(sessions, 1);

    app.hub.publish('tick', { n: 1 });
    await until(() => received.length === 8, 2000, '8 条流都收到事件');
    console.log(`   · HTTP/2：8 条 SSE 流共用 ${tlsConnections} 条 TLS 连接（ALPN=${session.alpnProtocol}），事件全部送达`);

    // 优雅关闭：http2 的 session.close() 同样会等所有流结束，SSE 流永远不会自己结束 → 必须先结束流
    app.closeAllStreams();
    await until(() => streams.every((s) => s.closed), 2000, '所有流结束');
    session.close();
    await new Promise((r) => server.close(r));
  });

  await scenario('8. 原生 EventSource：断线后自动重连并带 Last-Event-ID', async () => {
    if (typeof EventSource !== 'function') {
      console.log('   · 跳过：当前没有全局 EventSource（Node 里需加 --experimental-eventsource）');
      return;
    }
    await withApp({}, async ({ app, port }) => {
      const es = new EventSource(`http://127.0.0.1:${port}/events`);
      const seen = [];
      let opens = 0;
      es.onopen = () => opens++;
      es.addEventListener('tick', (e) => seen.push(Number(e.lastEventId)));

      await until(() => opens === 1, 2000, 'EventSource 已连接');
      app.hub.publish('tick', { n: 1 });
      app.hub.publish('tick', { n: 2 });
      await until(() => seen.length === 2);

      for (const conn of [...app.streams]) conn.destroy(); // 服务端强行断开，模拟网络故障
      app.hub.publish('tick', { n: 3 }); // 断线期间产生的事件
      app.hub.publish('tick', { n: 4 });

      await until(() => seen.length === 4, 4000, '重连后补发 3、4'); // 服务端发了 retry: 200
      assert.deepEqual(seen, [1, 2, 3, 4]);
      assert.equal(opens, 2, '应当重连过一次');
      es.close();
      assert.equal(es.readyState, 2);
    });
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 个场景通过`);
  if (failed.length) process.exitCode = 1;
}

/** 用 openssl 生成带 SAN 的自签名证书（仅用于本地演示）；没有 openssl 时返回 null */
function makeSelfSignedCert() {
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-sse-'));
    const keyFile = path.join(dir, 'key.pem');
    const certFile = path.join(dir, 'cert.pem');
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'],
      { stdio: 'pipe' },
    );
    const tls = { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) };
    fs.rmSync(dir, { recursive: true, force: true });
    return tls;
  } catch {
    return null;
  }
}

main();
