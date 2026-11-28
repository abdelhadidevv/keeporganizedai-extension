export { STORAGE_KEYS } from './storage-keys';

export type Theme = 'light' | 'dark' | 'system';

function get<T>(key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(key, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error('Local storage read failed'));
        return;
      }
      resolve(result[key] as T | undefined);
    });
  });
}

function set<T>(key: string, value: T): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set({ [key]: value }, () => {
      if (chrome.runtime.lastError) reject(new Error('Local storage write failed'));
      else resolve();
    });
  });
}

function getSync<T>(key: string): Promise<T | undefined> {
  return new Promise((resolve) => {
    chrome.storage.sync.get(key, (result) => {
      resolve(result[key] as T | undefined);
    });
  });
}

function setSync<T>(key: string, value: T): Promise<void> {
  return new Promise((resolve) => {
    chrome.storage.sync.set({ [key]: value }, resolve);
  });
}

function remove(key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.storage.local.remove(key, () => {
      if (chrome.runtime.lastError) reject(new Error('Local storage removal failed'));
      else resolve();
    });
  });
}

export {
  get, set, getSync, setSync, remove
};
