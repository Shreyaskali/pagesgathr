// Shared, offline rules for the service worker, dashboard, and Node tools.
// Match page purpose before provider; never use tracking/redirect parameters as evidence.
const BUCKET_PRIORITIES = Object.freeze({
  Career: 'P1', Startups: 'P1', Learning: 'P1', Code: 'P1', Work: 'P1', AI: 'P1', Research: 'P1',
  Finance: 'P2', Travel: 'P2', Shopping: 'P2', News: 'P2', Read: 'P2',
  Watch: 'P3', Food: 'P3', Entertainment: 'P3', Social: 'P3'
});

const CATEGORY_DOMAINS = Object.freeze({
  jobs: ['myworkdayjobs.com', 'myworkdaysite.com', 'jobs.lever.co', 'jobs.ashbyhq.com', 'greenhouse.io',
    'zohorecruit.com', 'getro.com', 'jobs.wamly.io', 'smartrecruiters.com', 'jobs.jobvite.com',
    'apply.workable.com', 'higher.gs.com', 'naukri.com', 'indeed.com', 'instahyre.com', 'wellfound.com',
    'glassdoor.com', 'levels.fyi', 'cutshort.io', 'topmate.io', 'michaelpage.co.in', 'tworoadscareers.lovable.app'],
  learning: ['udemy.com', 'coursera.org', 'skillshare.com', 'udacity.com', 'edx.org', 'khanacademy.org',
    'learn.microsoft.com', 'learn.deeplearning.ai', 'academy.langchain.com', 'cracku.in',
    'imsindia.com', 'bodheeprep.com'],
  startups: ['500.co', 'a16z.com', 'a16zspeedrunsprint.com', 'techstars.com', 'solofounders.com',
    'peakxv.com', '1752.vc', 'pear.vc', 'everythingstartups.com', 'incubatorlist.com', 'activatevc.ai',
    'southparkcommons.com', 'ycombinator.com', 'hustlefund.vc', 'bvp.com', 'govclab.com', 'seedcamp.com'],
  watch: ['youtube.com', 'youtu.be', 'vimeo.com', 'twitch.tv', 'netflix.com', 'hotstar.com',
    'primevideo.com', 'disneyplus.com', 'hulu.com', 'mxplayer.in', 'dailymotion.com'],
  finance: ['moneycontrol.com', 'zerodha.com', 'groww.in', 'coindesk.com', 'coinmarketcap.com',
    'bankbazaar.com', 'cleartax.in', 'tradingview.com', 'screener.in', 'policybazaar.com',
    'chittorgarh.com', 'investorgain.com', 'cfasocietyindia.org', 'scapia.cards', 'njwealth.in'],
  travel: ['makemytrip.com', 'booking.com', 'airbnb.com', 'airbnb.co.in', 'goibibo.com', 'expedia.com',
    'tripadvisor.com', 'tripadvisor.in', 'irctc.co.in', 'skyscanner.com', 'skyscanner.co.in',
    'yatra.com', 'purplebus.in', 'adanione.com'],
  shopping: ['amazon.com', 'amazon.in', 'amazon.co.uk', 'amazon.de', 'amazon.co.jp', 'flipkart.com',
    'myntra.com', 'ebay.com', 'ebay.co.uk', 'etsy.com', 'meesho.com', 'ajio.com', 'nykaa.com',
    'croma.com', 'reliancedigital.in', 'snapdeal.com', 'myshopify.com', 'zara.com', 'hm.com'],
  code: ['github.com', 'gitlab.com', 'stackoverflow.com', 'stackexchange.com', 'developer.mozilla.org',
    'w3schools.com', 'kaggle.com', 'huggingface.co', 'dev.to', 'codepen.io', 'replit.com',
    'npmjs.com', 'pypi.org', 'leetcode.com', 'codechef.com', 'geeksforgeeks.org', 'aws.amazon.com'],
  work: ['docs.google.com', 'sheets.google.com', 'forms.google.com', 'forms.gle', 'forms.office.com',
    'forms.cloud.microsoft', 'airtable.com', 'tally.so', 'accounts.google.com', 'mail.google.com',
    'outlook.com', 'outlook.office.com', 'outlook.office365.com', 'teams.microsoft.com', 'slack.com',
    'atlassian.net', 'asana.com', 'trello.com', 'figma.com', 'calendar.google.com', 'notion.so',
    'notion.com', 'zoom.us', 'meet.google.com', 'monday.com', 'linear.app', 'miro.com'],
  ai: ['openai.com', 'chatgpt.com', 'anthropic.com', 'claude.ai', 'claude.com', 'gemini.google.com',
    'copilot.microsoft.com', 'perplexity.ai', 'midjourney.com', 'runwayml.com', 'stability.ai', 'ollama.com'],
  research: ['arxiv.org', 'scholar.google.com', 'nature.com', 'sciencedirect.com', 'ieee.org', 'acm.org',
    'researchgate.net', 'semanticscholar.org', 'jstor.org'],
  food: ['zomato.com', 'swiggy.com', 'allrecipes.com', 'hebbarskitchen.com', 'ranveerbrar.com', 'tasty.co'],
  entertainment: ['imdb.com', 'rottentomatoes.com', 'espncricinfo.com', 'cricbuzz.com', 'spotify.com',
    'chess.com', 'ign.com', 'gamespot.com'],
  news: ['bbc.com', 'bbc.co.uk', 'cnn.com', 'nytimes.com', 'thehindu.com', 'indianexpress.com',
    'theguardian.com', 'reuters.com', 'ndtv.com', 'timesofindia.indiatimes.com', 'hindustantimes.com',
    'theverge.com', 'techcrunch.com', 'wired.com', 'arstechnica.com'],
  social: ['twitter.com', 'x.com', 'reddit.com', 'instagram.com', 'linkedin.com', 'facebook.com',
    'quora.com', 'threads.net', 'threads.com', 'pinterest.com', 'tumblr.com']
});

