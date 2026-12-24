// Where supabase-js keeps the session: chrome.storage.local, which only the
// extension's own pages can reach. Never localStorage, never the web page.
export const chromeStorage = {
  async getItem(key: string): Promise<string | null> {
    const items = await chrome.storage.local.get(key);
    const value = items[key];
    return typeof value === "string" ? value : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    await chrome.storage.local.set({ [key]: value });
  },
  async removeItem(key: string): Promise<void> {
    await chrome.storage.local.remove(key);
  },
};
