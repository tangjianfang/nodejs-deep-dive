# Kubernetes 基础

> 版本参考（2026-12）：最新稳定 minor 为 v1.37（v1.38 处于 RC）。下文用到的 `autoscaling/v2`、sidecar（1.33 GA）、`sleep` 钩子（1.34 GA）均已稳定。

## 1. 核心概念

```
集群架构:
  Control Plane Node（旧称 Master）
    ├── API Server    ← 所有操作的入口
    ├── Scheduler     ← 决定 Pod 运行在哪个 Node
    ├── Controller Manager ← 维护期望状态
    └── etcd          ← 集群状态存储

  Worker Node
    ├── kubelet       ← 管理 Pod 生命周期
    ├── kube-proxy    ← 网络代理
    └── Container Runtime (containerd)
```

---

## 2. 核心资源

### Pod
```yaml
apiVersion: v1
kind: Pod
metadata:
  name: myapp-pod
  labels:
    app: myapp
spec:
  containers:
    - name: myapp
      image: myapp:1.0.0
      ports:
        - containerPort: 3000
      resources:
        requests: { cpu: "100m", memory: "128Mi" }
        limits:   { cpu: "500m", memory: "512Mi" }
      startupProbe:               # 慢启动保护：成功之前不会执行 liveness / readiness
        httpGet:    { path: /health, port: 3000 }
        periodSeconds: 2
        failureThreshold: 30      # 最多等 2s × 30 = 60s
      livenessProbe:
        httpGet:    { path: /health, port: 3000 }
        periodSeconds: 10
      readinessProbe:
        httpGet:    { path: /ready, port: 3000 }
        periodSeconds: 5
```

### Deployment
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: myapp
spec:
  replicas: 3
  selector:
    matchLabels: { app: myapp }
  strategy:
    type: RollingUpdate
    rollingUpdate: { maxSurge: 1, maxUnavailable: 0 }  # 无停机更新
  template:
    metadata:
      labels: { app: myapp }
    spec:
      containers:
        - name: myapp
          image: myapp:1.0.0
```

配合优雅关闭（见 `demo-graceful-shutdown.js`），在 Pod spec 中再加：

```yaml
terminationGracePeriodSeconds: 60     # 默认 30s；preStop 的耗时也算在内
containers:
  - name: myapp
    lifecycle:
      preStop:
        sleep: { seconds: 5 }         # 等 Endpoints / 负载均衡摘除流量；原生 sleep 动作 1.34 GA
        # 更早的版本用：exec: { command: ["/bin/sleep", "5"] }（镜像里须有 sleep）
```

### Service
```yaml
apiVersion: v1
kind: Service
metadata:
  name: myapp-svc
spec:
  selector: { app: myapp }
  ports:
    - port: 80
      targetPort: 3000
  type: ClusterIP    # 内部访问
  # type: LoadBalancer  # 外部访问（云环境）
```

---

## 3. ConfigMap & Secret

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: myapp-config
data:
  NODE_ENV: production
  LOG_LEVEL: info

---
apiVersion: v1
kind: Secret
metadata:
  name: myapp-secrets
type: Opaque
# 注意：base64 只是编码，不是加密。生产环境应启用 etcd 静态加密，或接入 External Secrets / Secrets Store CSI
data:
  DATABASE_URL: <base64 encoded value>
  JWT_SECRET: <base64 encoded value>
```

```yaml
# 在 Deployment 中引用
envFrom:
  - configMapRef:
      name: myapp-config
  - secretRef:
      name: myapp-secrets
```

---

## 4. HPA（自动水平扩缩容）

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: myapp-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: myapp
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

---

## 5. 实践 Checklist

- [ ] 用 minikube 或 kind 搭建本地 K8s 集群
- [ ] 部署 Deployment + Service，验证滚动更新
- [ ] 配置 liveness/readiness probe，观察 Pod 健康检查
- [ ] 配置 HPA，用压测工具触发自动扩容
- [ ] 用 ConfigMap/Secret 管理配置，不在代码中硬编码
