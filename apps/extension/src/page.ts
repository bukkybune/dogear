import { knownCompanyFor } from "./known-companies";
import { extractJob, JOB_PLATFORMS, readJobPage, type PageJob, type ReadOptions } from "./read-page";

// The current tab, read once when the popup opens. Clicking the icon grants
// activeTab for this tab only, which is what lets us see its link and run the
// reader in it. Pages Chrome does not let extensions read (chrome://, the Web
// Store, PDFs) come back with empty fields.
// ownOrigins: Dogear's own web app, whose pages are left empty.
export async function readActivePage(ownOrigins: readonly string[]): Promise<PageJob> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabUrl = tab?.url ?? null;
  if (tab?.id === undefined) return extractJob(null, tabUrl, ownOrigins);
  try {
    const options: ReadOptions = { platforms: JOB_PLATFORMS, knownCompany: await knownCompanyFor(tabUrl), pageUrl: tabUrl };
    const [frame] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readJobPage, args: [options] });
    return extractJob(frame?.result ?? null, tabUrl, ownOrigins);
  } catch {
    return extractJob(null, tabUrl, ownOrigins);
  }
}
