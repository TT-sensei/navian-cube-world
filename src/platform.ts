// ローカル保存（localStorageのみ）。外部サービスには送信しない。
export async function loadState<T>(key: string, defaultValue: T): Promise<T> {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return defaultValue;
    return JSON.parse(raw) as T;
  } catch {
    return defaultValue;
  }
}

export async function saveState<T>(key: string, value: T): Promise<T> {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 保存できない環境ではそのまま続行する
  }
  return value;
}

export async function deleteState(key: string): Promise<void> {
  try {
    localStorage.removeItem(key);
  } catch {
    // 同上
  }
}

export function registerAutoSave(
  callback: (reason: string) => unknown | Promise<unknown>,
  options: { intervalMs?: number } = {},
): () => void {
  let disposed = false;
  const run = async (reason: string): Promise<void> => {
    if (disposed) return;
    try {
      const data = await callback(reason);
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
          if (v !== undefined) await saveState(k, v);
        }
      }
    } catch (error) {
      console.error('[autosave]', error);
    }
  };
  const onVisibility = (): void => {
    if (document.visibilityState === 'hidden') void run('visibilitychange');
  };
  const onPageHide = (): void => void run('pagehide');
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);
  const intervalMs = options.intervalMs ?? 10000;
  const timer =
    Number.isFinite(intervalMs) && intervalMs > 0
      ? setInterval(() => void run('interval'), Math.max(1000, intervalMs))
      : null;
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    if (timer !== null) clearInterval(timer);
  };
}
