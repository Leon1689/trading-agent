import { useEffect, useRef, useMemo, useState, type ReactNode } from 'react';
import encodeQR from 'qr';
import decodeQR from 'qr/decode.js';
import { useI18n } from './i18n.tsx';

export function PhoneQr({
  value,
  label,
  side = 284,
}: {
  value: string;
  label: string;
  side?: number;
}): ReactNode {
  const t = useI18n();
  const symbol = useMemo(() => {
    try {
      const rows = encodeQR(value, 'raw', {
        ecc: value.length > 2300 ? 'low' : 'medium',
        border: 4,
      });
      const path = rows
        .map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join(''))
        .join('');
      return { path, n: rows.length };
    } catch {
      return null;
    }
  }, [value]);
  if (!symbol) return <p role="status">{t('请改用复制。')}</p>;
  const { path, n } = symbol;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${n} ${n}`}
      width={side}
      height={side}
      shapeRendering="crispEdges"
    >
      <rect width={n} height={n} fill="#fff" />
      <path d={path} fill="#0b1d3c" />
    </svg>
  );
}

export function ScanCode({
  read,
  startScan,
  disabled,
}: {
  read: (packet: string) => void;
  startScan: () => void;
  disabled: boolean;
}): ReactNode {
  const t = useI18n();
  const [status, setStatus] = useState<'off' | 'reading' | 'failed'>('off');
  const video = useRef<HTMLVideoElement>(null);
  const listener = useRef(read);
  useEffect(() => {
    listener.current = read;
  }, [read]);
  useEffect(() => {
    if (status !== 'reading' || disabled) {
      if (disabled && status === 'reading') setStatus('off');
      return;
    }
    const screen = video.current;
    if (!screen) return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let ended = false;
    let active: MediaStream | undefined;
    let tick: number | undefined;
    const stop = (): void => {
      if (ended) return;
      ended = true;
      window.clearTimeout(tick);
      window.clearTimeout(deadline);
      active?.getTracks().forEach((track) => track.stop());
      screen.srcObject = null;
      canvas.width = 0;
      canvas.height = 0;
    };
    const failed = (): void => {
      if (!ended) {
        stop();
        setStatus('failed');
      }
    };
    const cancel = (): void => {
      if (!ended) {
        stop();
        setStatus('off');
      }
    };
    const hide = (): void => {
      if (document.hidden) cancel();
    };
    const deadline = window.setTimeout(failed, 45_000);
    const frame = (): void => {
      if (ended) return;
      if (!ctx) return failed();
      if (screen.readyState >= 2 && screen.videoWidth && screen.videoHeight) {
        const scale = Math.min(1, 960 / Math.max(screen.videoWidth, screen.videoHeight));
        const w = Math.round(screen.videoWidth * scale);
        const h = Math.round(screen.videoHeight * scale);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        let value: string | undefined;
        try {
          ctx.drawImage(screen, 0, 0, w, h);
          value = decodeQR(ctx.getImageData(0, 0, w, h), { timeLimit: 16 });
        } catch {
          /* A frame without a complete code is expected. */
        }
        if (value) {
          cancel();
          listener.current(value);
          return;
        }
      }
      tick = window.setTimeout(frame, 180);
    };
    async function start(): Promise<void> {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        });
        if (ended || document.hidden) {
          stream.getTracks().forEach((track) => track.stop());
          cancel();
          return;
        }
        active = stream;
        if (!screen) return failed();
        screen.srcObject = stream;
        await screen.play();
        frame();
      } catch {
        failed();
      }
    }
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', cancel);
    if (!document.hidden) void start();
    else cancel();
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', cancel);
      stop();
    };
  }, [status, disabled]);
  return (
    <>
      {status === 'reading' && <video ref={video} muted playsInline aria-label={t('扫码取景框')} />}
      <button
        type="button"
        className="plain"
        disabled={disabled}
        onClick={() => {
          if (status !== 'reading') startScan();
          setStatus(status === 'reading' ? 'off' : 'reading');
        }}
      >
        {status === 'reading' ? t('停止扫码') : t('扫码')}
      </button>
      {status === 'failed' && <p role="status">{t('未能扫码。请重试或粘贴。')}</p>}
    </>
  );
}
