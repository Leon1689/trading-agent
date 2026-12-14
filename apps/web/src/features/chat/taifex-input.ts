import { readDailyFilters } from './daily-options-input.ts';
import { TaifexQuerySchema } from '../../../../../packages/contracts/src/taifex-options.ts';
export function taifexInput(
  form: FormData,
  page: number,
  snapshot?: string,
): ReturnType<typeof TaifexQuerySchema.safeParse> {
  const { raw, filters } = readDailyFilters(form, page, snapshot);
  return TaifexQuerySchema.safeParse({
    ...filters,
    product: raw('product'),
    series: raw('series'),
  });
}
