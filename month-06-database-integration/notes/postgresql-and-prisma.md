# PostgreSQL 与 Prisma ORM 深度解析

> 📌 版本说明（2026-12）：本文以 **Prisma ORM 7**（当前稳定版，`@prisma/client` 7.10.x）为基线。Prisma 8 目前仍是 release candidate（`npm install prisma` 会装到 8.0 RC）：`schema.prisma` 改为 `contract.prisma`、`generator` 块被移除、查询 API 重写，因此请显式锁定 `prisma@7`。Prisma 7 要求 Node ≥ 20.19（或 ≥ 22.12 / ≥ 24.0）、TypeScript ≥ 5.4，并以 ESM 发布（`package.json` 设 `"type": "module"`）。

## 1. Prisma 核心概念

Prisma 是 TypeScript-first 的 ORM，由三部分组成：
- **Prisma Client**：类型安全的查询构建器（自动生成；v7 起为无 Rust 引擎的 TypeScript 实现，通过 driver adapter 连接数据库）
- **Prisma Migrate**：数据库迁移工具
- **Prisma Studio**：可视化数据库管理界面

```bash
# Prisma 7：显式锁定主版本，并安装 PostgreSQL 的 driver adapter（Prisma 7 必需）
npm install -D prisma@7
npm install @prisma/client@7 @prisma/adapter-pg pg dotenv
npx prisma init --output ../src/generated/prisma
```

---

## 2. Schema 定义

```prisma
// prisma/schema.prisma

datasource db {
  provider = "postgresql"
  // Prisma 7：连接串不再写在 schema 里，移到 prisma.config.ts（见下）
}

generator client {
  provider = "prisma-client"                 // Prisma 7 新生成器（无 Rust 引擎），替代 prisma-client-js
  output   = "../src/generated/prisma"       // Prisma 7 必须指定 output，不再生成进 node_modules
}

model User {
  id        Int      @id @default(autoincrement())
  email     String   @unique
  name      String?
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")
  posts     Post[]
  profile   Profile?
  
  @@index([email])    // 索引（email 已有 @unique 隐含的唯一索引，此处仅演示语法）
  @@map("users")      // 映射到实际表名
}

model Post {
  id        Int      @id @default(autoincrement())
  title     String
  content   String?
  published Boolean  @default(false)
  author    User     @relation(fields: [authorId], references: [id], onDelete: Cascade)
  authorId  Int      @map("author_id")
  tags      Tag[]    @relation("PostToTag") // 多对多
  createdAt DateTime @default(now()) @map("created_at")
  
  @@index([authorId, createdAt])
  @@map("posts")
}

model Tag {
  id    Int    @id @default(autoincrement())
  name  String @unique
  posts Post[] @relation("PostToTag")
}

model Profile {
  id     Int    @id @default(autoincrement())
  bio    String?
  user   User   @relation(fields: [userId], references: [id])
  userId Int    @unique
}
```

```typescript
// prisma.config.ts（项目根目录；Prisma 7 用它配置连接串、迁移路径等）
import "dotenv/config";               // Prisma 7 不再自动加载 .env
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env["DATABASE_URL"] },
});
```

---

## 3. 迁移管理

```bash
# 开发环境迁移（生成 SQL 文件 + 执行）
npx prisma migrate dev --name add_user_table

# 生产环境迁移（只执行，不生成新迁移）
npx prisma migrate deploy

# 查看迁移状态
npx prisma migrate status

# 重置数据库（危险！仅开发）
npx prisma migrate reset
```

> Prisma 7 起 `migrate dev` / `db push` 不再自动执行 `prisma generate` 与 seed，需手动运行 `npx prisma generate`、`npx prisma db seed`。

生成的迁移文件（`prisma/migrations/20260303120000_add_user_table/migration.sql`，节选）：
```sql
-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");
```

---

## 4. Prisma Client 查询

### 基础 CRUD
```typescript
import { PrismaClient } from './generated/prisma/client'; // Prisma 7：从 generator 的 output 目录导入
import { PrismaPg } from '@prisma/adapter-pg';

// Prisma 7 必须通过 driver adapter 连接数据库
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

// Create
const user = await prisma.user.create({
  data: { email: 'alice@example.com', name: 'Alice' },
});

// Read（多种过滤器）
const users = await prisma.user.findMany({
  where: {
    email: { endsWith: '@example.com' },
    createdAt: { gte: new Date('2026-01-01') },
    posts: { some: { published: true } }, // 过滤有已发布文章的用户
  },
  select: { id: true, name: true, email: true }, // 只查需要的字段
  orderBy: { createdAt: 'desc' },
  skip: 0,
  take: 10,
});

// Update
const updated = await prisma.user.update({
  where: { id: 1 },
  data: { name: 'Alice Updated' },
});

// Upsert
const upserted = await prisma.user.upsert({
  where: { email: 'alice@example.com' },
  update: { name: 'Alice Updated' },
  create: { email: 'alice@example.com', name: 'Alice' },
});

// Delete
await prisma.user.delete({ where: { id: 1 } });
```

