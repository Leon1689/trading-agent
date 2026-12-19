import { z } from 'zod';
import { RemoteSettingsSchema, type RemoteSettings } from './private-mobile.ts';
import { decodeWireJson } from './wire-json.ts';

// User IDs are decimal Go integers. Compare their source text before JS can round them.
const uid = z.string().regex(/^[1-9]\d{0,18}$/);
const name = z.string().min(1).max(254);
const selfStatus = z.object({
  BackendState: z.literal('Running'),
  Self: z.object({
    UserID: uid,
    Online: z.literal(true),
    DNSName: name,
    Expired: z.literal(false).optional(),
    Tags: z.array(z.string()).max(0).nullish(),
    AltSharerUserID: z.literal(0).optional(),
  }),
  User: z.record(uid, z.object({ ID: uid, LoginName: name })),
  CurrentTailnet: z.object({ MagicDNSSuffix: name, MagicDNSEnabled: z.boolean() }),
  CertDomains: z.array(name).nullish(),
});

function domain(value: string): string {
  return value.replace(/\.$/, '');
}

/** Select only the active device owner's identity. Never log the CLI response or diagnostics. */
export function tailscalePhoneSettings(bytes: Uint8Array, port: number): RemoteSettings {
  let data: unknown;
  try {
    data = decodeWireJson(bytes, (key, value, context) =>
      (key === 'UserID' || key === 'ID') && typeof value === 'number' ? context?.source : value,
    );
  } catch {
    throw new Error('TAILSCALE_STATUS');
  }
  const checked = selfStatus.safeParse(data);
  if (!checked.success) throw new Error('TAILSCALE_STATUS');
  const { Self, CurrentTailnet, User, CertDomains } = checked.data;
  const owner = User[Self.UserID];
  const host = domain(Self.DNSName);
  const suffix = domain(CurrentTailnet.MagicDNSSuffix);
  if (
    !owner ||
    owner.ID !== Self.UserID ||
    !/^[^@]+@[^@]+$/.test(owner.LoginName) ||
    !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(host) ||
    host.slice(host.indexOf('.') + 1) !== suffix
  )
    throw new Error('TAILSCALE_STATUS');
  if (!CurrentTailnet.MagicDNSEnabled || !CertDomains?.some((item) => domain(item) === host))
    throw new Error('TAILSCALE_HTTPS');
  const config = RemoteSettingsSchema.safeParse({
    origin: 'https://' + host,
    login: owner.LoginName,
    port,
  });
  if (!config.success) throw new Error('TAILSCALE_STATUS');
  return config.data;
}
