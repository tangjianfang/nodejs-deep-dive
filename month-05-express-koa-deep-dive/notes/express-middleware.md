# Express 中间件链深度解析

> 📌 版本说明（2026-12）：Express 5.x 已是 npm `latest`（当前 5.3.0，要求 Node ≥ 18），本文以 Express 5 为准，与 4.x 的差异会单独标出，汇总见第 9 节。

## 1. Express 中间件本质

Express 中间件是一个函数，签名为：

```javascript
function middleware(req, res, next) {
  // req: 请求对象（IncomingMessage 的扩展）
  // res: 响应对象（ServerResponse 的扩展）
  // next: 调用下一个中间件
}
```

中间件栈是一个**线性数组**，按注册顺序依次执行：

```
app.use(mw1)
app.use(mw2)
app.use(mw3)

Request → [mw1] → next() → [mw2] → next() → [mw3] → Response
                                                   ↑
                     如果 mw2 不调用 next()，请求到此结束
```

---

## 2. `app.use` vs `app.get` vs `Router`

```javascript
const express = require('express');
const app = express();

// 1. app.use: 匹配所有方法，路径前缀匹配
app.use('/api', (req, res, next) => {
  console.log('所有 /api/* 请求都经过这里');
  next();
});

// 2. app.get/post/...: 精确方法匹配
app.get('/api/users', (req, res) => {
  res.json({ users: [] });
});

// 3. Router: 模块化路由
const userRouter = express.Router();
userRouter.get('/', (req, res) => res.json({ users: [] }));
userRouter.get('/:id', (req, res) => res.json({ id: req.params.id }));
app.use('/api/users', userRouter);
```

### 路径匹配规则
```
app.use('/api'):         匹配 /api, /api/, /api/users, /api/foo/bar
app.get('/api'):         只匹配 /api 和 /api/（精确匹配）
app.get('/api/:id'):     匹配 /api/123, /api/abc（捕获 :id）
app.get('/api{/:id}'):   匹配 /api, /api/123（:id 可选；Express 4 的 '/api/:id?' 在 5 中不再支持）
app.get('/files/*splat'): 匹配 /files/a, /files/a/b/c（通配符必须命名；Express 4 写 '/files/*'）
```

> Express 5 使用 path-to-regexp v8：`*splat` 不匹配根路径，要同时匹配 `/` 写 `/{*splat}`；不再支持正则字符，多个路径请用数组。

---

## 3. `next()` 调用机制源码分析

Express 核心路由分发（简化）：

```javascript
// Express 4: express/lib/router/index.js；Express 5 已把 Router 拆成独立的 pillarjs/router 包，核心逻辑（简化版）：
function handle(req, res, out) {
  let idx = 0;
  const stack = this.stack; // 中间件数组
  
  function next(err) {
    // 取下一个中间件
    const layer = stack[idx++];
    if (!layer) return out(err); // 没有更多中间件
    
    // 路径匹配
    if (!layer.match(req.path)) return next(err);
    
    // 错误中间件（4个参数）vs 普通中间件（3个参数）
    if (err && layer.handle.length !== 4) return next(err); // 跳过普通中间件
    if (!err && layer.handle.length === 4) return next();   // 跳过错误中间件
    
    // 调用中间件
    try {
      if (err) layer.handle(err, req, res, next);  // 错误中间件: (err, req, res, next)
      else layer.handle(req, res, next);           // 普通中间件: (req, res, next)
    } catch (e) {
      next(e); // 同步错误自动传递
    }
  }
  
  next();
}
```

---

## 4. 错误处理中间件（4 个参数）