function normalizeText(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function tabSignals(url, title) {
  let parsed;
  try { parsed = new URL(url); } catch {}
  if (parsed && !['http:', 'https:'].includes(parsed.protocol)) parsed = undefined;
  const host = parsed ? parsed.hostname.toLowerCase().replace(/\.$/, '') : '';
  let path = parsed ? parsed.pathname.toLowerCase() : '';
  try { path = decodeURIComponent(path); } catch {} // Malformed escapes should not break a sync.
  const domain = (...names) => names.some(name => host === name || host.endsWith('.' + name));
  const on = group => domain(...CATEGORY_DOMAINS[group]);
  // A URL used as a placeholder title is not natural-language evidence.
  const cleanTitle = /^\s*(?:https?:\/\/|www\.)/i.test(String(title || '')) ? '' : title;
  let query = '';
  if (parsed) {
    const google = /^(?:www\.)?google\.(?:com|co\.in|co\.uk|com\.au|de|fr|ca|co\.jp)$/.test(host);
    if ((google || domain('bing.com')) && path === '/search') query = parsed.searchParams.get('q') || '';
    if (domain('duckduckgo.com') && path === '/') query = parsed.searchParams.get('q') || '';
  }
  return { host, path, domain, on, text: normalizeText(cleanTitle + ' ' + query), pathText: normalizeText(path) };
}

// Detailed results are separate so existing callers retain the { bucket, priority } API.
function explainTab(url, title) {
  const { host, path, domain, on, text, pathText } = tabSignals(url, title);
  const page = text + ' ' + pathText;
  const result = (bucket, rule, reason) => ({ bucket, priority: BUCKET_PRIORITIES[bucket], rule, reason });
  const workHost = on('work');
  const technicalHost = on('code') || /^(?:docs|developer|developers)\./.test(host);
  const developerDocs = !workHost && (/^(?:docs|developer|developers)\./.test(host) ||
    (technicalHost && /\/(?:docs|documentation|api|reference)(?:\/|$)/.test(path)));
  const careerPath = /\/(?:careers?|jobs?|job-detail|job-boards?|open-positions|vacancies)(?:\/|$)/.test(path);
  const jobHost = /^(?:jobs?|careers?)\./.test(host) || on('jobs');
  // ATS vendors also have corporate/product sites; only their recruiting surfaces count.
  const atsMarketing = domain('greenhouse.io', 'getro.com', 'myworkdaysite.com', 'smartrecruiters.com') &&
    !/^(?:job-boards?|boards|jobs|careers|apply|[\w-]+\.getro)\./.test(host) && !careerPath &&
    !(domain('myworkdaysite.com') && path.startsWith('/recruiting/')) &&
    !(domain('smartrecruiters.com') && /\/\d{6,}(?:-|\/|$)/.test(path));
  if ((jobHost && !atsMarketing) || /\/careers?(?:\/|$)/.test(path) || (!technicalHost && !workHost && careerPath) ||
      /\b(?:hiring|job applications?|job openings?|job boards?|careers?|vacancies|internships?|intern|salary negotiation|layoffs?)\b/.test(text) ||
      /\b(?:resume (?:template|builder|review|writing|tips)|curriculum vitae)\b/.test(text) || /^(?:my )?resume$/.test(text) ||
      (!developerDocs && /\bjobs\b/.test(text) && !/\bsteve jobs\b/.test(text)) ||
      (workHost && /\b(?:community associate|business analyst|software engineer|product manager|visiting analyst)\b/.test(text))) {
    return result('Career', 'career.intent', 'Job board, vacancy, hiring, or career preparation.');
  }

  // A book or product about learning/AI is still a product when the retail URL is explicit.
  const amazonTechnical = domain('amazon.com') && /^(?:aws|docs|developer|developer-resources)\./.test(host);
  if (on('shopping') && !amazonTechnical && /\/(?:dp|gp\/product|products?|p)(?:\/|$)/.test(path)) {
    return result('Shopping', 'shopping.product', 'Product detail page on a retail store.');
  }

  // Named venture programs can contain "institute" or "academy" without being courses.
  const startupProgram = /\b(?:(?:founder|startup|venture|vc) (?:fellowship|residency|accelerator|incubator)|pre incubation|founder catalyst)\b/.test(page);
  if (startupProgram) return result('Startups', 'startups.program', 'Founder or venture program.');

  if (on('learning') || /^(?:learn|learning|academy)\./.test(host) ||
      /\/(?:courses?|certifications?|training|tutorials?|learn|admission)(?:\/|$)/.test(path) ||
      /\b(?:courses?|certifications?|certified|training|tutorials?|coaching|cheat sheet|academy|admissions?|exam prep|crash course|for beginners|step by step)\b/.test(text) ||
      /\b(?:cheat sheet|cat score|cat logical reasoning)\b/.test(pathText)) {
    return result('Learning', 'learning.structured', 'Course, certification, training, exam preparation, or admissions.');
  }

  if (on('watch')) return result('Watch', 'watch.provider', 'Video or streaming service.');

  // Technical references to jobs, roles, startup time, or hardware accelerators are not opportunities.
  if (developerDocs) return result('Code', 'code.documentation', 'Developer documentation or API reference.');

  if (on('travel') || /\b(?:flights?|hotels?|airbnb|visas?|itinerary|trip to|places to visit|travel services|bus tickets?|airport|nature trail|forest trail|trek)\b/.test(text) ||
      /\/(?:flights?|hotels?|itinerary)(?:\/|$)/.test(path)) {
    return result('Travel', 'travel.intent', 'Travel, transport, visas, or places to visit.');
  }
  if (on('finance') || /\b(?:stocks?|mutual funds?|sip|crypto|bitcoin|tax saving|credit cards?|home loans?|insurance|investing|investment guide|trading|forex|ipo|wealth management)\b/.test(page)) {
    return result('Finance', 'finance.intent', 'Personal finance, investing, banking, or market information.');
  }
  if (on('startups') || /\b(?:startups|startup (?:funding|programs?|accelerators?|valuations?|founders?|directory)|venture capital|venture (?:firm|partners|funds?)|vc (?:funds?|firms?|programs?)|top vcs|solo founders|pre seed|seed investors|series a investors|gtm accelerator)\b/.test(page)) {
    return result('Startups', 'startups.ecosystem', 'Startup ecosystem, investors, funding, or founder resources.');
  }
  // "Guide" by itself is weaker than finance/travel/startup subject evidence.
  if (/\b(?:how to|tutorial|guide|explained|learn|for beginners|step by step)\b/.test(text) ||
      /\/(?:guides?|tutorials?)(?:\/|$)/.test(path)) {
    return result('Learning', 'learning.guide', 'Instructional guide or how-to.');
  }

  // AWS and other Amazon technical subdomains must never inherit retail classification.
  const appleProduct = domain('apple.com') && /\/(?:mac|macbook(?:-air|-pro)?|iphone|ipad|watch|airpods|shop)(?:\/|$)/.test(path);
  if ((!amazonTechnical && on('shopping')) || appleProduct ||
      /\b(?:buy|shop|discount|coupon|sale ends|add to cart|best price|price comparison|measurement tape|measuring tape|tape measure)\b/.test(text) ||
      (!technicalHost && /\/(?:cart|checkout|dp)(?:\/|$)/.test(path))) {
    return result('Shopping', 'shopping.intent', 'Retail store, product, or purchase intent.');
  }
  if (on('code')) return result('Code', 'code.provider', 'Code repository or developer resource.');
  if (on('ai') || (domain('one.google.com') && path === '/ai-student') ||
      /\b(?:chatgpt|claude|gemini|llms?|genai|generative ai|artificial intelligence|prompt engineer|ai (?:tool|agent|assistant)|copilot|stable diffusion|rag)\b/.test(text)) {
    return result('AI', 'ai.intent', 'AI product, platform, or AI-specific resource.');
  }
  if (on('research') || /\.(?:edu|ac\.in)$/.test(host) ||
      /\b(?:arxiv|research paper|study shows|thesis|peer reviewed|meta analysis|whitepaper|encyclopedia)\b/.test(text)) {
    return result('Research', 'research.intent', 'Academic reference, publication, or research resource.');
  }
  if (workHost) return result('Work', 'work.provider', 'Document, form, account, meeting, or productivity service.');
  if (on('food') || /\b(?:recipes?|cooking|restaurants?|meal prep|air fryer|bake|curry)\b/.test(text)) {
    return result('Food', 'food.intent', 'Food, cooking, or restaurants.');
  }
  if (on('entertainment') || /\b(?:movie review|box office|cricket|ipl|football|anime|web series|trailer out|game release|match highlights)\b/.test(text)) {
    return result('Entertainment', 'entertainment.intent', 'Games, music, sports, or entertainment.');
  }
  if (on('news') || /\/news(?:\/|$)/.test(path)) return result('News', 'news.provider', 'News publisher or news section.');
  if (on('social')) return result('Social', 'social.provider', 'Social network or community.');
  return result('Read', 'read.fallback', 'General reading or insufficient title/URL evidence for a more specific category.');
}

function categorizeTab(url, title) {
  const { bucket, priority } = explainTab(url, title);
  return { bucket, priority };
}

// User corrections win over automatic rules, in order: this item's saved
// bucket, then a saved rule for its exact hostname, then the classifier.
// Invalid override values are ignored so corrupt storage cannot strand a tab.
function classifyWithOverrides(url, title, overrides) {
  const valid = bucket => Object.prototype.hasOwnProperty.call(BUCKET_PRIORITIES, bucket || '');
  const opts = overrides || {};
  if (valid(opts.userBucket)) return { bucket: opts.userBucket, priority: BUCKET_PRIORITIES[opts.userBucket], source: 'you' };
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/\.$/, ''); } catch {}
  const ruled = host && opts.rules ? opts.rules[host] : '';
  if (valid(ruled)) return { bucket: ruled, priority: BUCKET_PRIORITIES[ruled], source: 'your rule' };
  const auto = categorizeTab(url, title);
  return { bucket: auto.bucket, priority: auto.priority, source: 'auto' };
}

