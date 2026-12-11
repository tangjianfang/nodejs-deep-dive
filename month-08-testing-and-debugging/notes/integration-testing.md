# 集成测试实战

## 1. 单元测试 vs 集成测试 vs E2E

```
                    速度      隔离      可信度
单元测试             ████████  高        低
集成测试             █████     中        中
E2E 测试             ██        低        高

策略（测试金字塔）:
  E2E    ← 少量（关键路径）
  集成   ← 中量（API 层、数据库交互）
  单元   ← 大量（业务逻辑）
```

---

## 2. supertest — HTTP 集成测试

```javascript
// npm install supertest
const request = require('supertest');
const app = require('../app'); // Express 应用

describe('POST /api/users', () => {
  it('创建用户 201', async () => {
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${testToken}`)
      .send({ name: 'Alice', email: 'alice@test.com' })
      .expect(201)
      .expect('Content-Type', /json/);

    expect(res.body).toMatchObject({
      id:    expect.any(Number),
      name:  'Alice',
      email: 'alice@test.com',
    });
    expect(res.body.password).toBeUndefined(); // 不能返回密码
  });

  it('邮箱重复 409', async () => {
    await request(app).post('/api/users').send({ name: 'Bob', email: 'existing@test.com' });
    const res = await request(app)
      .post('/api/users')
      .send({ name: 'Charlie', email: 'existing@test.com' })
      .expect(409);
    expect(res.body.error).toBe('EMAIL_ALREADY_EXISTS');
  });
});
```

---

## 3. 数据库集成测试策略

### 方案 A：使用真实测试数据库 + 每个测试前清理

```javascript
// jest.setup.js
// Prisma 7 起：必须通过 driver adapter 传入连接串，
// `new PrismaClient({ datasources: ... })` / `datasourceUrl` 选项已被移除；
// Client 由 `prisma-client` generator 生成到项目内（generator 的 output 路径）
import { PrismaClient } from './generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL }),
});

beforeEach(async () => {
  // 每个测试前清理数据（注意：这是普通删除，事务提交后不会回滚）
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});
```

### 方案 B：事务回滚（适合仓储 / Service 层测试）

```javascript
// 每个测试包在一个事务里，结束时主动抛错强制回滚 → 数据从未提交，无需清理
// ⚠️ Prisma 交互式事务的回调一返回就提交，tx 随即失效；
//    所以不能先拿到 tx、再在 afterEach 里执行 ROLLBACK，必须在回调内部抛错
class Rollback extends Error {}

async function withRollback(testFn) {
  try {
    await prisma.$transaction(async (tx) => {
      await testFn(tx);      // 被测代码必须使用传入的 tx（依赖注入），而不是全局 prisma
      throw new Rollback();  // 抛错 → 整个事务回滚
    });
  } catch (err) {
    if (!(err instanceof Rollback)) throw err; // 断言失败等真实错误要继续抛出
  }
}

test('创建用户', () => withRollback(async (tx) => {
  const user = await userService.create(tx, { email: 'a@test.com' });
  expect(user.id).toBeDefined();
}));
```

> 局限：supertest 打整个 HTTP 应用时，应用内部用的是自己的 PrismaClient / 自己的事务，
> 这种回滚方案管不到它，用方案 A 或下面的方案 C。

### 方案 C：Testcontainers（一次性真实 PostgreSQL 容器）

```javascript
// npm install -D testcontainers @testcontainers/postgresql   （需要本机有 Docker）
import { PostgreSqlContainer } from '@testcontainers/postgresql';

let container;
beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  process.env.TEST_DATABASE_URL = container.getConnectionUri();
  // 然后对这个库执行 migration，例如：npx prisma migrate deploy
}, 60_000);

afterAll(async () => {
  await container.stop();
});
```

---

## 4. Mock HTTP 外部依赖（nock）

```javascript
// npm install nock
const nock = require('nock');

test('调用 Payment API', async () => {
  // 拦截外部 HTTP 请求
  nock('https://api.stripe.com')
    .post('/v1/charges')
    .reply(200, { id: 'ch_test123', status: 'succeeded' });

  const result = await paymentService.charge({ amount: 1000, currency: 'usd' });
  expect(result.status).toBe('succeeded');

  expect(nock.isDone()).toBe(true); // 确认请求被触发
});
```

> nock 14+（2025-01 发布，要求 Node 18+）起才能拦截原生 `fetch`（undici）；更早的版本只拦截 `http` / `https`。
> 用原生 fetch 的项目请确认 nock 版本（当前 15.x），或改用 MSW / undici 的 `MockAgent`。

---

## 5. 测试隔离原则

```javascript
// ❌ 糟糕：测试间共享状态
let userId;
test('创建用户', async () => {
  userId = await createUser('alice@test.com');
});
test('获取用户', async () => {
  const user = await getUser(userId); // 依赖上一个测试！
});

// ✅ 良好：每个测试独立
test('创建并获取用户', async () => {
  const userId = await createUser('alice@test.com');
  const user   = await getUser(userId);
  expect(user.email).toBe('alice@test.com');
});
```

---

## 6. 实践 Checklist

- [ ] 用 supertest 为 Express 路由编写集成测试
- [ ] 实现 beforeEach 清理测试数据
- [ ] 用 nock 拦截外部 HTTP 请求
- [ ] 配置 jest.setup.js 设置测试数据库
