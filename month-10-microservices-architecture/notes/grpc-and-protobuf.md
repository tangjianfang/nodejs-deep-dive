# gRPC 与 Protobuf 深度解析

## 1. gRPC vs REST

| 特性 | REST (JSON) | gRPC (Protobuf) |
|------|------------|-----------------|
| 协议 | HTTP/1.1 | HTTP/2 |
| 序列化 | JSON（文本）| Protobuf（二进制）|
| 大小 | 较大 | 小 3-10x |
| 速度 | 较慢 | 快 2-7x |
| 类型安全 | 手动（OpenAPI）| 自动（.proto 文件）|
| 流式传输 | 困难 | 原生支持 |
| 浏览器支持 | ✅ | 需要 grpc-web（或 Connect 协议）|
| 适用场景 | 公开 API | 服务间通信 |

---

## 2. Protobuf 定义

```protobuf
// user.proto
syntax = "proto3";
package user;

service UserService {
  rpc GetUser       (GetUserRequest)       returns (User);
  rpc CreateUser    (CreateUserRequest)    returns (User);
  rpc ListUsers     (ListUsersRequest)     returns (stream User);    // 服务端流
  rpc WatchUsers    (stream UserEvent)     returns (stream User);    // 双向流
}

message User {
  uint32 id    = 1;
  string name  = 2;
  string email = 3;
  repeated string roles = 4;   // 数组
  uint64 created_at = 5;
}

message GetUserRequest  { uint32 id = 1; }
message CreateUserRequest { string name = 1; string email = 2; }
message ListUsersRequest { uint32 page = 1; uint32 page_size = 2; }
message UserEvent { string type = 1; }
```

---

## 3. Node.js gRPC 实现

```javascript
// npm install @grpc/grpc-js @grpc/proto-loader

const grpc       = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

const packageDef = protoLoader.loadSync('user.proto', {
  keepCase: true, longs: String, enums: String, defaults: true, oneofs: true,
});
const proto = grpc.loadPackageDefinition(packageDef).user;

// ─── 服务端 ──────────────────────────────
const server = new grpc.Server();

server.addService(proto.UserService.service, {
  async getUser(call, callback) {
    const { id } = call.request;
    const user = await db.findById(id);
    if (!user) {
      return callback({ code: grpc.status.NOT_FOUND, message: `User ${id} not found` });
    }
    callback(null, user);
  },

  async listUsers(call) {
    const users = await db.findAll();
    for (const user of users) {
      call.write(user);      // 流式写入
    }
    call.end();
  },
});

server.bindAsync('0.0.0.0:50051', grpc.ServerCredentials.createInsecure(), (err) => {
  if (err) throw err;
  // grpc-js ≥ 1.10 起 bindAsync 成功即开始服务，server.start() 已弃用（调用会打印弃用警告）
});

// ─── 客户端 ──────────────────────────────
const client = new proto.UserService('localhost:50051', grpc.credentials.createInsecure());

// 一元 RPC（始终设置 deadline，否则对端卡住时调用会一直挂着）
client.getUser({ id: 1 }, { deadline: Date.now() + 3000 }, (err, user) => {
  if (err) return console.error(err); // 超时：err.code === grpc.status.DEADLINE_EXCEEDED
  console.log(user);
});

// 服务端流
const stream = client.listUsers({ page: 1, page_size: 10 });
stream.on('data', (user) => console.log(user));
stream.on('end', () => console.log('Stream ended'));
```

> 版本提示（2026-12 核对 npm）：`@grpc/grpc-js` 1.14.x、`@grpc/proto-loader` 0.8.x。TypeScript 项目可考虑 `ts-proto` 或 `@bufbuild/protobuf`（Protobuf-ES）+ `@connectrpc/connect` 生成类型安全的代码；Connect 协议可直接被浏览器调用。

---

## 4. Protobuf 序列化原理

```
JSON: {"id":1,"name":"Alice","email":"alice@example.com"}
       → 51 字节（JSON.stringify 的紧凑格式）

Protobuf wire format:
  Field 1 (id=1):    0x08 0x01
  Field 2 (name):    0x12 0x05 Alice
  Field 3 (email):   0x1A 0x11 alice@example.com
  → 28 字节（2 + 7 + 19，约小 45%）

类型编码 (wire type):
  0 = Varint (int32, int64, bool, enum)
  1 = 64-bit (fixed64, double)
  2 = Length-delimited (string, bytes, message)
  5 = 32-bit (fixed32, float)

Field tag = (field_number << 3) | wire_type
  id=1 → (1 << 3) | 0 = 0x08
```

---

## 5. 实践 Checklist

- [ ] 编写 .proto 文件，实现一元和服务端流 RPC
- [ ] 用 Postman 或 grpcurl 测试 gRPC 接口
- [ ] 对比 JSON vs Protobuf 序列化大小
- [ ] 实现 gRPC 拦截器（日志、认证）
