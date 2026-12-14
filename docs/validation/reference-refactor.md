# 参考架构优化：验证记录

日期：2026-12-06。基线：trading agent 3.5.0，Git HEAD `2d1a9f5e008893344bf1e57e67e480eb2762efe7` 加此前已存在的设计规范变更。本轮在独立源码副本中修改和验证，再按文件校验值同步到开发目录；没有运行参考项目、用户账户或真实模型。

## 改动范围

- OrderMonitor 从 `new OrderMonitor(this)` 拆为 domain、application、infrastructure 三个严格 TypeScript 模块；原 JS 导出与调用保持兼容。
- 应用层仅持有仓储、查单、通知、审计、时钟与配置端口。OrderReader 没有提交、审批、撤单或换汇方法。SQLite 适配器以 zod 校验持久记录和查单投影。
- AST 架构检查器纳入日常检查，新层拒绝反向依赖、循环、动态/间接加载逃逸、别名和目录逃逸。旧式直接整服务注入由 5 处减为 4 处，旧债务预算不允许增加。
- 兼容包在临时目录将同一份 TS 编译为包内 JS，并声明运行依赖，避免安装后访问仓库兄弟目录或依赖 TS stripping。

## 运行结果

| 验证 | 结果与范围 |
|---|---|
| `npm test` | **441/441 通过，0 失败、0 跳过**；包含此前 338 项、12 项新监控边界测试、89 项架构检查器测试、2 项隔离包测试。 |
| `npm run check` | 通过：原清单/入口检查、严格 TS、架构守卫、114 项设计声明与证据完整性。 |
| 监控及对账回归 | 原有 19 项与新增 12 项共 31 项通过；覆盖租约竞争、过期恢复、暂停后迟到响应、未知结果只查询、通知去重、终态与事务回滚等。 |
| 架构负例 | 89 项通过；包含未跟踪文件、类型循环、再导出、动态导入、require 变体、路径及符号链接越界、tsconfig 重定向和旧债务增长。 |
| 完整打包 | 保持原命名的 preset 1.2.2、ledger 1.2.3、trading 3.5.0 三个兼容 tarball 均生成成功；产物没有写回源码。 |
| 隔离安装包 | tarball 解压到独立 node_modules，关闭 TypeScript stripping 后 monitor 可导入；声明依赖齐备时原 main/host/agent 可导入，默认只读服务可构造并执行空 tick；编译错误时不产包。 |
| 本地浏览器 | 独立合成数据目录启动旧 Web；对账/订单未配置状态可显示，期权定价可以执行。没有提交订单或启动账户连接。 |
| `check:design` / `check:complete` | 审计有效但整体未完成：114 项中 7 项 IN_PROGRESS、107 项 TODO、0 项 VERIFIED；严格门槛应返回 1。 |

浏览器使用 CALL、S=100、K=100、T=30/365 年、r=0.05、q=0、vol=0.2 的用户合成场景，结果 price=2.4933768194、delta=0.5399635456；界面明确标示非可执行报价、未启用订单提交。此项仅验证原 UI 与确定性计算仍可运行，不作为新监控外部联调或整套财务正确性的证明。

## 证据与边界

对应测试源码为 `packages/trading/test/order-monitor-boundary.test.js`、原 `reconciliation-monitor.test.js`、`scripts/check-architecture.test.mjs` 和 `scripts/package-trading.test.mjs`。需求矩阵保存相关实现、测试及本记录的 SHA-256；完整运行日志和同步清单归档到个人知识库 S037。

类型检查当前只覆盖新增三个 TS 模块。架构检查扫描这三个模块、一份 tsconfig 和 55 个旧 JS 文件；旧 JS 仅核对直接 `new Constructor(...this...)`，不证明任意动态代码均已解耦。当前拒绝 tsconfig 的 paths/baseUrl/extends，后续配置复用必须先实现相应解析。TypeScript 固定 5.9.3，供稳定 Compiler API 与 tsc 编译使用；zod 固定 4.6.7。

本轮没有完成 10 个任务工具替换、Hono 主路由、React/Vite 三块界面、统一事件流/outbox 或全部 BOBBY 能力。七项仅记录局部进度，不能因本轮测试通过改为全项目 VERIFIED。原生 Pi SDK 1.6.0、原生能力、文件/Shell/网络独立权限、只读数据接口及 IBKR PAPER 人工确认约束均保留；LIVE 没有启用。真实模型、行情和 IBKR PAPER 账户仍未联调。
