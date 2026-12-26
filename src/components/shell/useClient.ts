import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** True after hydration, false during server rendering, without an effect that sets state. */
export function useIsClient(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

/** A browser-only value, with a stand-in for the server render. The value must not change. */
export function useClientValue<T extends boolean | string | number>(read: () => T, server: T): T {
  return useSyncExternalStore(subscribe, read, () => server);
}
