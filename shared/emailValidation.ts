/**
 * Strict email validation and domain-typo prevention shared by frontend & backend.
 * Blocks malformed addresses and common TLD / provider typos like "xyz@gmail.comm"
 * or "student@gmial.com" and suggests the likely intended correction.
 */

export interface EmailValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
  suggestion?: string;
}

const DOMAIN_TYPO_MAP: Record<string, string> = {
  // Gmail typos
  'gmail.comm': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cmo': 'gmail.com',
  'gmail.cpm': 'gmail.com',
  'gmail.coom': 'gmail.com',
  'gmail.ocm': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmail.vom': 'gmail.com',
  'gmail.xom': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gimail.com': 'gmail.com',
  'gmail.com.com': 'gmail.com',
  // Yahoo typos
  'yahoo.comm': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yahoo.cmo': 'yahoo.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yaoo.com': 'yahoo.com',
  // Outlook / Hotmail / Live typos
  'outlook.comm': 'outlook.com',
  'outlook.con': 'outlook.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'hotmail.comm': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmial.com': 'hotmail.com',
  'live.comm': 'live.com',
  // iCloud / Proton typos
  'icloud.comm': 'icloud.com',
  'icloud.con': 'icloud.com',
  'icoud.com': 'icloud.com',
  'protonmail.comm': 'protonmail.com',
  'protonmial.com': 'protonmail.com',
};

const TLD_TYPO_MAP: Record<string, string> = {
  comm: 'com',
  coom: 'com',
  con: 'com',
  cmo: 'com',
  cpm: 'com',
  ocm: 'com',
  vom: 'com',
  xom: 'com',
  comn: 'com',
  orgg: 'org',
  ogr: 'org',
  nett: 'net',
  nte: 'net',
  eduu: 'edu',
  eud: 'edu',
  govv: 'gov',
  inn: 'in',
  coim: 'com',
};

// Broad allowlist of standard real-world TLDs so bogus typos like .comm, .xyz1, .gma are caught.
const KNOWN_TLDS = new Set([
  // Generic & common
  'com', 'org', 'net', 'edu', 'gov', 'mil', 'int', 'info', 'biz', 'name', 'pro',
  'io', 'ai', 'app', 'dev', 'tech', 'cloud', 'digital', 'online', 'site', 'store',
  'studio', 'design', 'media', 'academy', 'school', 'college', 'university', 'study',
  'me', 'co', 'tv', 'gg', 'cc', 'xyz', 'email', 'work', 'world', 'live', 'news',
  // Country-code TLDs
  'in', 'us', 'uk', 'ca', 'au', 'nz', 'de', 'fr', 'es', 'it', 'nl', 'se', 'no', 'fi',
  'dk', 'ch', 'at', 'be', 'ie', 'pt', 'pl', 'cz', 'jp', 'kr', 'sg', 'hk', 'my', 'ae',
  'sa', 'za', 'br', 'mx', 'ar', 'cl', 'ru', 'ua', 'tr', 'il', 'id', 'ph', 'vn', 'th',
  'pk', 'bd', 'lk', 'np', 'ke', 'ng', 'eg',
  // Local test / reserved dev domains for automated tests
  'local', 'test', 'example',
]);

const EMAIL_BASIC_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

export function validateEmailAddress(raw: string): EmailValidationResult {
  const normalized = raw.trim().toLowerCase();

  if (!normalized) {
    return { valid: false, normalized, error: 'Please enter your email address.' };
  }
  if (normalized.length > 254) {
    return { valid: false, normalized, error: 'Email address is too long.' };
  }
  if (/\s/.test(normalized)) {
    return { valid: false, normalized, error: 'Email address cannot contain spaces.' };
  }
  if (!EMAIL_BASIC_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Enter a valid email address (e.g. student@gmail.com).',
    };
  }

  const parts = normalized.split('@');
  if (parts.length !== 2) {
    return { valid: false, normalized, error: 'Email address must contain a single @ symbol.' };
  }

  const [localPart, domain] = parts;
  if (
    !localPart ||
    localPart.length > 64 ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..')
  ) {
    return { valid: false, normalized, error: 'Invalid username before @.' };
  }

  const labels = domain.split('.');
  if (labels.length < 2 || labels.some((l) => !l || l.startsWith('-') || l.endsWith('-'))) {
    return { valid: false, normalized, error: 'Invalid email domain format.' };
  }

  // 1. Exact common provider typo match (e.g. gmail.comm, gmial.com, gamil.com)
  if (DOMAIN_TYPO_MAP[domain]) {
    const fixedDomain = DOMAIN_TYPO_MAP[domain];
    const suggestion = `${localPart}@${fixedDomain}`;
    return {
      valid: false,
      normalized,
      suggestion,
      error: `Looks like a domain typo ("${domain}"). Did you mean ${suggestion}?`,
    };
  }

  // 2. Catch explicit TLD typos (e.g. .comm, .con, .orgg, .eduu, .inn)
  const tld = labels[labels.length - 1];
  if (TLD_TYPO_MAP[tld]) {
    const fixedTld = TLD_TYPO_MAP[tld];
    const fixedDomain = [...labels.slice(0, -1), fixedTld].join('.');
    const suggestion = `${localPart}@${fixedDomain}`;
    return {
      valid: false,
      normalized,
      suggestion,
      error: `Invalid email ending ".${tld}". Did you mean ${suggestion}?`,
    };
  }

  // 3. Reject unknown / malformed TLDs (e.g. .commm, .abcde, single-letter .c, digits in TLD)
  if (!/^[a-z]{2,24}$/.test(tld) || !KNOWN_TLDS.has(tld)) {
    return {
      valid: false,
      normalized,
      error: `Unrecognised email domain ending ".${tld}". Please check for typos (e.g. .com, .edu, .in).`,
    };
  }

  return { valid: true, normalized };
}
