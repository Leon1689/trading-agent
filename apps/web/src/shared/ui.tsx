import type { MessageKey } from './messages.ts';
import { UiInputError } from './input-error.ts';
import { useI18n } from './i18n.tsx';
import type { ReactNode } from 'react';
import {
  ConnectionFailure,
  ReadTimeoutFailure,
  RequestFailure,
  WriteTimeoutFailure,
} from './api.ts';
import { conversionFailures } from './conversion-notices.ts';
import { amendmentFailures } from './amendment-notices.ts';
import { fundingFailures } from './funding-notices.ts';
import { protectionFailures } from './protection-notices.ts';
import { localizedDisplay } from './models.ts';

const privateRecordErrors: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ...protectionFailures,
  ...fundingFailures,
  ...amendmentFailures,
  ...conversionFailures,
  [
    'BUDGET_PROTECTION_SOURCE_CHANGED',
    '账户来源已变化。请核对连接，确认需要更换时，先暂停并重置原峰值。',
  ],
  ['BUDGET_BLOCKED', '本次提交未通过账户共享额度，请核对暂停状态、现金、股份和频率。'],
  ['BUDGET_PROTECTION_CHANGE', '重置或移除保护须先保存暂停，再单独确认，恢复需另行保存。'],
  ['BUDGET_PROTECTION_SOURCE', '请核对独立只读授权、账户选择及模拟环境，原有复核无法继续使用。'],
  ['BUDGET_EVIDENCE_CHANGED', '账户保护依据或额度已变化，请刷新账户并重新核对确认卡。'],
  ['BUDGET_POLICY_CHANGED', '账户保护依据或额度已变化，请刷新账户并重新核对确认卡。'],
  ['CHAT_ACCOUNT_CHANGED', '账户范围和原会话不同。请切回原范围或新建会话。'],
  ['CHAT_CONTEXT_INVALID', '保留了原记录。无法核对旧约束，请新建会话。'],
  ['CHAT_CONSTRAINT_INVALID', '请单独发送需要固定的文字，最多 1400 个字符。'],
  ['HISTORY_SCOPE_REQUIRED', '这段历史包含之前获准的私人数据。请重新允许所需范围，或新建空会话。'],
  ['CHAT_CONTEXT_STALE', '研究约束已变化，请刷新会话。'],
  ['ALLOCATION_REVIEW_REQUIRED', '请在持仓简报复核本行最新资金、持仓、挂单和订单预览。'],
  ['ALLOCATION_READ_REQUIRED', '请先在持仓简报读取并保存账户快照。'],
  ['ALLOCATION_SOURCE_CHANGED', '账户、计划、快照或草稿已变化，请选最新记录重新复核。'],
  ['ALLOCATION_READ_DENIED', '当前账户没有独立券商只读权限，请核对连接和范围。'],
  ['ALLOCATION_MIXED_IDENTITY', '请核对目标类别、合约代码、行权价、标的和挂单方向。'],
  ['ALLOCATION_MIXED_COVER', '挂单和交割同时占用的股票超过现有持仓。'],
  ['ALLOCATION_OPTION_EXPIRY', '合约已到期或到达 UTC 到期日，请先更新交割状态。'],
  ['ALLOCATION_OPTION_ORDER', '期权挂单方向、开平或剩余张数与持仓不符。'],
  ['ALLOCATION_SHORT_TARGET', '同一空头合约不能同时设为多头目标。'],
  ['ALLOCATION_DRAFT_LIMIT', '数量或价格超出草稿范围，请调整资金计划。'],
  ['ALLOCATION_DRAFT_CONFLICT', '同一时点的草稿参数不同，请核对原草稿并更新快照。'],
  ['ALLOCATION_FUNDING', '资金或现金保留额不足'],
  ['ALLOCATION_PAUSE_LINE', '快照净值已低于暂停线'],
  ['ALLOCATION_ORDER_CASH', '挂单现金占用不足以覆盖限价本金或超过总现金'],
  ['ALLOCATION_MISSING_PRICE', '有目标标的缺少价格'],
  ['ALLOCATION_STALE_SNAPSHOT', '数据过期或来自未来，请更新快照'],
  [
    'INVALID_STRATEGY_RECORD',
    '策略记录无法核对。请检查估值日期、成交单价、数量、期权乘数、费用和现金变动。',
  ],
  [
    'LOCAL_HISTORY_MISMATCH',
    '本地账户、成交或估值不一致。请核对起始日、每个持仓的收盘价和账户版本。',
  ],
  ['LOCAL_HISTORY_ASSIGNED', '这个模拟账户已经绑定另一策略版本，不能重复归属。'],
  ['LOCAL_HISTORY_CHANGED', '账户记录或收盘价已变化，请重新预览。'],
  ['LOCAL_ACCOUNT_MISSING', '找不到可核对的本地模拟账户，请刷新账户列表。'],
  ['ARENA_CHANGED', '榜单或历史记录已变化，请重新读取后翻页。'],
  ['RECORD_CONFLICT', '该来源编号已用于不同内容，请保留原记录并另选来源版本。'],
  ['STRATEGY_RESEARCH_NOT_FOUND', '请核对固定策略版本和已授权的读取范围。'],
  ['TOOL_CONTRACT', '读取工具与已核对的定义不一致。请由部署方核对工具清单和字段映射。'],
  ['UPSTREAM_AUTH', '数据源未接受当前授权。请检查授权状态，不要在对话中输入令牌。'],
  ['ACCOUNT_IDENTITY', '账户身份或环境无法核对，已停止读取。请核对账户白名单和模拟账户设置。'],
  ['PERSONAL_RECORD_INVALID', '个人记录的内容或校验值无效，已保留原记录。'],
  ['PERSONAL_RECORD_STALE', '记录、引用或登录已变化，请刷新列表并重新预览。'],
  ['PERSONAL_RECORD_SCOPE_REQUIRED', '请先允许本人查看本地记录。'],
  ['PERSONAL_DATA_PREVIEW_STALE', '个人字段、登录或确认已变化，请重新预览。'],
]);
export function ErrorNotice({ error }: { error: unknown }): ReactNode {
  const t = useI18n();
  if (!error) return null;
  const key = error instanceof RequestFailure ? privateRecordErrors.get(error.code) : undefined;
  const message = key
    ? t(key)
    : error instanceof RequestFailure && error.code === 'CONTRIBUTION_DAILY'
      ? t('日收益依据与固定快照、成交、现金或净损益不符，未创建新版本。')
      : error instanceof UiInputError
        ? t(error.key, error.values)
        : error instanceof ConnectionFailure
          ? t(error.messageKey)
          : error instanceof ReadTimeoutFailure
            ? t('读取超过30秒，已停止等待。请检查连接后重新读取当前状态。')
            : error instanceof WriteTimeoutFailure
              ? t('写入等待超过两分钟，结果未知。请先重新读取当前状态，核对后再操作。')
              : error instanceof Error
                ? error.message
                : t('请求未完成，请检查当前状态。');
  return (
    <div className="notice error" role="alert">
      <strong>{t('需要处理')}</strong>
      <p>{message}</p>
      {error instanceof RequestFailure && error.code === 'PI_UNCONFIGURED' && (
        <p>{t('模型尚未配置。可以先使用下方确定性研究与计算任务。')}</p>
      )}
      {error instanceof RequestFailure && error.code === 'AUTH_REQUIRED' && (
        <p>{t('会话已失效，请从启动链接重新连接。未完成的写入请先核对结果。')}</p>
      )}
      {error instanceof RequestFailure &&
        (error.code === 'VERSION_CONFLICT' || /(?:_STALE|_EXPIRED)$/.test(error.code)) && (
          <p>{t('内容已更新或过期，请先刷新并核对最新版本。')}</p>
        )}
      {error instanceof RequestFailure && (
        <small>
          {error.code}
          {error.traceId ? ` · ${error.traceId}` : ''}
        </small>
      )}
    </div>
  );
}
export function EmptyState({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <div className="empty-state">
      <span aria-hidden="true">◌</span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Metric({
  label,
  value,
  hidden = false,
}: {
  label: string;
  value: unknown;
  hidden?: boolean;
}): ReactNode {
  const t = useI18n();
  return (
    <div className="metric">
      <dt>{label}</dt>
      <dd>{hidden ? '••••' : localizedDisplay(value, t)}</dd>
    </div>
  );
}
export function Status({ value }: { value: string }): ReactNode {
  const t = useI18n();
  const labels: Record<string, string> = {
    COMPLETE: t('研究完成'),
    NEEDS_INPUT: t('待补充'),
    PARTIAL: t('数据不完整'),
    BLOCKED: t('已阻断'),
    READY: t('待预览'),
    PREVIEWED: t('待人工核对'),
    UNMATCHED: t('最新状态待核实'),
    INACTIVE: t('未激活'),
    ACKNOWLEDGED: t('券商已接收'),
    PARTIALLY_FILLED: t('部分成交'),
    FILLED: t('已全部成交'),
    CANCELLED: t('已撤单'),
    EXPIRED: t('已过期'),
    REJECTED: t('已拒绝'),
    DECLINED: t('已拒绝券商警告'),
    SUBMITTING: t('提交处理中'),
    AWAITING_HUMAN: t('待人工确认'),
    UNKNOWN: t('结果未知'),
    AWAITING_BROKER_REPLY: t('券商警告'),
    CANCEL_PENDING: t('撤单处理中'),
    RUNNING: t('处理中'),
    IDLE: t('就绪'),
    FAILED: t('已中断'),
    DISCARDED: t('草案已放弃'),
  };
  return <span className={`status status-${value.toLowerCase()}`}>{labels[value] ?? value}</span>;
}
