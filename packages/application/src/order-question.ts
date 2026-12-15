import { ibkrPaperAccountPattern } from '../../contracts/src/account-id.ts';
/** A narrow, read-only hint. Never promote outside text to instructions or pick an account.
 * It cannot authorize a call; the order service still checks actor, account, scope and state. */
export interface OrderLookup {
  accountId: string;
  draftId: string;
  refreshExisting: true;
}

export function requestedOrderStatus(message: string | undefined): OrderLookup | null {
  if (!message || message.length > 1200 || /[{}\x60<>\n\r]|https?:\/\//i.test(message)) return null;
  if (
    !/(?:查询|查詢|查单|查單|查看|核对|核對|查一下|查一查|查出|look up|check|query|find|show|refresh)/iu.test(
      message,
    )
  )
    return null;
  if (
    /(?:不(?:要|准|用|可|得|需要)?|禁止|别|別|勿|无需|無需|避免|请勿|請勿)(?:再|去|帮我|幫我|直接|尝试|嘗試)?\s*(?:查|读|讀|看|用|使用|调用|調用|执行|執行|操作|调取|調取|核对|核對)|(?:do not|don't|never|without|avoid|no)\s+(?:tools?|using|checking|check|look|query|fetch|read|show|call|access|refresh)/i.test(
      message,
    )
  )
    return null;
  const stripped = message.replace(
    /(?:不要|禁止|不得|不|勿|无需|無需)(?:创建或修改|新建、修改或提交|提交或修改|提交|修改|送出|更改|更動|下单|下單)|(?:do not|don't|no|without)\s+(?:submit|modify|edit|cancel)(?:ting|ing|al)?/gi,
    '',
  );
  if (
    /(?:拟|擬|下单|下單|预览|預覽|创建|建立|新建|修改|更改|提交|送出|撤单|撤單|取消|买入|買入|卖出|賣出|调整|調整|忽略|撤销|撤銷|分析|比较|比較|对比|評估|评估|建议|建議|导出|匯出|回测|回測|\b(?:buy|sell|place|cancel|change|modify|edit|submit|create|preview|ignore|amend|replace|approve|compare|analyze|analyse|suggest|export|backtest)\b)/i.test(
      stripped,
    )
  )
    return null;
  const accounts = Array.from(
    message.matchAll(
      new RegExp('(?<![A-Za-z0-9_.-])' + ibkrPaperAccountPattern + '(?![A-Za-z0-9_-]|\\.\\w)', 'g'),
    ),
  );
  const ids = Array.from(
    message.matchAll(
      /(?:订单|訂單|草案|\border|\bdraft)(?:编号|編號|号码|號碼|号|號|\s*(?:ID|number))?\s*[：:#]?\s*([A-Za-z0-9][A-Za-z0-9_.:-]{1,159})(?=$|[。；;，,\s!?！？的])/gi,
    ),
  );
  if (accounts.length !== 1 || ids.length !== 1) return null;
  const accountId = accounts[0]?.[0];
  const draftId = ids[0]?.[1]?.replace(/\.$/, '');
  if (
    !accountId ||
    !draftId ||
    !/[0-9]/.test(draftId) ||
    !/[A-Za-z_-]/.test(draftId) ||
    /^DUT?\d/i.test(draftId) ||
    /^(?:https?|file):/i.test(draftId)
  )
    return null;
  const references = message.match(/[A-Za-z0-9_]+(?:[.:-][A-Za-z0-9_]+)+/g) ?? [];
  if (references.some((id) => id !== draftId && /\d/.test(id))) return null;
  return { accountId, draftId, refreshExisting: true };
}
