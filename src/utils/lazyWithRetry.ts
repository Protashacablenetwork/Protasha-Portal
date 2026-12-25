import React, { ComponentType, LazyExoticComponent } from 'react';

const RELOAD_COOLDOWN_KEY = 'protyasha_dyn_import_reload_at';
const RELOAD_COOLDOWN_MS = 20000;

export function isDynamicImportError(error: unknown): boolean {
  if (!error) return false;
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error);
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\d]+ failed|ChunkLoadError/i.test(
    message
  );
}

export function tryReloadOnceForDynamicImport(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_COOLDOWN_KEY) || '0');
    const now = Date.now();
    if (now - last > RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(RELOAD_COOLDOWN_KEY, String(now));
      window.location.reload();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 2,
  delayMs = 600
): LazyExoticComponent<T> {
  return React.lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err) || attempt === retries) {
          break;
        }
        await new Promise<void>((resolve) =>
          setTimeout(resolve, delayMs * (attempt + 1))
        );
      }
    }

    if (isDynamicImportError(lastError) && tryReloadOnceForDynamicImport()) {
      return new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  });
}
