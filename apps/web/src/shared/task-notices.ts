import type { Translate } from './i18n.tsx';
import type { MessageKey } from './messages.ts';
const notices = new Map<string, MessageKey>([
  ['本轮仅查询指定订单，请保持原账户和订单编号。', '本轮仅查询指定订单，请保持原账户和订单编号。'],
  [
    '请明确填写本次订单的账户，账户选择不会自动填入草案。',
    '请明确填写本次订单的账户，账户选择不会自动填入草案。',
  ],
  [
    '只读查单不能同时修改订单参数；请分别明确请求。',
    '只读查单不能同时修改订单参数；请分别明确请求。',
  ],
  ['请补齐此项；不会以默认订单参数替代。', '请补齐此项；不会以默认订单参数替代。'],
  ['本次未查到订单，仅保留上次已知记录。', '本次未查到订单，仅保留上次已知记录。'],
  ['查单结果与原订单不一致，请在券商核对。', '查单结果与原订单不一致，请在券商核对。'],
  ['原草案未绑定本轮所选账户。', '原草案未绑定本轮所选账户。'],
  ['草案版本已变化，请读取当前版本。', '草案版本已变化，请读取当前版本。'],
  ['查单或指定版本时必须提供原草案ID。', '查单或指定版本时必须提供原草案ID。'],
  [
    '草案或预览与本次订单条件不一致，请在收件箱核对原记录。',
    '草案或预览与本次订单条件不一致，请在收件箱核对原记录。',
  ],
  ['请核对模拟账户、合约和订单价格。', '请核对模拟账户、合约和订单价格。'],
  ['股票草案不能同时包含期权参数。', '股票草案不能同时包含期权参数。'],
  ['只读查单服务不可用。', '只读查单服务不可用。'],
  [
    'File declaration only. It has not been independently checked against the issuer.',
    '依据已导入文件的范围声明，未经独立核验。',
  ],
  [
    'Source page does not prove a complete calendar or absence of events.',
    '来源页不能证明日历完整或没有事件。',
  ],
  [
    'Only unambiguous release times are converted. Announcement dates retain the source calendar.',
    '仅换算无歧义的发布时间，公告日期保留来源日历。',
  ],
  [
    'Source amounts and per-share basis have not been independently verified.',
    '金额和每股口径未经独立核实。',
  ],
  [
    'Multiple source rows share symbol/date; no revision was automatically selected.',
    '同一标的和日期有多条记录，未自动选择修订版本。',
  ],
  ['Source unavailable.', '来源不可用'],
  ['source_timestamp_or_feed_delay_not_guaranteed', '来源时点或数据延迟未获保证。'],
  ['calendar_source_page_not_full_market', '来源页不能证明日历完整或没有事件。'],
  ['calendar_release_timezone_unverified', '逐行核对发布时间和时区。'],
  ['calendar_row_currency_unverified', '逐行核对币种，缺项保持未知。'],
  ['response_truncated_to_configured_limit', '本次只显示上限内的记录。'],
  ['no_rows_returned', '来源没有返回记录'],
  ['CALENDAR_PAGE_CHANGED', '来源页已变化或不可用，请从页首重新读取。'],
  [
    '仅反映指定本地文件的完整性声明，未经发行人或订阅源独立核验。',
    '仅反映指定本地文件的完整性声明，未经发行人或订阅源独立核验。',
  ],
  [
    '当前返回范围不足以证明完整日历或确无事件，时间及币种按每行可核对资料解释。',
    '当前返回范围不足以证明完整日历或确无事件，时间及币种按每行可核对资料解释。',
  ],
  ['尚未独立核验订阅权限。', '尚未独立核验订阅权限。'],
  ['指标单位或计算时点未核实。', '指标单位或计算时点未核实。'],
  ['合约主档未读完或未配置。', '合约主档未读完或未配置。'],
  ['合约主档身份或数据缺失。', '合约主档身份或数据缺失。'],
  ['供应商未返回此项。', '供应商未返回此项。'],
  ['供应商数据时点未确认。', '供应商数据时点未确认。'],
  ['财报日历不可用。', '财报日历不可用。'],
]);
/** Translate only known service notices. Other text is always displayed as received. */
export function taskNotice(value: string, t: Translate): string {
  const key = notices.get(value);
  return key ? t(key) : value;
}
