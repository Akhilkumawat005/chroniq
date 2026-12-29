export interface SwRegistrationStatus {
  readonly registered: boolean;
  readonly scope: string;
  readonly staticRoutingLikelySupported: boolean;
}

export async function registerServiceWorker(): Promise<SwRegistrationStatus> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return {
      registered: false,
      scope: '',
      staticRoutingLikelySupported: false
    };
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { type: 'module', scope: '/' });
    return {
      registered: true,
      scope: reg.scope,
      staticRoutingLikelySupported:
        typeof window !== 'undefined' &&
        'InstallEvent' in window &&
        'addRoutes' in (window as unknown as { InstallEvent: { prototype: object } }).InstallEvent.prototype
    };
  } catch {
    return {
      registered: false,
      scope: '',
      staticRoutingLikelySupported: false
    };
  }
}
