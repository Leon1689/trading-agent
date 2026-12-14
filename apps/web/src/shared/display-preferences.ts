type DisplayPreference = 'amountsHidden' | 'positionsExpanded' | 'notificationsHidden';
const keys: Record<DisplayPreference, string> = {
  notificationsHidden: 'trading.notifications-hidden',
  amountsHidden: 'trading.amounts-hidden',
  positionsExpanded: 'trading.positions-expanded',
};

/** Only boolean presentation preferences; never store account identifiers or values here. */
export function readDisplayPreference(
  preference: DisplayPreference,
  fallback: boolean,
  storage?: Pick<Storage, 'getItem'>,
): boolean {
  try {
    const value = (storage ?? globalThis.localStorage).getItem(keys[preference]);
    return value === 'true' ? true : value === 'false' ? false : fallback;
  } catch {
    return fallback;
  }
}

export function writeDisplayPreference(
  preference: DisplayPreference,
  value: boolean,
  storage?: Pick<Storage, 'setItem'>,
): boolean {
  try {
    (storage ?? globalThis.localStorage).setItem(keys[preference], String(value));
    return true;
  } catch {
    return false;
  }
}
