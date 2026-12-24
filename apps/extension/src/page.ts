import { extractJob, readJobPage, type PageJob } from "./read-page";

// The current tab, read once when the popup opens. Clicking the icon grants
// activeTab for this tab only, which is what lets us see its link and run the
// reader in it. Pages Chrome does not let extensions read (chrome://, the Web
// Store, PDFs) come back with empty fields.
export async function readActivePage(): Promise<PageJob> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url ?? null;
  if (tab?.id === undefined) return extractJob(null, tabUrl);
  try {
    const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readJobPage });
    return extractJob(frame?.result ?? null, tabUrl);
  } catch {
    return extractJob(null, tabUrl);
  }
}
