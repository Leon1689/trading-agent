# 数据备份、迁移和恢复

2026-12-07 · S118 · 本地数据工具；不会发起模型调用或券商请求。

先正常退出使用该目录的所有应用（包括旧客户端和原生子进程）。备份必须写入已有父目录下的新目录，不能位于源数据目录内部。完整备份包含配置及可能存在的凭据，应放在自己的私有磁盘，不能提交到公开仓库或知识库。

```sh
npm run data:archive -- backup --home /absolute/data/home --destination /absolute/backups/run-001 --offline-confirmed
npm run data:archive -- verify --archive /absolute/backups/run-001
npm run data:archive -- restore --archive /absolute/backups/run-001 --destination /absolute/restores/run-001
```

restore把原数据放到新目录下的`data/home`。它不启动应用；先核对配置、执行环境、权限及绝对资源路径，再明确选择新的`--home`。配置原字节保留，不把只读改成PAPER或LIVE。要回滚，退出新目录上的应用，重新选择原来未改动的home；恢复命令本身不覆盖任何已有目录。已在新目录产生的新数据不合并回旧目录，需要另外备份与核对。

独立原生入口默认数据目录是`home-pi`，位于主home旁。若存在，工具自动作为`native-cli`根完整备份，恢复到`data/native-cli`。Web会话及资源在home内部也保留。显式extra已经覆盖同级目录时不重复；同级路径为符号链接或根冲突则失败。此处修复S117只覆盖主home的遗漏，认证数据也属于私有备份。

自定义`pi.native.agentDir`位于home外时，必须额外明确纳入：

```sh
npm run data:archive -- backup --home /absolute/data/home --destination /absolute/backups/run-002 --offline-confirmed --extra native=/absolute/native/resources
```

外部根恢复到`data/native`。其他外部技能、项目工作区和环境变量不会被擅自扫描，按需要用多个`--extra name=/absolute/path`显式纳入；根不得重复、嵌套或用符号链接。备份记录原目录供人工核对，不能把操作系统环境变量/凭据仓库称为已导出。

旧布局迁移保留已有入口：

```sh
node apps/trading-agent/cli.js migrate --from-harness /absolute/legacy/home --home /absolute/new/home
```

该入口先生成`/absolute/new/home.pre-migration-backup`完整备份，再从固定备份校验复制两个数据库。旧配置/原生JSONL仍完整在原目录和备份中，不自动激活旧权限。需要原生历史和资源时先restore到另一新目录，核对后明确导入原生目录；不使用空库替代。失败不会出现半成品目标，备份保持；重试选另一新目标，不能覆盖原备份。LEGACY备份也可单独使用`backup --layout LEGACY`。

清单版本`trading-agent-data-v1`登记全部文件SHA-256/字节数/可执行位、目录、JSONL行数以及每库schema/user_version、每表行数/主键摘要/完整内容摘要。内容摘要包含精确金额字符串、事件ID和revision，既不转换为浮点也不重新计算余额。验证不能证明来源的真实性或签名，只核对备份一致性。数据库校验使用临时副本，避免SQLite只读打开生成WAL/SHM改动归档。

应用运行锁位于home的`.trading-agent-locks`；正常关闭释放自己的标记。异常崩溃后先核对标记中的PID，确认所有相关进程已退出并另存锁记录，再人工清理确认过的遗留标记；工具不自动删除未知锁。出现WAL/SHM/journal时先用原应用/SQLite恢复正常关闭，不删除日志强行备份。旧程序不认识新锁，因此仍须人工确认离线。

容量上限：每个文件512MiB、每根4GiB/10万文件、每表100万行。超限失败不截断。符号链接和特殊文件需先明确处理。本工具不修改数据库schema、不自动合并冲突、不运行原生会话、不迁移操作系统凭据仓库。27专项/1243全量为隔离数据验证，不是对用户真实资料已执行备份的声明。
