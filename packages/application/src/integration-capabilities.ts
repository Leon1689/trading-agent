import {
  IntegrationCapabilitiesSchema,
  IntegrationConfigurationSchema,
} from '../../contracts/src/integration-capabilities.ts';
import type {
  IntegrationCapability,
  IntegrationConfiguration,
} from '../../contracts/src/integration-capabilities.ts';
import type { ReadProviderOperation } from '../../contracts/src/provider-operations.ts';

export const paperUnavailable = Object.freeze([
  'paper.modify',
  'paper.fx',
  'paper.funds',
  'paper.conditional',
  'paper.oco',
  'paper.multileg',
] as const);
/** Reports implemented adapter operations and configuration, never credentials or live connectivity. */
export function integrationCapabilities(input: IntegrationConfiguration): IntegrationCapability[] {
  const config = IntegrationConfigurationSchema.parse(input);
  function read(
    id: IntegrationCapability['id'],
    enabled: boolean,
    operations: ReadProviderOperation[],
    constraints: string[],
  ): IntegrationCapability {
    const synthetic = config.sourceMode === 'synthetic';
    const available = synthetic
      ? operations.filter((name) => config.syntheticOperations.includes(name))
      : operations;
    return {
      id,
      mode: synthetic ? 'SYNTHETIC' : 'EXTERNAL',
      configured: synthetic ? available.length > 0 : enabled,
      connectionVerified: false,
      access: 'READ_ONLY',
      operations: available,
      unavailable: synthetic ? operations.filter((name) => !available.includes(name)) : [],
      constraints: [
        synthetic
          ? '只显示明确配置的合成夹具；不能作为真实来源证据。'
          : '存在配置不代表认证、数据订阅或账户已验证。',
        ...constraints,
      ],
      liveAllowed: false,
    };
  }
  const paper = config.executionMode === 'IBKR_PAPER' && config.paperConfigured;
  const optional: IntegrationCapability['operations'] = [];
  if (paper && config.paperAmendments) optional.push('paper.modify');
  if (paper && config.paperConversions && config.sourceMode === 'live' && config.ibkrRead)
    optional.push('paper.fx');
  return IntegrationCapabilitiesSchema.parse([
    read(
      'fmp',
      config.fmp,
      [
        'market.quote',
        'market.overview',
        'market.history',
        'market.news',
        'market.profile',
        'market.financials',
        'market.analysts',
        'market.screen',
        'market.earnings',
      ],
      ['行情、公司与事件资料共用FMP只读传输；逐字段保留来源和缺项。'],
    ),
    read(
      'alpaca',
      config.alpaca,
      ['market.options'],
      ['期权数据依赖订阅及精确合约身份，不用于券商下单。'],
    ),
    read(
      'ibkr-read',
      config.ibkrRead,
      ['broker.accounts', 'broker.snapshot'],
      ['只读账户白名单与模拟执行白名单分别配置。'],
    ),
    read(
      'kalshi',
      config.prediction,
      ['predict.markets', 'predict.detail', 'predict.orderbook'],
      ['独立平台身份；不下注、签署钱包或改变账户。'],
    ),
    read(
      'polymarket',
      config.prediction,
      ['predict.markets', 'predict.detail', 'predict.orderbook'],
      ['独立平台身份；缺少结果token或盘口时不猜测。'],
    ),
    read(
      'sec',
      config.sec === true,
      ['market.filings', 'market.disclosures', 'market.companyBrief'],
      ['仅固定 SEC 公开申报索引与公司事实。按 CIK、标的、报告期、币种和申报编号核对，不读取账户。'],
    ),
    read(
      'federalreserve',
      config.federalreserve === true,
      ['market.policy'],
      ['仅按栏目读取美联储货币政策与银行监管公告，公布时间不代表生效时间。'],
    ),
    read(
      'alphavantage',
      !!config.alphavantage,
      ['market.alphaOptions'],
      [
        config.alphavantage === 'DEMO'
          ? '仅 IBM 公开演示日表，不代表个人订阅。'
          : '历史期权日表，字段时点和计量倍率未核实。',
      ],
    ),
    read(
      'taifex',
      config.taifex === true,
      ['market.taifexOptions'],
      ['期权日表仅限一般时段，Delta 生效日未知。'],
    ),
    read(
      'twse',
      config.twse === true,
      ['market.twseStocks', 'market.twseIndex'],
      ['交易所盘后日数据，具体发布时刻与延迟未知。'],
    ),
    read(
      'treasury',
      config.treasury === true,
      ['market.parCurve'],
      ['仅读取美国财政部公布的日度平价收益率，不自动用作模型参数。'],
    ),
    {
      id: 'ibkr-paper',
      mode: 'PAPER',
      configured: config.executionMode === 'IBKR_PAPER' && config.paperConfigured,
      connectionVerified: false,
      access: 'PAPER_HUMAN_CONFIRM',
      operations: [
        'paper.session',
        'paper.search',
        'paper.options',
        'paper.preview',
        'paper.find',
        'paper.submit',
        'paper.cancel',
        'paper.reply',
        ...optional,
      ],
      unavailable: paperUnavailable.filter((x) => !optional.includes(x)),
      constraints: [
        '只有明确PAPER和DU白名单可用；每次提交、撤单和券商警告均须界面人工确认。',
        '股票或单腿期权限价单与模拟换汇独立审批。修改草案不会改变券商挂单。',
        '后台任务仅研究、提醒、查询或拟草案，不能获得人类确认权限。',
        'LOCAL_PAPER为独立本地模拟，不等于IBKR PAPER；LIVE未授权。',
      ],
      liveAllowed: false,
    },
  ]);
}