```javascript
// ✅ 必须是 4 个参数，Express 通过参数数量(fn.length)区分
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    error: {
      message: err.message,
      ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    }
  });
});

// 如何触发错误处理：
// 1. 调用 next(error)
app.get('/throw', (req, res, next) => {
  next(new Error('Something went wrong'));
});

// 2. 抛出同步错误（Express 自动捕获）
app.get('/sync-throw', (req, res) => {
  throw new Error('sync error');
});

// 3. ⚠️ async 函数中的错误：Express 4.x 不会自动捕获！
app.get('/async-throw', async (req, res, next) => {
  try {
    await someAsyncOperation();
  } catch (err) {
    next(err); // Express 4 必须手动 next(err)
  }
});

// ✅ Express 5：handler 返回的 rejected Promise 会自动转给错误中间件，等价于 next(err)
app.get('/async-throw-v5', async (req, res) => {
  await someAsyncOperation(); // 抛错/reject 无需 try/catch
  res.json({ ok: true });
});
// Express 4 可用 express-async-errors 包做类似补丁
```

---

## 5. req 和 res 扩展

Express 对原生的 `IncomingMessage` 和 `ServerResponse` 进行了扩展：

### req 扩展
```javascript
req.params    // 路由参数 { id: '123' }
req.query     // 查询字符串 { page: '1' }（Express 5：只读 getter，默认 simple 解析器）
req.body      // 请求体（需 body 解析中间件；Express 5 中未解析时为 undefined，4.x 为 {}）
req.headers   // 原始请求头
req.path      // 路径 '/api/users'
req.method    // 'GET', 'POST'...
req.ip        // 客户端 IP
req.hostname  // 'api.example.com'
req.protocol  // 'http' or 'https'
req.secure    // true if HTTPS
req.cookies   // （需 cookie-parser）
req.session   // （需 express-session）

// 在中间件之间传递数据（Express 约定俗成用 res.locals 或 req 直接挂载）
req.user = await authenticate(token); // 常见于 auth 中间件
```

### res 扩展
```javascript
res.status(200)        // 设置状态码（返回 res，可链式）
res.set('X-Foo', 'bar')// 设置响应头
res.json({ ok: true }) // 自动 JSON.stringify + Content-Type
res.send('text')       // 发送文本（自动检测类型）
res.sendFile(path)     // 发送文件（Stream）
res.redirect(301, '/') // 重定向
res.cookie('token', value, { httpOnly: true, sameSite: 'lax' })
res.clearCookie('token')
res.locals             // 模板变量，对本次请求可见
```

---

## 6. 内置中间件 & 常用第三方中间件

### Express 内置
```javascript
// 解析 JSON body（Express 4.16+）
app.use(express.json({ limit: '10mb' }));

// 解析 URL-encoded body（表单）；Express 5 起 extended 默认 false，要解析嵌套对象需显式写 true
app.use(express.urlencoded({ extended: true }));

// 静态文件服务（Express 5 起 dotfiles 默认 'ignore'，/.well-known 等需显式 dotfiles: 'allow'）
app.use('/static', express.static('public', {
  maxAge: '1d',
  etag: true,
  lastModified: true,
}));
```

### 常用第三方
```javascript
const helmet = require('helmet');         // npm install helmet
const morgan = require('morgan');         // npm install morgan
const compression = require('compression'); // npm install compression
const rateLimit = require('express-rate-limit'); // npm install express-rate-limit

// 安全 headers（XSS、MIME sniffing、Clickjacking 等）
app.use(helmet());

// 请求日志
app.use(morgan('combined')); // Apache 格式
app.use(morgan(':method :url :status :response-time ms'));

// Gzip 压缩
app.use(compression({ threshold: 1024 })); // 超过 1KB 才压缩

// 限流
app.use('/api', rateLimit({
  windowMs: 60 * 1000,  // 1 分钟
  limit: 100,           // 最多 100 次（express-rate-limit v7+ 用 limit，旧名为 max）
  message: { error: 'Too many requests' },
}));
```

---

## 7. Express Router 模块化最佳实践

