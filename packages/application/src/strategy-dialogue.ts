import type { ConversationMessage } from '../../domain/src/personal-workspace.ts';

/** For a plain-language preview, the tool already has the real current user text.
 * Only reuse the immediate prior user turn if the user explicitly references it. */
export function strategyDialogue(
  message: string,
  history: readonly ConversationMessage[],
  scopes: readonly string[],
  hasFiles: boolean,
): { previous?: string } | undefined {
  if (hasFiles || message.length > 2000 || !scopes.includes('portfolio')) return undefined;
  if (
    !/(?:design_strategy|策略|strategy)/i.test(message) ||
    !/(?:预览|預覽|追问|追問|澄清|clarif|preview)/i.test(message)
  )
    return undefined;
  if (
    /(?:不要|禁止|不得|别|別|勿)\s*(?:使用|调用|調用|呼叫)?\s*(?:工具|design_strategy)|\b(?:without tools?|no tools?|do not (?:use|call))\b/i.test(
      message,
    )
  )
    return undefined;
  if (
    !/(?:上(?:一?[轮輪]|一?[条條]提[问問]|次提[问問])|(?:合[并併]|整合|[结結]合|一起).{0,10}(?:两轮|兩輪)|(?:两轮|兩輪).{0,10}(?:合[并併]|整合|[结結]合|一起)|previous (?:turn|question)|both (?:messages|turns))/i.test(
      message,
    )
  )
    return {};
  if (
    /(?:不要|不再|不必|别|別|勿|忽略|忘记|忘記).{0,12}(?:上[一轮輪次条條]|前[一輪轮]|两轮|兩輪)|(?:ignore|omit|forget|without).{0,12}previous/i.test(
      message,
    )
  )
    return {};
  const last = history.at(-1);
  const prior = history.at(-2);
  if (
    last?.role !== 'assistant' ||
    prior?.role !== 'user' ||
    prior.content.length > 2000 ||
    !Array.isArray(prior.allowedScopes) ||
    !prior.allowedScopes.includes('portfolio') ||
    (prior.attachments !== undefined &&
      (!Array.isArray(prior.attachments) || prior.attachments.length)) ||
    !/(?:design_strategy|策略|strategy)/i.test(prior.content)
  )
    return {};
  return { previous: prior.content };
}

/** Keep request wording next to read-only model previews without treating
 * instructions about the reply as financial answers. Human save requests
 * always pass through the original full-text validator. */
export function separateStrategyRequests(turns: readonly string[]): {
  parameters: string[];
  requests: { turn: number; text: string }[];
} {
  const requests: { turn: number; text: string }[] = [];
  const parameters = turns.map((message, index) => {
    const sentences = message
      .split(/[。；;\n]|[.](?=\s|$)/)
      .map((s) => s.trim())
      .filter(Boolean);
    return sentences
      .filter((text) => {
        if (
          requests.length >= 12 ||
          text.length > 500 ||
          /[\d%％$€¥=一二三四五六七八九十百千万亿]+(?:年|月|日|股|元|手|周|倍)|[\d%％$€¥=]|保守|稳健|穩健|平衡|适中|適中|进取|進取|激进|激進|美元|港币|港幣|时区|時區|止损|止損|设为|設為|改为|改為|[A-Z]{2,}/.test(
            text,
          )
        )
          return true;
        const instruction =
          /^(?:请|請)?(?:只|仅|僅)?(?:列出|核对|核對|澄清|询问|詢問|追[问問]|[预預][览覽])/.test(
            text,
          ) ||
          /^(?:请|請)(?:将|將|调|呼|合|整|用).{0,100}(?:design_strategy|策略工具).{0,100}(?:预览|預覽)/i.test(
            text,
          ) ||
          /^(?:please )?(?:only )?(?:preview (?:the |my )?strategy|list missing (?:inputs|parameters)|ask (?:about|for) (?:any )?missing|do not (?:save|trade))\b/i.test(
            text,
          );
        if (!instruction) return true;
        requests.push({ turn: index + 1, text });
        return false;
      })
      .join('\n');
  });
  return { parameters, requests };
}
