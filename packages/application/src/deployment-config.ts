import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';
import {
  IbkrPaperConfigurationSchema,
  validateDeploymentConfiguration,
} from '../../contracts/src/deployment-config.ts';
import type { IbkrPaperConfiguration } from '../../contracts/src/deployment-config.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

export function ibkrExecutionConfig(input: unknown): IbkrPaperConfiguration | null {
  if (input === undefined || input === null) return null;
  const result = IbkrPaperConfigurationSchema.safeParse(input);
  if (!result.success)
    throw new TradingError(
      'INVALID_CONFIG',
      '执行网关仅允许本机/v1/api、PAPER环境与DU模拟账户白名单。',
    );
  return result.data;
}

/** The callback bridges official native validation; no environment values or credentials enter this layer. */
export function resolveDeploymentConfig<Native>(
  input: unknown,
  resolveNative: (value: Record<string, unknown>) => Native,
): Omit<DeploymentConfiguration, 'pi'> & {
  pi: Omit<DeploymentConfiguration['pi'], 'native'> & { native: Native };
} {
  const parsed = validateDeploymentConfiguration(input);
  if (!parsed.success)
    throw new TradingError('INVALID_CONFIG', '部署配置字段、类型或范围无效；请核对配置示例。');
  const config = parsed.data;
  return { ...config, pi: { ...config.pi, native: resolveNative(config.pi.native) } };
}
