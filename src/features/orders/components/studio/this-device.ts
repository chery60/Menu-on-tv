import type { OrderingActions, DeviceKind } from '../../setup-contract';

/**
 * A device's link is shown once, so the device that opened it remembers it here. Opening the display again then
 * reuses it, rather than filling the list with new ones. Kept per restaurant: a phone can sign in to more than one.
 */
const keyFor = (restaurantId: string, kind: DeviceKind): string => `menuontv.device.${restaurantId}.${kind}`;
const ANSWERS: Readonly<Record<DeviceKind, (token: string) => string>> = {
  kitchen: (token) => `/api/kitchen/${token}/board`,
  kiosk: (token) => `/api/kiosk/${token}/menu`,
};

async function remembered(restaurantId: string, kind: DeviceKind): Promise<string | null> {
  try {
    const url = window.localStorage.getItem(keyFor(restaurantId, kind));
    const token = url ? new URL(url, window.location.origin).pathname.split('/').pop() : null;
    if (!url || !token) return null;
    const response = await fetch(ANSWERS[kind](encodeURIComponent(token)), { cache: 'no-store' });
    return response.ok ? url : null;
  } catch {
    return null;
  }
}

function remember(restaurantId: string, kind: DeviceKind, url: string): void {
  try {
    window.localStorage.setItem(keyFor(restaurantId, kind), url);
  } catch {
    // Blocked storage only means a second entry in the list next time.
  }
}

type UseThisDevice = OrderingActions['useThisDeviceAction'];

/** The address of this device's own display or kiosk, made if it doesn't have one yet. `asked` skips the remembered one. */
export async function deviceUrl(restaurantId: string, action: UseThisDevice, device: Parameters<UseThisDevice>[0], asked = false): ReturnType<UseThisDevice> {
  const known = asked ? null : await remembered(restaurantId, device.kind);
  if (known) return { status: 'ok', url: known };
  const result = await action(device);
  if (result.url) remember(restaurantId, device.kind, result.url);
  return result;
}

/** `?from=orders` lets the display offer a way back to the owner who opened it here. */
export function openHere(url: string | undefined): void {
  if (!url) return;
  const address = new URL(url, window.location.origin);
  address.searchParams.set('from', 'orders');
  window.location.assign(address.pathname + address.search);
}
