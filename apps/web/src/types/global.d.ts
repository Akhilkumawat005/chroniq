/// <reference types="vite/client" />

interface StaticRouteRule {
  readonly condition: {
    readonly urlPattern?: { readonly pathname?: string } | string;
    readonly requestMethod?: string;
    readonly runningStatus?: 'running' | 'not-running';
  };
  readonly source: 'cache' | 'network' | 'fetch-event' | { readonly cacheName: string };
}

interface ExtendableInstallEvent extends ExtendableEvent {
  addRoutes?: (rules: StaticRouteRule | readonly StaticRouteRule[]) => Promise<void>;
}

interface NavigatorWithDeviceMemory extends Navigator {
  readonly deviceMemory?: number;
}
