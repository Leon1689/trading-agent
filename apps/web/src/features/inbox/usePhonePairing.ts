import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import type { PairInput } from '../../shared/PairingCode.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import {
  ApplePairingSchema,
  type ApplePairing,
} from '../../../../../packages/contracts/src/phone-push.ts';

export type PairingState =
  ApplePairing['state'] | 'CHECKING' | 'UNAVAILABLE' | 'EXPIRED' | 'MATCHED' | 'MISMATCH' | 'RETRY';
export const stateLabel: Record<PairingState, MessageKey> = {
  OFF: '未配对',
  WAITING: '等待回执',
  MISMATCH: '回执未匹配',
  RETRY: '回执待重试',
  MATCHED: '待确认绑定',
  PAIRED: '已配对',
  CHECKING: '检查配对中',
  UNAVAILABLE: '配对状态未知',
  EXPIRED: '配对已过期',
};
type Action = { name: 'check' | 'invite' | 'disconnect' } | { name: 'enroll'; reply: PairInput };
const path = '/api/human/iphone-alerts';
const off: ApplePairing = { state: 'OFF', invite: null, expiresAt: null };

interface Pairing {
  view: ApplePairing | null;
  state: PairingState;
  busy: boolean;
  notice: MessageKey | null;
  check: () => void;
  run: (action: Action) => Promise<void>;
  expire: () => void;
}
export function usePhonePairing(client: ApiClient): Pairing {
  const [view, setView] = useState<ApplePairing | null>(null);
  const [busy, setBusy] = useState(true);
  const [expired, setExpired] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const active = useRef<AbortController | null>(null);
  const expire = useCallback(() => {
    setView(off);
    setExpired(true);
    setNotice('配对已过期，请重新生成。');
  }, []);
  const run = useCallback(
    async (action: Action): Promise<void> => {
      if (active.current) return;
      const ctl = new AbortController();
      active.current = ctl;
      setBusy(true);
      setNotice(null);
      const read = (): Promise<ApplePairing> => client.get(path, ApplePairingSchema, ctl.signal);
      try {
        let next: ApplePairing;
        let interrupted = false;
        if (action.name === 'check') {
          next = await read();
        } else {
          const input =
            action.name === 'enroll'
              ? {
                  ...(action.reply.packet
                    ? { reply: action.reply.packet }
                    : { code: action.reply.code }),
                  consent: 'MY_PERSONAL_IPHONE',
                }
              : {};
          try {
            next = await client.write(
              path + '/' + action.name,
              input,
              ApplePairingSchema,
              'POST',
              ctl.signal,
            );
          } catch {
            if (ctl.signal.aborted) return;
            // A lost reply is not evidence of failure. Recover by reading, never replay a write.
            interrupted = true;
            next = await read();
          }
        }
        if (ctl.signal.aborted) return;
        if (next.expiresAt && Date.parse(next.expiresAt) <= Date.now()) return expire();
        setExpired(false);
        setView(next);
        if (interrupted) {
          if (action.name === 'enroll' && next.state !== 'PAIRED')
            setNotice('绑定未完成，请重新核对回执。');
          if (action.name === 'invite' && next.state === 'OFF') setNotice('未生成邀请，请重试。');
          if (action.name === 'disconnect' && next.state !== 'OFF')
            setNotice('配对仍有效，尚未解除。');
        }
      } catch {
        if (!ctl.signal.aborted) {
          setExpired(false);
          setView(null);
          setNotice('暂时无法读取配对状态，请重新检查。');
        }
      } finally {
        if (active.current === ctl) {
          active.current = null;
          setBusy(false);
        }
      }
    },
    [client, expire],
  );
  const check = useCallback(() => {
    void run({ name: 'check' });
  }, [run]);
  useEffect(() => {
    check();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [check]);
  useEffect(() => {
    if (!view?.expiresAt) return;
    const until = Date.parse(view.expiresAt);
    const resume = (): void => {
      if (Date.now() >= until) expire();
    };
    const timer = window.setTimeout(expire, Math.max(0, until - Date.now()));
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
    };
  }, [view, expire]);
  const state: PairingState = busy
    ? 'CHECKING'
    : expired
      ? 'EXPIRED'
      : (view?.state ?? 'UNAVAILABLE');
  return { view, state, busy, notice, check, run, expire };
}