### 关联查询（解决 N+1）
```typescript
// ❌ N+1 问题
const users = await prisma.user.findMany();
for (const user of users) {
  const posts = await prisma.post.findMany({ where: { authorId: user.id } }); // N次查询！
}

// ✅ 使用 include（批量加载关联，不是 N+1）
const usersWithPosts = await prisma.user.findMany({
  include: {
    posts: {
      where: { published: true },
      select: { id: true, title: true },
      orderBy: { createdAt: 'desc' },
      take: 5,
    },
    profile: true,
  },
});
// 未开启 relationJoins 预览特性时：按表分多条批量查询再在应用层合并，如
//   SELECT ... FROM users;  SELECT ... FROM posts WHERE author_id IN (...)
// 开启 relationJoins 并使用 relationLoadStrategy: 'join' 时，才会生成单条 LATERAL JOIN 查询。两种都不是 N+1。
```

---

## 5. 事务

```typescript
// 方式1: 顺序事务（$transaction 数组）
const [createdUser, createdPost] = await prisma.$transaction([
  prisma.user.create({ data: { email: 'bob@example.com' } }),
  prisma.post.create({ data: { title: 'Hello World', authorId: 1 } }),
]);

// 方式2: 交互式事务（更灵活，支持条件逻辑）
const result = await prisma.$transaction(async (tx) => {
  const user = await tx.user.findUnique({ where: { id: 1 } });
  if (!user) throw new Error('User not found');
  
  const post = await tx.post.create({
    data: { title: 'New Post', authorId: user.id },
  });
  
  await tx.user.update({
    where: { id: user.id },
    data: { updatedAt: new Date() },
  });
  
  return { user, post };
});
// 如果事务中任何操作失败，自动 ROLLBACK
```

---

## 6. 原始 SQL 查询

```typescript
// 当 ORM 不够用时，使用原始 SQL
const users = await prisma.$queryRaw<User[]>`
  SELECT id, name, email,
    (SELECT COUNT(*) FROM posts WHERE author_id = users.id) as post_count
  FROM users
  WHERE created_at > ${new Date('2026-01-01')}
  ORDER BY post_count DESC
  LIMIT ${10}
`;

// 原始 SQL 更新
await prisma.$executeRaw`
  UPDATE users SET updated_at = NOW() WHERE id = ${userId}
`;

// ✅ $queryRaw / $executeRaw 的模板字符串会自动参数化（预编译语句），变量不会被拼进 SQL。
// 也可以先用 Prisma.sql 拼装片段，再交给 $queryRaw：
import { Prisma } from './generated/prisma/client';
const byEmail = Prisma.sql`SELECT id, name FROM users WHERE email = ${userInput}`;
const rows = await prisma.$queryRaw(byEmail);
// ❌ 不要对不可信输入做字符串拼接后交给 $queryRawUnsafe
```

---

## 7. 连接池配置

```typescript
// Prisma 7：连接池由 driver adapter 底层的 pg 驱动管理，
// v6 的 connection_limit / pool_timeout / connect_timeout URL 参数不再生效
const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
  max: 10,                        // 池大小（v7 pg 默认 10；v6 默认 cpu 核数 * 2 + 1）
  connectionTimeoutMillis: 5000,  // 建连 / 取连接超时（pg 默认 0 = 不超时；v6 为 5s / 10s，建议显式设置）
  idleTimeoutMillis: 300_000,     // 空闲连接回收（pg 默认 10s；v6 为 300s）
});

const prisma = new PrismaClient({
  adapter,
  log: ['query', 'info', 'warn', 'error'], // 开发时记录所有 SQL
});

// ⚠️ Prisma 7 已移除 PrismaClient 的 datasources / datasourceUrl 参数
// Serverless 场景：连接串指向 PgBouncer 等外部连接池，并把 max 调小（如 1）
```

---

## 8. EXPLAIN ANALYZE 查询分析

```sql
-- 分析慢查询
EXPLAIN ANALYZE
SELECT u.name, COUNT(p.id) as post_count
FROM users u
LEFT JOIN posts p ON p.author_id = u.id
WHERE u.created_at > '2026-01-01'
GROUP BY u.id, u.name
ORDER BY post_count DESC
LIMIT 10;

/* 输出示例:
Limit (cost=42.50..42.53 rows=10 width=40) (actual time=1.234..1.236 rows=10 loops=1)
  Sort (cost=42.50..42.53 ...)
    -> HashAggregate (...)
      -> Hash Left Join (...)
          Hash Cond: (p.author_id = u.id)
          -> Seq Scan on posts  ← ⚠️ 全表扫描！需要添加索引
          -> Hash
               -> Index Scan on users ...
Planning Time: 0.345 ms
Execution Time: 1.567 ms
*/

-- 添加缺失的索引
CREATE INDEX CONCURRENTLY idx_posts_author_id ON posts(author_id);
-- CONCURRENTLY: 不阻塞写入，线上建索引推荐使用（不能在事务块内执行；失败会留下 INVALID 索引，需手动清理）
```

---

## 9. 练习 Checklist

- [ ] 配置 Prisma schema，定义 User/Post/Tag 模型
- [ ] 编写一个包含 N+1 问题的查询，然后用 `include` 修复
- [ ] 实现一个使用交互式事务的转账功能（两账户余额更新）
- [ ] 使用 `EXPLAIN ANALYZE` 分析一个慢查询，添加索引后对比
- [ ] 配置 Prisma 的查询日志，观察实际执行的 SQL
