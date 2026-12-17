// Narrow adapter for the pinned ESM release. This application never uses the library's HTTP sender.
declare module 'web-push' {
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function generateRequestDetails(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: {
      TTL: number;
      urgency: 'normal';
      contentEncoding: 'aes128gcm';
      vapidDetails: { subject: string; privateKey: string; publicKey: string };
    },
  ): {
    method: string;
    endpoint: string;
    headers: Record<string, string | number>;
    body: Uint8Array;
  };
}
