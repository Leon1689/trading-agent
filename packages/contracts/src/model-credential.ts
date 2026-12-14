import { z } from 'zod';

// Check references, never credential values. This projection also works at the native
// launcher boundary where a partially constructed configuration may be supplied.
export const ProviderCredentialNamesSchema = z.object({
  alphavantage: z
    .object({ access: z.enum(['DEMO', 'PERSONAL']).optional(), apiKeyEnv: z.string().optional() })
    .optional(),
  fmp: z.object({ apiKeyEnv: z.string().optional() }).optional(),
  alpaca: z
    .object({
      keyEnv: z.string().optional(),
      secretEnv: z.string().optional(),
      contractMetadata: z
        .object({ keyEnv: z.string().optional(), secretEnv: z.string().optional() })
        .optional(),
    })
    .optional(),
  rockflow: z.object({ accessTokenEnv: z.string().optional() }).optional(),
  moomoo: z.object({ accessTokenEnv: z.string().optional() }).optional(),
  webull: z
    .object({
      appKeyEnv: z.string().optional(),
      appSecretEnv: z.string().optional(),
      accessTokenEnv: z.string().optional(),
    })
    .optional(),
});
export function independentModelKey(
  key: string | undefined,
  providers?: z.infer<typeof ProviderCredentialNamesSchema>,
): boolean {
  if (!key) return true;
  const value = key.toUpperCase();
  if (!/^[A-Z_][A-Z0-9_]{0,100}$/.test(value)) return false;
  if (
    /^(?:NODE_|DYLD_|LD_|OPENSSL_|PI_TRADING_|PI_CODING_AGENT_|TRADING_AGENT_|NPM_CONFIG_|SSH_)/.test(
      value,
    ) ||
    /(?:^|_)(?:BROKER|IBKR|ROCKFLOW|MOOMOO|WEBULL|ALPACA|APPROVAL|CONFIRMATION|CSRF|SESSION)(?:_|$)/.test(
      value,
    ) ||
    [
      'PATH',
      'HOME',
      'TMPDIR',
      'LANG',
      'TERM',
      'HTTP_PROXY',
      'HTTPS_PROXY',
      'ALL_PROXY',
      'NO_PROXY',
      'PI_PACKAGE_DIR',
      'PI_OFFLINE',
      'BASH_ENV',
      'ENV',
    ].includes(value)
  )
    return false;
  const { fmp, alpaca, rockflow, moomoo, webull } = providers ?? {};
  const reserved = [
    providers?.alphavantage?.apiKeyEnv,
    fmp?.apiKeyEnv,
    alpaca?.keyEnv,
    alpaca?.secretEnv,
    alpaca?.contractMetadata?.keyEnv,
    alpaca?.contractMetadata?.secretEnv,
    moomoo?.accessTokenEnv,
    rockflow?.accessTokenEnv,
    webull?.appKeyEnv,
    webull?.appSecretEnv,
    webull?.accessTokenEnv,
  ];
  return reserved.every((reference) => !reference || reference.toUpperCase() !== value);
}
