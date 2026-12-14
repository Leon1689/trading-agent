import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';

type Target = 'READ_ONLY' | 'IBKR_PAPER';
interface IbkrPreflight {
  target: Target;
  configurationMatches: boolean;
  sessionChecked: false;
  executionMode: DeploymentConfiguration['execution']['mode'];
  readAccounts: number;
  paperAccounts: number;
  sharedPaperAccounts: number;
  amendmentAccounts: number;
  conversionAccounts: number;
  issues: string[];
  reminders: string[];
}

/** Inspect an isolated IBKR profile. Never infer connectivity, permissions or PAPER from account names. */
export function assessIbkrConfiguration(
  { providers, execution }: Pick<DeploymentConfiguration, 'providers' | 'execution'>,
  target: Target,
): IbkrPreflight {
  const read = providers.ibkr;
  const paper = execution.mode === 'IBKR_PAPER' ? execution.ibkr : null;
  const readIds = new Set(read?.accountIds);
  const sameGateway = read && paper && read.baseUrl === paper.baseUrl;
  const shared =
    sameGateway && providers.mode === 'live'
      ? paper.accountIds.filter((id) => readIds.has(id)).length
      : 0;
  const issues: string[] = [];
  const reminders = [
    '只检查本地配置。尚未核实 Gateway 登录、只读连接状态、账户权限或 PAPER 会话。',
  ];
  if (providers.mode !== 'live') issues.push('合成数据不能用于 IBKR 联调。请核对 providers.mode。');
  if (!read) issues.push('缺少 providers.ibkr 只读网关和账户白名单。');
  if (providers.moomoo || providers.webull || providers.rockflow)
    issues.push('还配置了其他券商。只读连接会一并检查，请为 IBKR 使用独立配置。');
  if (execution.mode !== target)
    issues.push(
      target === 'READ_ONLY'
        ? '只读验收需要 execution.mode 为 READ_ONLY。'
        : '模拟联调需要独立的 IBKR_PAPER 配置。LOCAL_PAPER 仅为本机模拟。',
    );
  if (target === 'IBKR_PAPER' && read && paper) {
    if (!sameGateway) issues.push('只读和 PAPER 网关地址不一致。请核对协议、主机和端口。');
    if (paper.accountIds.some((id) => !readIds.has(id)))
      issues.push('部分或全部 PAPER 账户未列入只读白名单。请核对本次联调范围。');
  }
  if (readIds.has('DU1234567') || paper?.accountIds.includes('DU1234567'))
    reminders.push('发现与公开示例相同的账户编号，请在本机核对是否已替换。');
  if (read?.baseUrl.startsWith('http:') || paper?.baseUrl.startsWith('http:'))
    reminders.push('配置使用 HTTP。请核对本机网关和受信任的 HTTPS 证书。');
  if (readIds.size === 1) reminders.push('仅配置了一个只读账户，多账户切换仍需第二个可访问账户。');
  return {
    target,
    configurationMatches: issues.length === 0,
    sessionChecked: false,
    executionMode: execution.mode,
    readAccounts: readIds.size,
    paperAccounts: paper?.accountIds.length ?? 0,
    sharedPaperAccounts: shared,
    amendmentAccounts: paper?.amendmentAccountIds?.length ?? 0,
    conversionAccounts: paper?.conversionLimits?.length ?? 0,
    issues,
    reminders,
  };
}