// Deterministic due-date extraction from a tab title/URL (no AI, no fetch).
// Recognises ISO dates, "12 Jan 2026", "Jan 12", relative "in 3 days" /
// "tomorrow", weekdays ("by Friday" = next such day, today included), and an
// optional time ("5pm", "17:30"). Date-only deadlines default to 09:00 local.
function parseDueDate(text, nowMs) {
  const raw = String(text || '').toLowerCase();
  if (!raw.trim()) return null;
  const now = new Date(nowMs || Date.now());
  let hour = 9, minute = 0;
  const timeMatch = raw.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/) || raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (timeMatch) {
    if (timeMatch[3]) {
      let h = parseInt(timeMatch[1], 10) % 12;
      if (timeMatch[3] === 'pm') h += 12;
      hour = h; minute = parseInt(timeMatch[2] || '0', 10);
    } else {
      hour = parseInt(timeMatch[1], 10); minute = parseInt(timeMatch[2], 10);
    }
  }
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const build = (y, m, d) => {
    const date = new Date(y, m, d, hour, minute, 0, 0);
    return (date.getFullYear() === y && date.getMonth() === m && date.getDate() === d) ? date.getTime() : null;
  };
  let m = raw.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return build(+m[1], +m[2] - 1, +m[3]);
  m = raw.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:\s*,?\s*(20\d{2}))?\b/)
    || raw.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b/);
  if (m) {
    const hasYearFirst = /[a-z]/.test(m[1]);
    const day = +(hasYearFirst ? m[2] : m[1]);
    const mon = MONTHS[hasYearFirst ? m[1] : m[2]];
    let year = m[3] ? +m[3] : now.getFullYear();
    let ts = build(year, mon, day);
    if (ts !== null && !m[3]) {
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      if (ts < startToday) ts = build(year + 1, mon, day);
    }
    return ts;
  }
  m = raw.match(/\bin\s+(\d{1,3})\s+(day|days|week|weeks)\b/);
  if (m) {
    const days = +m[1] * (m[2].startsWith('week') ? 7 : 1);
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, minute, 0, 0);
    return date.getTime();
  }
  if (/\btomorrow\b/.test(raw)) return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, minute, 0, 0).getTime();
  if (/\btoday\b/.test(raw)) return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0).getTime();
  const DAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
  m = raw.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
  if (m) {
    const delta = (DAYS[m[1]] - now.getDay() + 7) % 7;
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta, hour, minute, 0, 0).getTime();
  }
  return null;
}

// Canonical key for dedupe: same page with different tracking params,
// trailing slash, or #fragment maps to one entry.
function normalizeUrl(url) {
  try {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol)) return (url || '').split('#')[0];
    u.hash = '';
    const drop = [];
    for (const k of u.searchParams.keys()) {
      if (/^(utm_|fbclid$|gclid$|mc_|igshid|_ga|yclid|msclkid|ref$|ref_src|source$|ocid)/i.test(k)) drop.push(k);
    }
    for (const k of drop) u.searchParams.delete(k);
    u.hostname = u.hostname.toLowerCase().replace(/\.$/, '');
    if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) u.port = '';
    u.pathname = u.pathname.replace(/\/+$/, '') || '/';
    return u.toString();
  } catch { return (url || '').split('#')[0].replace(/\/+$/, ''); }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { categorizeTab, explainTab, classifyWithOverrides, parseDueDate, BUCKET_PRIORITIES, normalizeUrl };
if (typeof self !== 'undefined') Object.assign(self, { categorizeTab, explainTab, classifyWithOverrides, parseDueDate, normalizeUrl, BUCKET_PRIORITIES });
