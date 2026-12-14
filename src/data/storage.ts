/** 檢查目前是否支援 Storage API 的持久儲存 */
const storageManager = () => typeof navigator === 'undefined' ? undefined : navigator.storage;

/** 向瀏覽器請求持久儲存，不支援或失敗時回傳 undefined */
export async function requestPersistentStorage(): Promise<boolean | undefined> {
  const storage = storageManager();
  if (!storage?.persist) return undefined;
  try {
    return await storage.persist();
  } catch {
    return undefined;
  }
}

/** 查詢目前是否已啟用持久儲存，不支援或失敗時回傳 undefined */
export async function isPersisted(): Promise<boolean | undefined> {
  const storage = storageManager();
  if (!storage?.persisted) return undefined;
  try {
    return await storage.persisted();
  } catch {
    return undefined;
  }
}
