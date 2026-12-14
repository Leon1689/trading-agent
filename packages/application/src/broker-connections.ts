import {
  BrokerConnectionCatalogSchema,
  BrokerConnectionConfigurationSchema,
} from '../../contracts/src/broker-connections.ts';
import type {
  BrokerConnectionCatalog,
  BrokerConnectionConfiguration,
} from '../../contracts/src/broker-connections.ts';
/** Configuration and published support boundaries only. No authentication probe or token inspection. */
export function brokerConnections(input: BrokerConnectionConfiguration): BrokerConnectionCatalog {
  const config = BrokerConnectionConfigurationSchema.parse(input);
  const state = (configured: boolean): 'BLOCKED' | 'CONFIGURED_UNVERIFIED' =>
    config.mode === 'live' && configured ? 'CONFIGURED_UNVERIFIED' : 'BLOCKED';
  const fixed = {
    inputMode: config.mode,
    connectionVerified: false,
    environmentVerified: false,
    liveWritesAllowed: false,
    reviewedOn: '2026-12-11',
  } as const;
  return BrokerConnectionCatalogSchema.parse([
    {
      ...fixed,
      id: 'IBKR',
      implementation: 'READ_ADAPTER',
      state: state(config.ibkr),
      capabilities: ['ACCOUNTS', 'POSITIONS', 'CASH'],
      region: '账户所属实体、地区和市场订阅需本人核对；本应用未验证当前账户的适用范围。',
      permissions: '本机 Gateway 账户白名单只读；独立 IBKR PAPER 执行须另行配置及逐笔人工确认。',
      limitation: '配置与成功的单次读取均不证明持续在线或账户环境；真实连接验收待完成。',
      documentation: 'https://www.interactivebrokers.com/campus/ibkr-api-page/cpapi-v1/',
    },
    {
      ...fixed,
      id: 'MOOMOO',
      implementation: 'READ_ADAPTER',
      state: state(config.moomoo),
      capabilities: ['ACCOUNTS', 'POSITIONS', 'CASH'],
      region:
        '官方按证券实体、地区和产品划分支持；本应用尚不支持需要子账户或资产类别参数的日本账户。',
      permissions:
        '官方 REST OAuth trade:read；部署仅引用本人提供的 access token 和账户白名单。不会注册客户端或刷新令牌。',
      limitation:
        '本地适配测试通过不等于真实连接。未知估值时点、SHORT 符号、结算现金、FX 时点和期权乘数保持未知；不读取订单或成交。',
      documentation: 'https://open.moomoo.com/api/overview/getting-started',
    },
    {
      ...fixed,
      id: 'ROCKFLOW',
      implementation: 'READ_ADAPTER',
      reviewedOn: '2026-12-13',
      state: state(config.rockflow === true),
      capabilities: ['ACCOUNTS', 'POSITIONS', 'CASH'],
      region: '仅接受单一模拟账户。实际地区资格、授权和返回字段仍待接入核对。',
      permissions:
        '官方 MCP 没有独立只读授权，授权范围含下单、撤单和换汇。本应用仅允许读取账户、持仓和现金。',
      limitation:
        '须由部署方保管模拟凭证并固定工具摘要和字段映射。工具变化、账户不符或缺少 PAPER 标识时停止。没有真实连接验收记录。',
      documentation: 'https://rockflow.ai/zh-Hans/mcp',
    },
    {
      ...fixed,
      id: 'WEBULL',
      implementation: 'READ_ADAPTER',
      state: state(config.webull === true),
      capabilities: ['ACCOUNTS', 'POSITIONS', 'CASH'],
      region: '开发者接口与沙箱不证明用户所在地区或证券实体可用；申请资格和实际账户权限待核对。',
      permissions:
        '官方账户 REST 固定只读签名；明确生产/沙箱和账户白名单。密钥仅本地签名，2FA令牌可单独配置，不自动创建或刷新。',
      limitation:
        '已有账户/持仓/分币种现金适配；逐仓市值、估值时点、组合腿和CSP可用资金保持未知。生产/沙箱配置不证明账户环境，真实连接待验收。',
      documentation: 'https://developer.webull.com/apis/docs/authentication/signature/',
    },
  ]);
}