```javascript
// routes/users.js
const { Router } = require('express');
const router = Router();

// 路由级中间件（只对这个 Router 有效）
router.use((req, res, next) => {
  req.resourceType = 'user';
  next();
});

router.param('id', async (req, res, next, id) => {
  // 当路由包含 :id 时预处理
  const user = await UserService.findById(id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  req.targetUser = user;
  next();
});

router.get('/', async (req, res) => {
  const users = await UserService.list(req.query);
  res.json(users);
});

router.get('/:id', (req, res) => {
  res.json(req.targetUser); // router.param 已经查询好了
});

router.post('/', async (req, res, next) => {
  try {
    const user = await UserService.create(req.body);
    res.status(201).json(user);
  } catch (err) {
    next(err);
  }
});

module.exports = router;

// app.js
const usersRouter = require('./routes/users');
app.use('/api/users', usersRouter);
```

---

## 8. Express 性能与局限性

### 局限性
| 问题 | Express 现状 | 解决方案 |
|------|-------------|---------|
| async 错误捕获 | Express 4.x 不自动捕获；Express 5 已内置 | 升级到 Express 5（4.x 可用 express-async-errors）|
| 无 TypeScript 原生支持 | 需要 @types/express | 用 NestJS |
| 无 DI 框架 | 手动管理依赖 | NestJS / Awilix |
| 请求校验 | 无内置，用 joi/zod | 集成校验库 |
| 无内置测试约定 | 无 | supertest 集成测试 |
| 中间件链调试困难 | 无可视化工具 | 自定义日志中间件 |

### 性能优化
```javascript
// 1. 路由挂载顺序（频繁访问的路由放前面）
app.get('/health', ...) // 健康检查，最先匹配
app.get('/api/v2/...', ...) // 新版本 API
app.get('/api/v1/...', ...) // 旧版本（降级到最后匹配）

// 2. 禁用不需要的设置
app.disable('x-powered-by'); // 不暴露 Express 版本信息（也是安全措施）
app.set('etag', 'strong');   // 启用 ETag 缓存

// 3. 使用 router 而不是全局中间件
// ❌ 慢: 所有请求都走这个中间件
app.use(authMiddleware);
// ✅ 快: 只有 /api 路由需要认证
app.use('/api', authMiddleware);
```

---

## 9. Express 4 → 5 迁移速查

| 变化 | Express 4 | Express 5 |
|------|-----------|-----------|
| Node.js 要求 | — | ≥ 18 |
| async 错误 | 需 `next(err)` | rejected Promise 自动转给错误中间件 |
| 路径语法 | `'/files/*'`、`'/:id?'`、正则字符 | `'/files/*splat'`、`'/{*splat}'`、`'/:file{.:ext}'`（path-to-regexp v8）|
| `req.body`（未解析）| `{}` | `undefined` |
| `req.query` | 可写属性，默认 extended 解析 | 只读 getter，默认 simple 解析 |
| `express.urlencoded` 的 `extended` 默认值 | `true` | `false` |
| 已移除的签名 | `res.json(obj, status)`、`res.send(body, status)`、`res.redirect(url, status)`、`app.del()`、`res.sendfile()` | `res.status(s).json(obj)`、`res.redirect(s, url)`、`app.delete()`、`res.sendFile()` |
| `express.static` 的 dotfiles | 默认可访问 | 默认 `ignore` |
| `app.router` | 无 | 可用（指向基础 Router）|

> 可用 `npx codemod@latest @expressjs/v5-migration-recipe` 自动迁移大部分语法差异。

---

## 10. 练习 Checklist

- [ ] 运行 demo-mini-express.js，手动测试路由匹配、中间件链
- [ ] 实现一个带有 logger → auth → rateLimit → handler 链的 Express 应用
- [ ] 理解为什么 `app.use((err, req, res, next) => {...})` 必须放在最后
- [ ] 对比 `app.use('/path', router)` 和 `app.use('/path', handler)` 的区别
- [ ] 实现 `express.json()` 的等价中间件（手动解析 body stream）
