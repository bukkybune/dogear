import { linkedInCompanyPage, tidyJobUrl } from "@dogear/shared";

// Reading the job on the current tab, generically (no rules for one site).
//
// 1. readJobPage runs INSIDE the tab (chrome.scripting.executeScript sends its
//    source text there, so it must not use imports or anything outside its
//    own body; its options arrive as JSON). It looks at many signals, scores
//    them, and returns only a title, a company and up to 3 short suggestions
//    for each: the job description and the page's text never leave the page.
// 2. extractJob runs in the popup: decides the link, and cleans and cuts the
//    strings.
//
// Never a wrong guess filled in silently: when the signals do not agree well
// enough, the field stays empty and the best candidates become suggestions.

export type ReadOptions = {
  // Hiring-platform and job-board names: discounted as the employer when they
  // come from site-level signals (they name the website, not the company).
  platforms: readonly string[];
  // The company saved last time for this page's host (never for a platform).
  knownCompany?: string | null;
  // The tab's address (location.href when absent): the host can name the
  // company, and saved copies of pages for tests are file:// pages.
  pageUrl?: string | null;
  // Wait for job details that load after the page (default true). Tests of
  // static pages turn it off so each read is immediate.
  waitForDetails?: boolean;
};

export type PageRead = {
  url: string;
  title: string;
  company: string;
  titleSuggestions: string[];
  companySuggestions: string[];
  // On a LinkedIn job page only: the company's LinkedIn page link ("" when
  // there is none or it is unclear). Only that link, nothing else.
  companyPageUrl: string;
};

export type PageJob = {
  url: string | null;
  title: string;
  company: string;
  titleSuggestions: string[];
  companySuggestions: string[];
  // The company's LinkedIn page, normalized (Find people), or null.
  companyPageUrl: string | null;
};

// A short list of job boards, hiring platforms and social networks. Used only
// to say "this is not the employer"; nothing else depends on a site.
export const JOB_PLATFORMS: readonly string[] = [
  "LinkedIn", "Indeed", "ZipRecruiter", "Glassdoor", "Monster", "WayUp", "Yello", "Internships.com",
  "Handshake", "Wellfound", "Y Combinator", "Work at a Startup", "Greenhouse", "Lever", "Workday",
  "Rippling", "Ashby", "SmartRecruiters", "iCIMS", "Jobvite", "BambooHR", "ADP", "Paycor",
  "ClearCompany", "Eightfold", "Taleo", "SuccessFactors", "Dice", "CareerBuilder", "SimplyHired",
  "Built In", "Twitter", "Facebook", "Instagram", "YouTube", "TikTok",
];

export async function readJobPage(options: ReadOptions): Promise<PageRead> {
  const MAX = 200;
  const squash = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
  const clip = (value: unknown, max = MAX): string => squash(value).slice(0, max);
  const fold = (value: string) => squash(value).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  // Titles compare without case, accents, dash styles or punctuation.
  const titleKey = (value: string) => fold(value).replace(/[^a-z0-9]+/g, " ").trim();
  const ENDINGS = new Set(["inc", "incorporated", "llc", "ltd", "limited", "corp", "corporation", "co", "company", "gmbh", "plc", "sa", "ag", "bv", "nv", "llp", "lp", "pbc", "pty", "srl", "us"]);
  // Companies compare without case, punctuation, "the" or endings like Inc.
  const companyKey = (value: string) => {
    const words = fold(value).replace(/&/g, " and ").replace(/\./g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
    if (words[0] === "the") words.shift();
    while (words.length > 1 && ENDINGS.has(words[words.length - 1]!)) words.pop();
    return words.join(" ");
  };
  const compact = (value: string) => companyKey(value).replace(/ /g, "");
  const platformKeys = (options.platforms ?? []).map(companyKey).filter(Boolean);
  const isPlatform = (name: string) => {
    const key = ` ${companyKey(name)} `;
    return key.trim() !== "" && platformKeys.some((p) => key.includes(` ${p} `) || key.replace(/ /g, "") === p.replace(/ /g, ""));
  };

  // Words that are page furniture, never a job title or a company.
  const UI = /^(sign (in|up)\b.*|log ?in\b.*|log ?out|create (an |your )?account|register|apply|apply now|apply here|apply for this (job|position|role)|submit|submit application|application|application form|application for|save|save job|share|back\b.*|view all\b.*|search|filters?|menu|home|overview|description|job description|full job description|job details|job summary|job overview|job post details|details|about|about (the|this) (job|role|position|company|team)|about us|qualifications|requirements|responsibilities|benefits|similar (jobs|roles)|more jobs|single position|\d+ notifications?|skip to (main )?content)$/i;
  const LISTING = /\b(jobs|careers|openings|vacancies|opportunities|positions|internships|now hiring)\b/i;
  const LOCATION = /^(remote|hybrid|on-?site|in office|united states|usa|us)$|^[A-Z][\w .'-]*,\s*[A-Z]{2}\b/;
  const GENERIC_COMPANY = new Set(["company", "employer", "home", "logo", "image", "icon", "careers", "career center", "jobs", "recruitment", "recruiting", "hiring", "talent", "business unit", "our company", "us", "team", "the team", "questions"]);
  const NUMERIC = /^[#\s\d-]+$|^(req|job|id)\b.*\d{3,}/i;

  const html = document.documentElement;
  const layout = html.getBoundingClientRect().height > 0;
  const shown = (el: Element): boolean => {
    if (el.closest("[hidden],[aria-hidden='true']")) return false;
    if (layout) {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== "hidden" && cs.opacity !== "0";
    }
    for (let n: Element | null = el, i = 0; n && i < 15; n = n.parentElement, i++) {
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    }
    return true;
  };
  const inMain = (el: Element) => !!el.closest("main,article,[role=main]");
  // Navigation, side panels, dialogs, footers and the site header (a header
  // inside the main content is part of the job).
  const chrome = (el: Element) =>
    !!el.closest("nav,[role=navigation],aside,[role=complementary],dialog,[role=dialog],[role=alertdialog],[aria-modal=true],footer,[role=contentinfo]") ||
    (!!el.closest("header,[role=banner]") && !inMain(el));

  const body = document.body;
  const bodySize = (body && parseFloat(getComputedStyle(body).fontSize)) || 16;
  const TAG_SIZE: Record<string, number> = { H1: 32, H2: 24, H3: 18.72, H4: 16, H5: 13.28, H6: 10.72 };
  const sizeOf = (el: Element) => {
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (Number.isFinite(size) && (layout || !TAG_SIZE[el.tagName])) return size;
    return TAG_SIZE[el.tagName] ?? bodySize;
  };
  const top = (el: Element) => (layout ? el.getBoundingClientRect().top + window.scrollY : 0);
  const ownText = (el: Element) =>
    squash(Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join(" "));

  type Head = { el: Element; text: string; size: number; tag: string; order: number };

  function collectHeads(): { heads: Head[]; all: Head[] } {
    const heads: Head[] = [];
    const all: Head[] = []; // including dialogs and side panels, for the sign-in check
    let order = 0;
    const HEADING = "h1,h2,h3,h4,h5,h6,[role=heading]";
    for (const el of Array.from(document.querySelectorAll(`${HEADING},p,div,span,strong,b,a,label,td,dd`))) {
      const heading = el.matches(HEADING);
      let text: string;
      if (heading) text = squash(el.textContent);
      else {
        if (el.closest(HEADING)) continue;
        text = ownText(el);
        if (text.length < 3) continue;
      }
      if (!text || text.length > 150) continue;
      const size = sizeOf(el);
      // Large short text counts as a heading too (many job pages style a <p>).
      if (!heading && size < bodySize * 1.25) continue;
      if (!shown(el)) continue;
      const head = { el, text, size, tag: el.tagName, order: order++ };
      all.push(head);
      if (!chrome(el)) heads.push(head);
    }
    return { heads, all };
  }

  // --- Structured job data -------------------------------------------------
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
  // Read on every read(): single-page sites add it after the page loads.
  const readPostings = () => {
    const postings: { title: string; company: string }[] = [];
    const walk = (node: unknown, depth: number) => {
      if (depth > 6 || !isObject(node)) return;
      if (Array.isArray(node)) return node.forEach((item) => walk(item, depth + 1));
      const type = node["@type"];
      if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) {
        const org = Array.isArray(node.hiringOrganization) ? node.hiringOrganization[0] : node.hiringOrganization;
        postings.push({ title: clip(node.title ?? node.name), company: clip(typeof org === "string" ? org : isObject(org) ? org.name : "") });
      }
      walk(node["@graph"], depth + 1);
      walk(node.itemListElement, depth + 1);
      walk(node.item, depth + 1);
    };
    for (const script of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
      try {
        walk(JSON.parse(script.textContent ?? ""), 0);
      } catch {
        // Broken JSON-LD: skip it.
      }
    }
    return postings;
  };

  const meta = (name: string) =>
    clip(document.querySelector<HTMLMetaElement>(`meta[property="${name}"],meta[name="${name}"]`)?.content);

  // --- Company candidates ----------------------------------------------------
  // Each signal names a candidate with a weight; "job" signals describe the
  // posting, "site" signals the website (a platform name there is ignored).
  type Kind = "jsonld" | "label" | "at" | "about" | "link" | "known" | "logo" | "segment" | "site" | "copyright" | "logofile" | "logolink" | "hostlink";
  const WEIGHT: Record<Kind, number> = {
    jsonld: 5, label: 4, at: 3, about: 3, link: 3, known: 3, logo: 2.5, segment: 2, site: 2, copyright: 1.5,
    logofile: 2, logolink: 2, hostlink: 1,
  };
  const SITE_LEVEL = new Set<Kind>(["segment", "site", "copyright", "logofile", "logolink", "hostlink"]);
  // Weak signals (the logo's file name, the host its link points to, other
  // header and footer links there): together they stay below the fill
  // threshold of 3, so alone they only make a suggestion.
  const WEAK = new Set<Kind>(["logofile", "logolink", "hostlink"]);
  const WEAK_MAX = 2.5;
  type Candidate = { name: string; kind: Kind; siteLevel: boolean };
  const candidates: Candidate[] = [];
  const cleanCompany = (raw: string) =>
    squash(raw)
      .replace(/^\(\s*[\w-]*\d[\w-]*\s*\)\s*/, "") // "(0147) International…"
      .replace(/\b(company\s+)?logo(\s+(for|of))?\b/gi, " ")
      .replace(/\s+(careers?|jobs|recruiting|recruitment|hiring|talent)$/i, "")
      .replace(/^[\s,.:;|·-]+|[\s,:;|·-]+$/g, "")
      .trim();
  const add = (raw: string, kind: Kind, siteLevel = SITE_LEVEL.has(kind)) => {
    const name = cleanCompany(raw);
    const key = companyKey(name);
    if (name.length < 2 || name.length > 80 || !/[a-z]/i.test(name) || !key) return;
    if (GENERIC_COMPANY.has(key) || UI.test(name) || LISTING.test(name) || LOCATION.test(name) || /[?!@]|https?:|www\./i.test(name)) return;
    if (name.split(" ").length > 7) return;
    if (siteLevel && isPlatform(name)) return;
    candidates.push({ name, kind, siteLevel });
  };

  // The page title: "<title> - <more> | <site>". Returns the part that names
  // the job (only dash parts can belong to it; anything after a "|" is a site
  // or company) and adds the company candidates it finds.
  const PIPE = /^\s*[|·•]\s*$/;
  type Parsed = { title: string; listing: boolean };
  function parsePageTitle(raw: string, companyLike: (part: string) => boolean): Parsed {
    const pieces = squash(raw).split(/(\s*[|·•]\s*|\s+[-–—]\s+)/);
    const parts: string[] = [];
    const seps: string[] = [];
    pieces.forEach((piece, i) => (i % 2 === 0 ? parts.push(squash(piece)) : seps.push(piece)));
    // A title that starts with a separator ("| Acme Careers") is all site name.
    if (parts.length > 1 && !parts[0]) {
      for (const part of parts.slice(1)) add(part, "segment");
      return { title: "", listing: false };
    }
    if (parts.length > 1) {
      add(parts.pop()!, "segment"); // the site name, usually last
      seps.pop();
    }
    // Everything after the first "|" is a site or company, never the title.
    const pipe = seps.findIndex((s) => PIPE.test(s));
    if (pipe >= 0) {
      for (const part of parts.splice(pipe + 1)) add(part, "segment");
      seps.splice(pipe);
    }
    // Trailing ids, places and company names are not part of the title.
    while (parts.length > 1 && (NUMERIC.test(parts[parts.length - 1]!) || LOCATION.test(parts[parts.length - 1]!) || companyLike(parts[parts.length - 1]!))) {
      const part = parts.pop()!;
      seps.pop();
      if (companyLike(part)) add(part, "segment");
    }
    let title = parts.map((part, i) => part + (i < seps.length ? seps[i] : "")).join("");
    const at = /^(.*\S)\s+at\s+([^,]{2,80})$/i.exec(title);
    if (at && at[2]!.split(" ").length <= 7) {
      add(at[2]!, "at", false);
      title = at[1]!;
    }
    title = title.replace(/^(job application for|application for|submit (your )?application for|apply (for|to))\s+/i, "");
    if (/^(apply for a job|careers?|jobs?|openings?|work|working|join us)$/i.test(title)) {
      return { title: "", listing: /jobs|careers|openings/i.test(title) };
    }
    if (UI.test(title)) return { title: "", listing: false };
    return { title, listing: LISTING.test(title) };
  }

  // "careers.acme.co.uk" -> "acme": the main part of a host.
  const mainLabel = (host: string) => {
    const labels = host.toLowerCase().replace(/^www\./, "").split(".");
    return labels.length >= 2 ? labels[labels.length - (labels[labels.length - 2]!.length <= 3 && labels.length > 2 ? 3 : 2)]! : "";
  };
  const isPlatformLabel = (label: string) =>
    !label ||
    platformKeys.some((p) => {
      const c = p.replace(/ /g, "");
      return label === c || (c.length >= 5 && label.includes(c));
    });
  const hostOf = (href: string | null | undefined) => {
    if (!href) return "";
    try {
      const url = new URL(href, options.pageUrl || location.href);
      return url.protocol === "http:" || url.protocol === "https:" ? url.hostname.toLowerCase().replace(/^www\./, "") : "";
    } catch {
      return "";
    }
  };
  const capital = (word: string) => (word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word);
  // Words in logo file names that never name a company.
  const FILE_WORDS = new Set(("logo logos header footer brand branding image img images icon icons size small large medium default main primary " +
    "secondary white black dark light color colour full horizontal vertical mark wordmark retina new final banner website site web " +
    "transparent trans sm md lg xl thumb thumbnail hero bg background sprite asset assets static nav top bottom inverse reversed rgb " +
    "cmyk mobile desktop print stacked symbol badge emblem company corporate official").split(" "));
  // "/assets/acme-corp_logo@2x.a1b2c3d4.png" -> "Acme Corp".
  const fileName = (src: string | null) => {
    if (!src || /^data:/i.test(src)) return "";
    let name = src.split(/[?#]/)[0]!.split("/").pop() ?? "";
    try {
      name = decodeURIComponent(name);
    } catch {
      // Keep it as it is.
    }
    name = name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/@\d+(\.\d+)?x/gi, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
    const words = name
      .split(/[\s._+-]+/)
      .filter((w) => w && !FILE_WORDS.has(w.toLowerCase()) && !/^\d+(x\d+)?$/i.test(w) && !(/\d/.test(w) && (w.length >= 6 || /^\d/.test(w))));
    return words.map(capital).join(" ");
  };

  function read(): PageRead {
    candidates.length = 0;
    const { heads, all } = collectHeads();
    const postings = readPostings();
    // One posting describes this job; several describe a list.
    const posting = postings.length === 1 ? postings[0]! : null;

    if (posting?.company) add(posting.company, "jsonld", false);
    add(meta("og:site_name"), "site");
    add(meta("application-name"), "site");
    if (options.knownCompany) add(options.knownCompany, "known", false);

    for (const head of heads) {
      const about = /^about\s+(.{2,80})$/i.exec(head.text);
      if (about && !/^(the|this|us|our|you|me)\b/i.test(about[1]!)) add(about[1]!, "about", false);
    }
    // "Company: Acme" or a "Company" label next to its value.
    for (const el of Array.from(document.querySelectorAll("dt,th,label,span,strong,b,div,p,li"))) {
      const own = ownText(el);
      if (own.length > 90 || chrome(el)) continue;
      const inline = /^(company|employer|organization|hiring (company|organization)|company name)\s*:\s*(.{2,80})$/i.exec(own);
      if (inline) add(inline[3]!, "label", false);
      else if (/^(company|employer|organization|hiring (company|organization)|company name)\s*:?$/i.test(own) && el.nextElementSibling) {
        add(clip(el.nextElementSibling.textContent, 90), "label", false);
      }
    }
    for (const el of Array.from(document.querySelectorAll("img,svg,[role=img]"))) {
      const link = el.closest("a");
      const hints = [el.getAttribute("class"), el.id, el.getAttribute("src"), el.getAttribute("alt"), el.parentElement?.getAttribute("class"), link?.getAttribute("aria-label")].join(" ");
      if (!/logo/i.test(hints) || !shown(el)) continue;
      const name = el.getAttribute("alt") || el.getAttribute("aria-label") || el.getAttribute("title") || link?.getAttribute("aria-label") || link?.getAttribute("title") || "";
      const site = chrome(el) || !inMain(el);
      add(name, "logo", site);
    }
    const footer = document.querySelector("footer,[role=contentinfo]");
    const footText = (footer as HTMLElement | null)?.innerText || footer?.textContent || "";
    const allText = layout ? body?.innerText ?? "" : body?.textContent ?? "";
    const copyright = /(?:©|\(c\)|copyright)\s*(?:\d{4}\s*[-–]\s*)?\d{4},?\s+([^\n|.©]{2,60})/i.exec(footText) ?? /(?:©|\(c\)|copyright)\s*(?:\d{4}\s*[-–]\s*)?\d{4},?\s+([^\n|.©]{2,60})/i.exec(allText);
    if (copyright && !/rights reserved/i.test(copyright[1]!)) add(copyright[1]!.replace(/\s+all rights.*$/i, ""), "copyright");

    // The logo: an image in the site header (or near the top of the page)
    // whose name or class says logo or brand, else the header's first image.
    const docHeight = layout ? Math.max(html.scrollHeight, body?.scrollHeight ?? 0) : 0;
    const inHeader = (el: Element) => !inMain(el) && (!!el.closest("header,[role=banner]") || (layout && top(el) < 200));
    const inFooter = (el: Element) => !!el.closest("footer,[role=contentinfo]") || (layout && docHeight > 0 && top(el) > docHeight - 400);
    const headerImages = Array.from(document.querySelectorAll("img")).filter((img) => inHeader(img) && shown(img));
    const hinted = headerImages.filter((img) =>
      /logo|brand/i.test([img.getAttribute("class"), img.id, img.getAttribute("src"), img.getAttribute("alt"), img.parentElement?.getAttribute("class")].join(" ")),
    );
    const logos = (hinted.length ? hinted : headerImages.slice(0, 1)).slice(0, 2);
    // A map's links count only when a shown image uses the map.
    const mapLinks = (img: HTMLImageElement) => {
      const name = img.useMap?.replace(/^#/, "");
      const map = name ? Array.from(document.querySelectorAll("map")).find((m) => m.name === name) : null;
      return map ? Array.from(map.querySelectorAll("area[href]")) : [];
    };
    let logoHost = "";
    const logoLinks = new Set<Element>();
    for (const img of logos) {
      add(fileName(img.getAttribute("src")), "logofile");
      const links = [img.closest("a[href]"), ...mapLinks(img)].filter((a): a is Element => !!a);
      for (const link of links) {
        const host = hostOf(link.getAttribute("href"));
        const label = mainLabel(host);
        if (!host || isPlatformLabel(label)) continue;
        logoLinks.add(link);
        if (!logoHost) {
          logoHost = host;
          add(capital(label), "logolink");
        }
      }
    }
    // Other header and footer links to the logo link's host.
    if (logoHost) {
      const attachedAreas = Array.from(document.querySelectorAll("img")).filter(shown).flatMap(mapLinks);
      const others = [...Array.from(document.querySelectorAll("a[href]")), ...attachedAreas].filter(
        (a) => !logoLinks.has(a) && (inHeader(a) || inFooter(a)) && hostOf(a.getAttribute("href")) === logoHost,
      );
      if (others.length) add(capital(mainLabel(logoHost)), "hostlink");
    }

    // The host names the company only off job platforms (careers.acme.com).
    let hostname = location.hostname;
    try {
      if (options.pageUrl) hostname = new URL(options.pageUrl).hostname;
    } catch {
      // Keep the page's own host.
    }
    const hostLabel = mainLabel(hostname);
    const platformHost = isPlatformLabel(hostLabel);
    const hostMatches = (name: string) => {
      const c = compact(name);
      return !platformHost && c.length >= 3 && (c === hostLabel || (Math.min(c.length, hostLabel.length) >= 4 && (c.includes(hostLabel) || hostLabel.includes(c))));
    };

    // Before the page title is read: names other signals agree on.
    const known = new Set(candidates.map((c) => companyKey(c.name)));
    const companyLike = (part: string) => isPlatform(part) || known.has(companyKey(cleanCompany(part))) || hostMatches(cleanCompany(part));
    const docTitle = parsePageTitle(document.title, companyLike);
    const ogTitle = parsePageTitle(meta("og:title"), companyLike);
    const ldTitle = posting && posting.title ? parsePageTitle(posting.title, companyLike) : null;
    // og:title is often a generic site line ("Careers at Acme"): it says
    // "list" only when the tab title says nothing.
    const listing = postings.length > 1 || docTitle.listing || !!ldTitle?.listing || (ogTitle.listing && !docTitle.title);

    // --- Title --------------------------------------------------------------
    const companyKeys = () => new Set(candidates.map((c) => companyKey(c.name)));
    const ck = companyKeys();
    const usable = heads.filter(
      (h) => h.size >= bodySize * 0.95 && !UI.test(h.text) && !LISTING.test(h.text) && !ck.has(companyKey(h.text)) && /[a-z]/i.test(h.text),
    );
    const wordPrefix = (long: string, short: string) => short.length >= 3 && (long === short || long.startsWith(`${short} `));
    const largest = (list: Head[]) => list.reduce<Head | null>((best, h) => (!best || h.size > best.size + 0.01 ? h : best), null);

    let title = "";
    let titleHead: Head | null = null;
    const titleSuggestions: string[] = [];
    if (listing) {
      // A list with the selected job open beside it: that job's heading
      // repeats one card of a run of identical card headings, in a larger
      // font. The tab title and hidden data describe the search: ignored.
      const groupOf = (h: Head) => `${h.tag}:${Math.round(h.size)}`;
      const counts = new Map<string, number>();
      for (const h of heads) counts.set(groupOf(h), (counts.get(groupOf(h)) ?? 0) + 1);
      const cards = heads.filter((h) => (counts.get(groupOf(h)) ?? 0) >= 3);
      const detail = largest(usable.filter((h) => cards.some((c) => c !== h && c.size < h.size - 0.5 && titleKey(c.text) === titleKey(h.text))));
      if (detail) {
        title = detail.text;
        titleHead = detail;
      }
    } else {
      const targets = [docTitle.title, ogTitle.title, ldTitle?.title ?? ""].filter(Boolean);
      const matches = usable.filter((h) => targets.some((t) => wordPrefix(titleKey(t), titleKey(h.text)) || wordPrefix(titleKey(h.text), titleKey(t))));
      const match = largest(matches);
      if (match) {
        titleHead = match;
        // The tab title may say more ("Software Engineer – AI Training"),
        // across dashes only: then the longer one wins.
        const longer = targets
          .filter((t) => titleKey(t) !== titleKey(match.text) && wordPrefix(titleKey(t), titleKey(match.text)))
          .sort((a, b) => b.length - a.length)[0];
        title = longer ?? match.text;
      } else if (ldTitle?.title) {
        title = ldTitle.title;
      } else {
        // The main heading, when one clearly stands out.
        const best = largest(usable);
        if (best && best.size >= bodySize * 1.15 && usable.filter((h) => Math.abs(h.size - best.size) < 0.5).length === 1) {
          title = best.text;
          titleHead = best;
        } else {
          for (const h of [...usable].sort((a, b) => b.size - a.size).slice(0, 3)) titleSuggestions.push(h.text);
        }
      }
      // A tab title nothing on the page confirms is only a suggestion.
      if (!title && docTitle.title && !titleSuggestions.includes(docTitle.title) && !ck.has(companyKey(docTitle.title))) {
        titleSuggestions.unshift(docTitle.title);
      }
    }

    // A link right by the job's heading usually names the company.
    if (titleHead) {
      let scope: Element | null = titleHead.el;
      for (let i = 0; i < 3 && scope?.parentElement; i++) scope = scope.parentElement;
      const headTop = top(titleHead.el);
      for (const a of Array.from(scope?.querySelectorAll("a") ?? [])) {
        const text = clip(a.textContent, 90);
        if (!text || titleKey(text) === titleKey(titleHead.text) || a.contains(titleHead.el) || chrome(a) || !shown(a)) continue;
        // A name stands on its own (not a link inside a sentence) and has a
        // capital letter or a digit.
        const around = squash(a.parentElement?.textContent).length - text.length;
        if (around > 30 || !/[A-Z0-9]/.test(text)) continue;
        if (layout && Math.abs(top(a) - headTop) > 200) continue;
        const before = candidates.length;
        add(text, "link", false);
        if (candidates.length > before) break;
      }
    }

    // --- Company: group, score, pick ----------------------------------------
    const groups = new Map<string, { names: Candidate[]; kinds: Set<Kind>; score: number }>();
    for (const c of candidates) {
      const key = companyKey(c.name);
      const group = groups.get(key) ?? { names: [], kinds: new Set<Kind>(), score: 0 };
      group.names.push(c);
      if (!group.kinds.has(c.kind)) {
        group.kinds.add(c.kind);
        if (!WEAK.has(c.kind)) group.score += WEIGHT[c.kind];
      }
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      const weak = [...group.kinds].filter((k) => WEAK.has(k)).reduce((sum, k) => sum + WEIGHT[k], 0);
      group.score += Math.min(weak, WEAK_MAX);
      if (hostMatches(group.names[0]!.name)) group.score += 1.5;
    }
    const ranked = [...groups.values()].sort((a, b) => b.score - a.score);
    const display = (group: (typeof ranked)[number]) => {
      const names = [...group.names].sort((a, b) => WEIGHT[b.kind] - WEIGHT[a.kind]);
      return (names.find((n) => n.name !== n.name.toUpperCase() || n.name.length <= 4) ?? names[0]!).name;
    };
    const [first, second] = ranked;
    // A page that is only a sign-in box has no job to read.
    const biggest = largest(all);
    const gate = !title && ((biggest && /^(sign (in|up)|log ?in)\b/i.test(biggest.text)) || !!document.querySelector('input[type="password"]:not([hidden])'));
    let company = "";
    const companySuggestions: string[] = [];
    if (!gate && first && first.score >= 3 && (!second || first.score >= second.score * 1.5)) company = display(first);
    else for (const group of ranked.filter((g) => g.score >= 2).slice(0, 3)) companySuggestions.push(display(group));

    // Find people: on a LinkedIn job page the user is viewing, the company's
    // LinkedIn page link. A search page lists many companies, so the link
    // whose text is the job's company wins; else the page's only company;
    // else nothing. Never on another site.
    let companyPageUrl = "";
    let here: URL | null = null;
    try {
      here = new URL(options.pageUrl || location.href);
    } catch {
      here = null;
    }
    const onLinkedIn = (host: string) => /(^|\.)linkedin\.com$/i.test(host);
    if (here && onLinkedIn(here.hostname) && here.pathname.startsWith("/jobs")) {
      const pages: { href: string; slug: string; text: string }[] = [];
      for (const anchor of Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href*='/company/']"))) {
        let link: URL;
        try {
          link = new URL(anchor.getAttribute("href") ?? "", here.href);
        } catch {
          continue;
        }
        const slug = /^\/company\/([^/?#]+)/.exec(link.pathname)?.[1];
        if (!slug || !onLinkedIn(link.hostname)) continue;
        pages.push({ href: link.href, slug: slug.toLowerCase(), text: fold(anchor.textContent ?? "") });
      }
      const only = (list: typeof pages) => (new Set(list.map((p) => p.slug)).size === 1 ? list[0]!.href : "");
      const named = company ? pages.filter((p) => p.text === fold(company)) : [];
      companyPageUrl = (named.length > 0 ? only(named) : only(pages)).slice(0, 2048);
    }

    return {
      url: (options.pageUrl || location.href).slice(0, 2048),
      title: clip(title),
      company: clip(company),
      titleSuggestions: titleSuggestions.filter(Boolean).slice(0, 3).map((s) => clip(s)),
      companySuggestions: companySuggestions.slice(0, 3).map((s) => clip(s)),
      companyPageUrl,
    };
  }

  // Single-page job sites (Microsoft's careers site, for one) render the job
  // after the page itself has loaded. While the title or the company is
  // missing, read again every READ_RETRY_MS, up to READ_RETRIES times, and
  // keep the read with the most fields filled (the later one on a tie). Stop
  // early once the page has loaded and nothing changed for READ_QUIET_TRIES
  // waits in a row: what is missing is likely not coming. (One quiet wait is
  // not enough: the site may still be fetching the job.)
  const READ_RETRIES = 7; // about 2 seconds at most
  const READ_RETRY_MS = 300;
  const READ_QUIET_TRIES = 3;
  const filled = (r: PageRead) => (r.title ? 1 : 0) + (r.company ? 1 : 0);
  let result = read();
  if (filled(result) === 2 || options.waitForDetails === false) return result;
  let changed = false;
  let quiet = 0;
  const observer = typeof MutationObserver === "function" ? new MutationObserver(() => (changed = true)) : null;
  observer?.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
  try {
    for (let tries = 0; tries < READ_RETRIES; tries++) {
      changed = false;
      await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
      quiet = observer && !changed && document.readyState === "complete" ? quiet + 1 : 0;
      const again = read();
      if (filled(again) >= filled(result)) result = again;
      if (filled(result) === 2 || quiet >= READ_QUIET_TRIES) break;
    }
  } finally {
    observer?.disconnect();
  }
  return result;
}

// The API's limits for company and role title.
const FIELD_MAX = 200;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

// JSON-LD often carries HTML entities ("R&amp;D"). Decoded by hand: no HTML
// parsing, so nothing on the page can turn into markup.
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

const clean = (value: unknown) =>
  typeof value === "string" ? decodeEntities(value).replace(/\s+/g, " ").trim().slice(0, FIELD_MAX) : "";
const cleanList = (values: unknown) =>
  Array.isArray(values) ? [...new Set(values.map(clean).filter(Boolean))].slice(0, 3) : [];

const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

const EMPTY = { title: "", company: "", titleSuggestions: [], companySuggestions: [], companyPageUrl: null };

// ownOrigins: Dogear's own web app. Its pages are never a job posting, so
// they come back empty, with no link, like chrome:// pages.
export function extractJob(read: PageRead | null, tabUrl: string | null, ownOrigins: readonly string[] = []): PageJob {
  const pageUrl = tabUrl ?? read?.url ?? null;
  const own = pageUrl !== null && ownOrigins.some((o) => originOf(o) !== null && originOf(o) === originOf(pageUrl));
  const url = pageUrl && !own && tidyJobUrl(pageUrl) ? pageUrl : null;
  if (!read || !url) return { url, ...EMPTY };
  const title = clean(read.title);
  const company = clean(read.company);
  return {
    url,
    title,
    company,
    // Suggestions only for a field left empty.
    titleSuggestions: title ? [] : cleanList(read.titleSuggestions),
    companySuggestions: company ? [] : cleanList(read.companySuggestions),
    // Only a real company page, normalized; anything else is dropped.
    companyPageUrl: linkedInCompanyPage(typeof read.companyPageUrl === "string" ? read.companyPageUrl : null),
  };
}
