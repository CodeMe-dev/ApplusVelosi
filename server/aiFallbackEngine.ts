import type {
  CVEvaluationResult,
  CertificateVerificationSummary,
  FitRecommendation,
  FitTier,
  MustHaveCheck,
} from '../src/types/cvEvaluation.ts';

export interface GenericInputBlock {
  type: 'text' | 'document' | 'image';
  text?: string;
  mime_type?: string;
  data?: string;
}

export interface BackupAiResult {
  parsed: Record<string, unknown>;
  providerLabel: string;
}

interface BackupProviderConfig {
  label: string;
  url: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
}

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata',
]);

function isLocalhostHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

function normalizeChatCompletionsUrl(rawBase: string, allowLocalHttp: boolean): string | null {
  const trimmed = rawBase.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (BLOCKED_METADATA_HOSTS.has(host)) return null;
    if (parsed.protocol === 'https:') {
      // Allowed for hosted online OpenAI-compatible endpoints
    } else if (parsed.protocol === 'http:' && allowLocalHttp && isLocalhostHost(host)) {
      // Allowed strictly for local Ollama on the user's own PC
    } else {
      return null;
    }

    const base = parsed.toString().replace(/\/+$/, '');
    if (base.endsWith('/chat/completions')) return base;
    if (base.endsWith('/v1')) return `${base}/chat/completions`;
    return `${base}/v1/chat/completions`;
  } catch {
    return null;
  }
}

function getConfiguredBackupProviders(): BackupProviderConfig[] {
  const providers: BackupProviderConfig[] = [];

  // 1. Explicit custom OpenAI-compatible backup (works online with Groq/OpenRouter/Together/Mistral/etc.)
  const customBase = (process.env.BACKUP_AI_BASE_URL || '').trim();
  const customKey = (process.env.BACKUP_AI_API_KEY || '').trim();
  const customModel = (process.env.BACKUP_AI_MODEL || '').trim();
  if (customBase && customModel) {
    const url = normalizeChatCompletionsUrl(customBase, true);
    if (url && (customKey || isLocalhostHost(new URL(url).hostname))) {
      providers.push({
        label: `Backup AI (${customModel})`,
        url,
        apiKey: customKey,
        model: customModel,
      });
    }
  }

  // 2. Groq Cloud (fast free-tier hosted Llama 3.3 / Qwen online)
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (groqKey) {
    providers.push({
      label: 'Groq Open-Source AI',
      url: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: groqKey,
      model: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
    });
  }

  // 3. OpenRouter (free/low-cost hosted open-source models online)
  const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (openRouterKey) {
    providers.push({
      label: 'OpenRouter Open-Source AI',
      url: 'https://openrouter.ai/api/v1/chat/completions',
      apiKey: openRouterKey,
      model: (process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free').trim(),
      extraHeaders: {
        'X-Title': 'Applus+ Velosi Recruitment System',
      },
    });
  }

  // 4. Local Ollama (optional when running locally on user's Windows PC / office server)
  const ollamaBase = (process.env.OLLAMA_BASE_URL || '').trim();
  if (ollamaBase) {
    const url = normalizeChatCompletionsUrl(ollamaBase, true);
    if (url) {
      providers.push({
        label: 'Local Ollama AI',
        url,
        apiKey: '',
        model: (process.env.OLLAMA_MODEL || 'qwen2.5:7b').trim(),
      });
    }
  }

  return providers;
}

function extractFirstJsonObject(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    const direct = JSON.parse(cleaned) as unknown;
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // Try extracting outermost {...} block
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const sliced = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as unknown;
      if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
        return sliced as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Tier 2: Online / Local Open-Source AI Backup (OpenAI-compatible chat completions).
 * Automatically tries configured providers (Custom -> Groq -> OpenRouter -> Ollama)
 * and returns parsed JSON or null so callers can seamlessly cascade to Tier 3 offline mode.
 */
export async function callOnlineBackupAiJson(params: {
  systemInstruction: string;
  userPrompt: string;
  timeoutMs?: number;
}): Promise<BackupAiResult | null> {
  const providers = getConfiguredBackupProviders();
  if (providers.length === 0) return null;

  const timeoutMs = params.timeoutMs ?? 28_000;
  const boundedUserPrompt = params.userPrompt.slice(0, 48_000);

  for (const provider of providers) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(provider.extraHeaders || {}),
      };
      if (provider.apiKey) {
        headers.Authorization = `Bearer ${provider.apiKey}`;
      }

      const body = {
        model: provider.model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `${params.systemInstruction}\n\nIMPORTANT: Return ONLY a single valid JSON object with no markdown fences or extra commentary.`,
          },
          {
            role: 'user',
            content: boundedUserPrompt,
          },
        ],
      };

      const resp = await fetch(provider.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!resp.ok) {
        // Retry once without response_format in case an open-source model rejects json_object
        if (resp.status === 400) {
          const fallbackResp = await fetch(provider.url, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model: provider.model,
              temperature: 0.1,
              messages: body.messages,
            }),
            signal: controller.signal,
          });
          if (!fallbackResp.ok) continue;
          const fbJson = (await fallbackResp.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = fbJson.choices?.[0]?.message?.content || '';
          const parsed = extractFirstJsonObject(content);
          if (parsed) {
            return { parsed, providerLabel: provider.label };
          }
        }
        continue;
      }

      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content || '';
      const parsed = extractFirstJsonObject(content);
      if (parsed) {
        return { parsed, providerLabel: provider.label };
      }
    } catch {
      // Try next configured backup provider
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

export function extractResumeTextFromBlocks(blocks: GenericInputBlock[]): string {
  const joined = blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text || '')
    .join('\n')
    .trim();

  const marker = '--- RESUME CONTENT ---';
  const idx = joined.indexOf(marker);
  if (idx >= 0) {
    return joined.slice(idx + marker.length).trim();
  }
  return joined;
}

// ============================================================================
// TIER 3: OFFLINE ZERO-TOKEN RESUME PARSER (WORKS ONLINE & OFFLINE, 0 TOKENS)
// ============================================================================

const NATIONALITY_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(filipino|philippines|philippine)\b/i, label: 'Filipino' },
  { pattern: /\b(indian|india)\b/i, label: 'Indian' },
  { pattern: /\b(saudi|saudi arabia|ksa)\b/i, label: 'Saudi' },
  { pattern: /\b(pakistani|pakistan)\b/i, label: 'Pakistani' },
  { pattern: /\b(egyptian|egypt)\b/i, label: 'Egyptian' },
  { pattern: /\b(british|united kingdom|uk)\b/i, label: 'British' },
  { pattern: /\b(american|united states|usa)\b/i, label: 'American' },
  { pattern: /\b(canadian|canada)\b/i, label: 'Canadian' },
  { pattern: /\b(australian|australia)\b/i, label: 'Australian' },
  { pattern: /\b(jordanian|jordan)\b/i, label: 'Jordanian' },
  { pattern: /\b(lebanese|lebanon)\b/i, label: 'Lebanese' },
  { pattern: /\b(syrian|syria)\b/i, label: 'Syrian' },
  { pattern: /\b(sudanese|sudan)\b/i, label: 'Sudanese' },
  { pattern: /\b(yemeni|yemen)\b/i, label: 'Yemeni' },
  { pattern: /\b(tunisian|tunisia)\b/i, label: 'Tunisian' },
  { pattern: /\b(moroccan|morocco)\b/i, label: 'Moroccan' },
  { pattern: /\b(bangladeshi|bangladesh)\b/i, label: 'Bangladeshi' },
  { pattern: /\b(nepali|nepalese|nepal)\b/i, label: 'Nepali' },
  { pattern: /\b(sri lankan|sri lanka)\b/i, label: 'Sri Lankan' },
  { pattern: /\b(indonesian|indonesia)\b/i, label: 'Indonesian' },
  { pattern: /\b(malaysian|malaysia)\b/i, label: 'Malaysian' },
  { pattern: /\b(south african|south africa)\b/i, label: 'South African' },
  { pattern: /\b(nigerian|nigeria)\b/i, label: 'Nigerian' },
  { pattern: /\b(kenyan|kenya)\b/i, label: 'Kenyan' },
  { pattern: /\b(turkish|turkey|türkiye)\b/i, label: 'Turkish' },
  { pattern: /\b(spanish|spain)\b/i, label: 'Spanish' },
  { pattern: /\b(italian|italy)\b/i, label: 'Italian' },
  { pattern: /\b(french|france)\b/i, label: 'French' },
  { pattern: /\b(german|germany)\b/i, label: 'German' },
  { pattern: /\b(romanian|romania)\b/i, label: 'Romanian' },
  { pattern: /\b(polish|poland)\b/i, label: 'Polish' },
  { pattern: /\b(emirati|uae)\b/i, label: 'Emirati' },
  { pattern: /\b(bahraini|bahrain)\b/i, label: 'Bahraini' },
  { pattern: /\b(omani|oman)\b/i, label: 'Omani' },
  { pattern: /\b(kuwaiti|kuwait)\b/i, label: 'Kuwaiti' },
  { pattern: /\b(qatari|qatar)\b/i, label: 'Qatari' },
];

const KNOWN_CERT_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bAPI[\s-]*510\b/i, label: 'API 510' },
  { pattern: /\bAPI[\s-]*570\b/i, label: 'API 570' },
  { pattern: /\bAPI[\s-]*653\b/i, label: 'API 653' },
  { pattern: /\bAPI[\s-]*571\b/i, label: 'API 571' },
  { pattern: /\bAPI[\s-]*580\b/i, label: 'API 580' },
  { pattern: /\bAPI[\s-]*1169\b/i, label: 'API 1169' },
  { pattern: /\bCSWIP[\s-]*3\.2(?:\.\d)?\b/i, label: 'CSWIP 3.2' },
  { pattern: /\bCSWIP[\s-]*3\.1\b/i, label: 'CSWIP 3.1' },
  { pattern: /\bAWS[\s-]*CWI\b/i, label: 'AWS CWI' },
  { pattern: /\bBGAS[\s-]*(?:CSWIP[\s-]*)?(?:Grade\s*)?[123]\b/i, label: 'BGAS-CSWIP' },
  { pattern: /\b(?:NACE|AMPP)[\s-]*(?:CIP[\s-]*)?(?:Level\s*)?[123]\b/i, label: 'NACE / AMPP CIP' },
  { pattern: /\bASNT[\s-]*(?:NDT[\s-]*)?Level[\s-]*(?:III|3)\b/i, label: 'ASNT NDT Level III' },
  { pattern: /\bASNT[\s-]*(?:NDT[\s-]*)?Level[\s-]*(?:II|2)\b/i, label: 'ASNT NDT Level II' },
  { pattern: /\bISO[\s-]*9712\b/i, label: 'ISO 9712' },
  { pattern: /\bPCN[\s-]*Level[\s-]*(?:2|3|II|III)\b/i, label: 'PCN NDT' },
  { pattern: /\bPAUT\b/i, label: 'PAUT' },
  { pattern: /\bTOFD\b/i, label: 'TOFD' },
  { pattern: /\bLEEA\b/i, label: 'LEEA' },
  { pattern: /\bNEBOSH[\s-]*(?:IGC|Diploma)?\b/i, label: 'NEBOSH' },
  { pattern: /\bIOSH\b/i, label: 'IOSH' },
  { pattern: /\bOSHA\b/i, label: 'OSHA' },
  { pattern: /\bISO[\s-]*9001\b/i, label: 'ISO 9001' },
  { pattern: /\bISO[\s-]*45001\b/i, label: 'ISO 45001' },
  { pattern: /\bISO[\s-]*14001\b/i, label: 'ISO 14001' },
  { pattern: /\bPMP\b/, label: 'PMP' },
  { pattern: /\bSaudi\s+Aramco\s+(?:Approved|CBT|SAP)\b/i, label: 'Saudi Aramco Approved / CBT' },
  { pattern: /\bARAMCO\b/i, label: 'Saudi Aramco Experience' },
  { pattern: /\bSABIC\b/i, label: 'SABIC Experience' },
  { pattern: /\bMa['’]?aden\b/i, label: "Ma'aden Experience" },
  { pattern: /\bADNOC\b/i, label: 'ADNOC Experience' },
  { pattern: /\bSHRM\b/i, label: 'SHRM' },
  { pattern: /\bCIPD\b/i, label: 'CIPD' },
  { pattern: /\bCompEx\b/i, label: 'CompEx' },
  { pattern: /\bIRATA\b/i, label: 'IRATA' },
];

const LOCATION_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(al[\s-]*khobar|khobar)\b/i, label: 'Al Khobar, Saudi Arabia' },
  { pattern: /\bdammam\b/i, label: 'Dammam, Saudi Arabia' },
  { pattern: /\bjubail\b/i, label: 'Jubail, Saudi Arabia' },
  { pattern: /\briyadh\b/i, label: 'Riyadh, Saudi Arabia' },
  { pattern: /\bjeddah\b/i, label: 'Jeddah, Saudi Arabia' },
  { pattern: /\byanbu\b/i, label: 'Yanbu, Saudi Arabia' },
  { pattern: /\bdhahran\b/i, label: 'Dhahran, Saudi Arabia' },
  { pattern: /\b(saudi arabia|ksa)\b/i, label: 'Saudi Arabia' },
  { pattern: /\bdubai\b/i, label: 'Dubai, UAE' },
  { pattern: /\babu dhabi\b/i, label: 'Abu Dhabi, UAE' },
  { pattern: /\bsharjah\b/i, label: 'Sharjah, UAE' },
  { pattern: /\bdoha\b/i, label: 'Doha, Qatar' },
  { pattern: /\bmanama\b/i, label: 'Manama, Bahrain' },
  { pattern: /\bmuscat\b/i, label: 'Muscat, Oman' },
  { pattern: /\bkuwait\b/i, label: 'Kuwait' },
  { pattern: /\bmanila|quezon|cebu|makati|philippines\b/i, label: 'Philippines' },
  { pattern: /\bmumbai|delhi|chennai|hyderabad|bangalore|bengaluru|kochi|kerala|pune|india\b/i, label: 'India' },
  { pattern: /\bkarachi|lahore|islamabad|pakistan\b/i, label: 'Pakistan' },
  { pattern: /\bcairo|alexandria|egypt\b/i, label: 'Egypt' },
  { pattern: /\bamman|jordan\b/i, label: 'Jordan' },
  { pattern: /\blondon|manchester|aberdeen|united kingdom\b/i, label: 'United Kingdom' },
];

function toTitleCaseName(raw: string): string {
  return raw
    .replace(/\b(?:mr|mrs|ms|miss|dr|eng|engr)\.?\s+/gi, '')
    .replace(/[^a-zA-Z\s.'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 5)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function guessNameFromFileName(fileName: string): string {
  const base = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/\b(?:cv|resume|updated|final|new|profile|copy|20\d{2})\b/gi, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base || base.length < 3) return '';
  return toTitleCaseName(base);
}

function extractNameFromHeaderLines(lines: string[], fileName: string): string {
  const skipHeader =
    /^(curriculum vitae|resume|cv|personal|profile|contact|summary|objective|experience|education|page \d|confidential|application)/i;
  for (const line of lines.slice(0, 12)) {
    const clean = line.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 4 || clean.length > 52) continue;
    if (skipHeader.test(clean)) continue;
    if (clean.includes('@') || /\d{4,}/.test(clean) || /https?:\/\//i.test(clean)) continue;
    const words = clean.split(' ').filter((w) => /[a-zA-Z]/.test(w));
    if (words.length >= 2 && words.length <= 5) {
      const alphaRatio = (clean.match(/[a-zA-Z\s.'-]/g) || []).length / clean.length;
      if (alphaRatio >= 0.88) {
        return toTitleCaseName(clean);
      }
    }
  }
  // Check explicit "Name:" label
  for (const line of lines.slice(0, 30)) {
    const m = /^(?:full\s+)?name\s*[:\-]\s*(.+)$/i.exec(line.trim());
    if (m && m[1]) {
      const candidate = toTitleCaseName(m[1]);
      if (candidate.split(' ').length >= 2) return candidate;
    }
  }
  return guessNameFromFileName(fileName);
}

function extractWorkHistoryOffline(lines: string[]): Array<{
  companyName: string;
  position: string;
  country: string;
  startDate: string;
  endDate: string;
}> {
  const history: Array<{
    companyName: string;
    position: string;
    country: string;
    startDate: string;
    endDate: string;
  }> = [];

  const dateRangeRe =
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s.,/-]+\d{4}|\d{1,2}\/\d{4}|(?:19|20)\d{2})\s*(?:-|–|—|to)\s*(Present|Current|Till Date|Now|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s.,/-]+\d{4}|\d{1,2}\/\d{4}|(?:19|20)\d{2})\b/i;

  for (let i = 0; i < lines.length && history.length < 10; i += 1) {
    const line = lines[i].trim();
    if (!line || line.length > 220) continue;
    const match = dateRangeRe.exec(line);
    if (!match) continue;

    // Skip education graduation lines
    if (/\b(university|college|bachelor|diploma|school|degree|b\.tech|b\.e\.|b\.sc|m\.sc)\b/i.test(line)) {
      continue;
    }

    const startDate = match[1].trim();
    const rawEnd = match[2].trim();
    const endDate = /^(current|till date|now)$/i.test(rawEnd) ? 'Present' : rawEnd;

    const remaining = line.replace(match[0], '').replace(/[|•()]+/g, ' ').replace(/\s+/g, ' ').trim();
    const prevLine = i > 0 ? lines[i - 1].trim() : '';
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';

    let position = '';
    let companyName = '';
    if (remaining.includes(' - ') || remaining.includes(' at ') || remaining.includes(',')) {
      const parts = remaining.split(/\s+-\s+|\s+at\s+|,\s*/i).map((p) => p.trim()).filter(Boolean);
      position = parts[0] || '';
      companyName = parts[1] || '';
    } else if (remaining.length >= 3) {
      position = remaining;
      companyName = prevLine && prevLine.length <= 90 && !dateRangeRe.test(prevLine)
        ? prevLine
        : nextLine && nextLine.length <= 90 && !dateRangeRe.test(nextLine)
          ? nextLine
          : '';
    } else {
      companyName = prevLine.slice(0, 90);
      position = nextLine.slice(0, 90);
    }

    if (!companyName && !position) continue;

    const combinedForLoc = `${line} ${prevLine} ${nextLine}`;
    const locFound = LOCATION_PATTERNS.find((lp) => lp.pattern.test(combinedForLoc))?.label || '';

    history.push({
      companyName: (companyName || 'Employer').slice(0, 140),
      position: (position || 'Role').slice(0, 140),
      country: locFound.slice(0, 80),
      startDate: startDate.slice(0, 30),
      endDate: endDate.slice(0, 30),
    });
  }

  return history;
}

export function parseResumeOfflineFallback(
  rawText: string,
  fileName: string
): Record<string, unknown> {
  const safeText = (rawText || '').slice(0, 65_000);
  const lines = safeText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const candidateName = extractNameFromHeaderLines(lines, fileName);

  // Email
  const emailMatch = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.exec(safeText);
  const email = emailMatch ? emailMatch[0].toLowerCase() : '';

  // Phone / Contact number
  const phoneMatch =
    /(?:mobile|phone|tel|contact|whatsapp|cell)[^\n\d+]{0,16}(\+?\d[\d\s\-()]{7,18}\d)/i.exec(safeText) ||
    /(\+\d{1,3}[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4})/.exec(safeText) ||
    /(\b05\d[\s-]?\d{3}[\s-]?\d{4}\b|\b09\d{2}[\s-]?\d{3}[\s-]?\d{4}\b)/.exec(safeText);
  const contactNumber = phoneMatch ? phoneMatch[1].replace(/\s+/g, ' ').trim() : '';

  // Nationality
  let nationality = '';
  const natLabel = /nationality\s*[:\-]\s*([a-zA-Z\s]{3,35})/i.exec(safeText);
  if (natLabel && natLabel[1]) {
    const matched = NATIONALITY_PATTERNS.find((n) => n.pattern.test(natLabel[1]));
    nationality = matched ? matched.label : toTitleCaseName(natLabel[1].split(/[,\n|]/)[0]);
  }
  if (!nationality) {
    const headerSlice = lines.slice(0, 35).join(' ');
    const matched = NATIONALITY_PATTERNS.find((n) => n.pattern.test(headerSlice));
    if (matched) nationality = matched.label;
  }

  // Birthday / DOB & Age
  let birthday = '';
  let age = '';
  const dobMatch =
    /(?:date\s+of\s+birth|d\.?o\.?b\.?|birth\s*date|birthday)\s*[:\-]?\s*([0-9]{1,4}[\s./-](?:[0-9]{1,2}|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s.,/-]+[0-9]{2,4})/i.exec(
      safeText
    );
  if (dobMatch && dobMatch[1]) {
    birthday = dobMatch[1].trim();
  }
  const ageMatch = /\bage\s*[:\-]\s*(\d{2})\b/i.exec(safeText);
  if (ageMatch && ageMatch[1]) {
    age = ageMatch[1];
  }

  // Total Years Experience
  let totalYearsExperience = '';
  const expMatch =
    /(?:total\s+)?(?:work\s+)?experience\s*[:\-]?\s*(?:over\s+|more\s+than\s+)?(\d{1,2}\+?\s*(?:years?|yrs?))/i.exec(
      safeText
    ) || /(\d{1,2}\+?\s*(?:years?|yrs?))\s+(?:of\s+)?(?:professional\s+|relevant\s+|work\s+|proven\s+|solid\s+)?experience/i.exec(
      safeText
    );
  if (expMatch && expMatch[1]) {
    totalYearsExperience = expMatch[1].replace(/\byrs?\b/i, 'years').replace(/\s+/g, ' ').trim();
  }

  const workHistory = extractWorkHistoryOffline(lines);
  if (!totalYearsExperience && workHistory.length > 0) {
    const years: number[] = [];
    for (const w of workHistory) {
      const m1 = /\b(19|20)\d{2}\b/.exec(w.startDate);
      if (m1) years.push(Number(m1[0]));
      if (/present/i.test(w.endDate)) {
        years.push(new Date().getFullYear());
      } else {
        const m2 = /\b(19|20)\d{2}\b/.exec(w.endDate);
        if (m2) years.push(Number(m2[0]));
      }
    }
    if (years.length >= 2) {
      const span = Math.max(1, Math.min(40, Math.max(...years) - Math.min(...years)));
      totalYearsExperience = `${span} years`;
    }
  }

  // Education
  let education = '';
  const eduLine = lines.find((l) =>
    /\b(bachelor|master|mba|b\.?\s?e\.?|b\.?\s?tech|b\.?\s?sc|m\.?\s?sc|diploma\s+in|associate\s+degree|mechanical\s+engineering|civil\s+engineering|electrical\s+engineering|industrial\s+engineering|human\s+resources|business\s+administration)\b/i.test(
      l
    ) && l.length <= 160
  );
  if (eduLine) {
    education = eduLine.slice(0, 200);
  }

  // Driver License
  let driverLicense = '';
  const dlLine = lines.find((l) => /\b(driv(?:ing|er'?s?)\s+licen[cs]e|ksa\s+licen[cs]e|saudi\s+licen[cs]e|gcc\s+licen[cs]e)\b/i.test(l));
  if (dlLine) {
    if (/\b(ksa|saudi)\b/i.test(dlLine)) driverLicense = 'Valid KSA';
    else if (/\buae\b/i.test(dlLine)) driverLicense = 'Valid UAE';
    else if (/\b(gcc|qatar|oman|bahrain|kuwait)\b/i.test(dlLine)) driverLicense = 'Valid GCC';
    else if (/\binternational\b/i.test(dlLine)) driverLicense = 'International';
    else if (/\b(no|none)\b/i.test(dlLine)) driverLicense = 'None';
    else driverLicense = 'Home Country';
  }

  // Current Location
  let currentLocation = '';
  const locLabel = /(?:current\s+location|location|residence|address)\s*[:\-]\s*([^\n]{3,60})/i.exec(safeText);
  if (locLabel && locLabel[1]) {
    const matchedLoc = LOCATION_PATTERNS.find((lp) => lp.pattern.test(locLabel[1]));
    currentLocation = matchedLoc ? matchedLoc.label : locLabel[1].trim().slice(0, 80);
  }
  if (!currentLocation) {
    const topSlice = lines.slice(0, 25).join(' ');
    const matchedLoc = LOCATION_PATTERNS.find((lp) => lp.pattern.test(topSlice));
    if (matchedLoc) currentLocation = matchedLoc.label;
  }

  // Certifications
  const certifications: string[] = [];
  for (const cert of KNOWN_CERT_PATTERNS) {
    if (cert.pattern.test(safeText) && !certifications.includes(cert.label)) {
      certifications.push(cert.label);
      if (certifications.length >= 6) break;
    }
  }

  const summaryBits = [
    certifications.length > 0 ? `Certs: ${certifications.slice(0, 3).join(', ')}` : '',
    totalYearsExperience ? `${totalYearsExperience} exp` : '',
    currentLocation ? `Location: ${currentLocation}` : '',
  ].filter(Boolean);

  return {
    candidateName,
    nationality,
    birthday,
    age,
    totalYearsExperience,
    education,
    email,
    contactNumber,
    driverLicense,
    currentLocation,
    yearsExperience: totalYearsExperience,
    certifications,
    workHistory,
    recruitmentCvReviewRemarks:
      summaryBits.join(' | ').slice(0, 200) || 'Extracted via built-in offline CV parser.',
  };
}

// ============================================================================
// TIER 3: OFFLINE ZERO-TOKEN CV FIT EVALUATOR (WORKS ONLINE & OFFLINE, 0 TOKENS)
// ============================================================================

export interface OfflineCriteriaInput {
  positionTitle: string;
  department: string;
  minYearsExperience: string;
  mustHaveCerts: string[];
  preferredCerts: string[];
  requiredSkills: string[];
  education: string;
  clientApproval: string;
  jobDescription: string;
  hasCustomCriteria: boolean;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'have', 'will', 'your', 'into',
  'more', 'than', 'must', 'should', 'minimum', 'years', 'year', 'experience', 'role',
  'position', 'candidate', 'required', 'preferred', 'strong', 'good', 'work', 'working',
  'ability', 'knowledge', 'skills', 'using', 'based', 'under', 'over', 'within', 'including',
]);

function extractMeaningfulKeywords(text: string): string[] {
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+.#/\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

function matchCriterionInText(criterion: string, lowerText: string): {
  status: 'Met' | 'Partial' | 'Missing';
  evidence: string;
} {
  const clean = criterion.trim();
  if (!clean) return { status: 'Missing', evidence: 'Not specified.' };
  const lowerCrit = clean.toLowerCase();

  // Direct phrase match
  if (lowerText.includes(lowerCrit)) {
    return { status: 'Met', evidence: `Explicitly matched "${clean}" in CV text.` };
  }

  // Split into tokens / alternatives (e.g., "API 510 / 570" or "B.E. Mechanical Engineering")
  const tokens = extractMeaningfulKeywords(clean);
  if (tokens.length === 0) {
    return { status: 'Missing', evidence: 'No matching keywords found in CV text.' };
  }

  const matchedTokens = tokens.filter((t) => lowerText.includes(t));
  const ratio = matchedTokens.length / tokens.length;

  if (ratio >= 0.7 || (tokens.length <= 2 && matchedTokens.length >= 1 && matchedTokens.some((t) => t.length >= 4))) {
    return {
      status: 'Met',
      evidence: `Matched key terms (${matchedTokens.slice(0, 4).join(', ')}) in CV.`,
    };
  }
  if (matchedTokens.length >= 1 && ratio >= 0.35) {
    return {
      status: 'Partial',
      evidence: `Partial match (${matchedTokens.slice(0, 3).join(', ')}) found in CV.`,
    };
  }
  return {
    status: 'Missing',
    evidence: `Not clearly stated in CV text.`,
  };
}

function parseNumericYears(val: string): number | null {
  const m = /(\d{1,2})/.exec(val || '');
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function getDefaultRoleRequirements(positionTitle: string, department: string): string[] {
  const combined = `${positionTitle} ${department}`.toLowerCase();
  if (/(recruit|talent|hr|human resource|mobiliz|coordinator|admin)/i.test(combined)) {
    return [
      'End-to-end Recruitment & Sourcing',
      'Interview Coordination & Screening',
      'Visa / Mobilization / Onboarding Compliance',
      'ATS / HRIS / Reporting',
      'Bachelor Degree or Relevant Qualification',
    ];
  }
  if (/(welding|weld|cswip)/i.test(combined)) {
    return [
      'CSWIP 3.1 / AWS CWI Certification',
      'Welding Inspection & WPS/PQR Review',
      'NDT Interpretation (RT/UT/MT/PT)',
      'Oil & Gas / GCC Project Experience',
      'Engineering Degree or Technical Diploma',
    ];
  }
  if (/(ndt|rt|ut|mt|pt|paut|tofd)/i.test(combined)) {
    return [
      'ASNT / ISO 9712 NDT Level II',
      'NDT Testing & Inspection Reporting',
      'Safety & Radiation / QA Compliance',
      'Industrial / Oil & Gas Experience',
    ];
  }
  if (/(coating|painting|bgas|nace|ampp)/i.test(combined)) {
    return [
      'BGAS-CSWIP or NACE / AMPP CIP',
      'Surface Preparation & Coating Inspection',
      'QA/QC Documentation & Reporting',
      'Oil & Gas / GCC Experience',
    ];
  }
  if (/(lifting|rig|crane|leea)/i.test(combined)) {
    return [
      'LEEA Certification',
      'Crane & Lifting Equipment Inspection',
      'Load Testing & Safety Compliance',
      'Oil & Gas / Rig Services Experience',
    ];
  }
  if (/(hse|safety|nebosh|iosh)/i.test(combined)) {
    return [
      'NEBOSH / IOSH / OSHA Certification',
      'HSE Audits & Risk Assessment',
      'Incident Investigation & Permit to Work',
      'Industrial / Construction Site Experience',
    ];
  }
  if (/(inspector|qa|qc|quality|mechanical|electrical|civil|piping|instrument|engineer)/i.test(combined)) {
    return [
      `${positionTitle} Hands-On Experience`,
      'Relevant Technical Certifications / Standards',
      'QA/QC Inspection & Reporting',
      'Engineering Degree or Technical Diploma',
      'GCC / Major Client Project Experience',
    ];
  }
  return [
    `${positionTitle} Experience`,
    'Relevant Technical & Functional Skills',
    'Education Qualification',
    'Industry & Project Alignment',
  ];
}

export function evaluateCvOfflineFallback(params: {
  rawText: string;
  fileName: string;
  criteria: OfflineCriteriaInput;
}): CVEvaluationResult {
  const { rawText, fileName, criteria } = params;
  const safeText = (rawText || '').slice(0, 75_000);
  const lowerText = safeText.toLowerCase();

  const parsedBasics = parseResumeOfflineFallback(safeText, fileName);
  const candidateNameDetected = String(parsedBasics.candidateName || '');
  const totalYearsDetected = String(parsedBasics.totalYearsExperience || '');
  const detectedYearsNum = parseNumericYears(totalYearsDetected);
  const requiredYearsNum = parseNumericYears(criteria.minYearsExperience);
  const detectedCerts = Array.isArray(parsedBasics.certifications)
    ? (parsedBasics.certifications as string[])
    : [];

  // Build must-have checklist
  const mustHaveChecks: MustHaveCheck[] = [];
  if (criteria.hasCustomCriteria) {
    if (criteria.minYearsExperience) {
      let status: 'Met' | 'Partial' | 'Missing' = 'Missing';
      let evidence = 'Total years of experience not clearly stated in CV.';
      if (detectedYearsNum !== null && requiredYearsNum !== null) {
        if (detectedYearsNum >= requiredYearsNum) {
          status = 'Met';
          evidence = `CV indicates ${totalYearsDetected}, meeting the ${criteria.minYearsExperience} requirement.`;
        } else if (detectedYearsNum >= Math.max(1, requiredYearsNum - 2)) {
          status = 'Partial';
          evidence = `CV indicates ${totalYearsDetected}, slightly below ${criteria.minYearsExperience}.`;
        } else {
          status = 'Missing';
          evidence = `CV indicates ${totalYearsDetected}, below ${criteria.minYearsExperience}.`;
        }
      }
      mustHaveChecks.push({
        criterion: `Minimum Experience: ${criteria.minYearsExperience}`,
        status,
        evidence,
      });
    }

    for (const cert of criteria.mustHaveCerts) {
      const m = matchCriterionInText(cert, lowerText);
      mustHaveChecks.push({ criterion: cert, status: m.status, evidence: m.evidence });
    }
    for (const skill of criteria.requiredSkills.slice(0, 6)) {
      const m = matchCriterionInText(skill, lowerText);
      mustHaveChecks.push({ criterion: skill, status: m.status, evidence: m.evidence });
    }
    if (criteria.education) {
      const m = matchCriterionInText(criteria.education, lowerText);
      mustHaveChecks.push({
        criterion: `Education: ${criteria.education}`,
        status: m.status,
        evidence: m.evidence,
      });
    }
    if (criteria.clientApproval) {
      const m = matchCriterionInText(criteria.clientApproval, lowerText);
      mustHaveChecks.push({
        criterion: `Client Approval: ${criteria.clientApproval}`,
        status: m.status,
        evidence: m.evidence,
      });
    }
  } else {
    const defaults = getDefaultRoleRequirements(criteria.positionTitle, criteria.department);
    for (const req of defaults) {
      const m = matchCriterionInText(req, lowerText);
      mustHaveChecks.push({ criterion: req, status: m.status, evidence: m.evidence });
    }
  }

  // Category scores
  const titleTokens = extractMeaningfulKeywords(criteria.positionTitle);
  const matchedTitleTokens = titleTokens.filter((t) => lowerText.includes(t));
  const titleMatchRatio = titleTokens.length > 0 ? matchedTitleTokens.length / titleTokens.length : 0.5;

  let experienceScore = 52;
  if (detectedYearsNum !== null && requiredYearsNum !== null) {
    const ratio = detectedYearsNum / Math.max(1, requiredYearsNum);
    experienceScore = ratio >= 1 ? Math.min(95, 80 + Math.min(15, (detectedYearsNum - requiredYearsNum) * 3)) : Math.round(40 + ratio * 40);
  } else if (detectedYearsNum !== null) {
    experienceScore = Math.min(92, 55 + Math.min(35, detectedYearsNum * 4));
  }
  experienceScore = Math.min(98, Math.max(25, Math.round(experienceScore * 0.75 + titleMatchRatio * 25)));

  let certificationsScore = 60;
  if (criteria.mustHaveCerts.length > 0) {
    const certHits = criteria.mustHaveCerts.reduce((acc, c) => {
      const m = matchCriterionInText(c, lowerText);
      return acc + (m.status === 'Met' ? 1 : m.status === 'Partial' ? 0.5 : 0);
    }, 0);
    certificationsScore = Math.round((certHits / criteria.mustHaveCerts.length) * 90 + 8);
  } else if (detectedCerts.length > 0) {
    certificationsScore = Math.min(92, 62 + detectedCerts.length * 8);
  } else if (/(recruit|hr|admin|coordinator|sales|finance)/i.test(criteria.positionTitle)) {
    certificationsScore = 72; // Roles without mandatory statutory licenses
  }

  const skillPool =
    criteria.requiredSkills.length > 0
      ? criteria.requiredSkills
      : extractMeaningfulKeywords(`${criteria.positionTitle} ${criteria.jobDescription}`).slice(0, 12);
  let technicalSkillsScore = 60;
  if (skillPool.length > 0) {
    const hits = skillPool.reduce((acc, s) => {
      const m = matchCriterionInText(s, lowerText);
      return acc + (m.status === 'Met' ? 1 : m.status === 'Partial' ? 0.5 : 0);
    }, 0);
    technicalSkillsScore = Math.min(96, Math.max(25, Math.round((hits / skillPool.length) * 85 + 12)));
  }

  const hasDegree = /\b(bachelor|b\.?\s?e\.?|b\.?\s?tech|b\.?\s?sc|master|m\.?\s?sc|mba|engineering)\b/i.test(safeText);
  const hasDiploma = /\b(diploma|associate|technical institute)\b/i.test(safeText);
  let educationScore = hasDegree ? 85 : hasDiploma ? 70 : 50;
  if (criteria.education) {
    const eduMatch = matchCriterionInText(criteria.education, lowerText);
    educationScore = eduMatch.status === 'Met' ? 92 : eduMatch.status === 'Partial' ? 72 : Math.min(educationScore, 55);
  }

  const hasGccOrMajorClient =
    /\b(saudi|ksa|aramco|sabic|ma['’]?aden|adnoc|qatarenergy|qatar|uae|dubai|abu dhabi|oman|bahrain|kuwait|gcc|oil\s*&\s*gas|petrochemical|epc)\b/i.test(
      safeText
    );
  let clientRelevanceScore = hasGccOrMajorClient ? 84 : 58;
  if (criteria.clientApproval) {
    const caMatch = matchCriterionInText(criteria.clientApproval, lowerText);
    clientRelevanceScore = caMatch.status === 'Met' ? 92 : caMatch.status === 'Partial' ? 74 : 50;
  }

  const certWeight = criteria.mustHaveCerts.length > 0 ? 0.25 : 0.12;
  const expWeight = criteria.mustHaveCerts.length > 0 ? 0.3 : 0.35;
  const techWeight = criteria.mustHaveCerts.length > 0 ? 0.22 : 0.25;
  const clientWeight = criteria.mustHaveCerts.length > 0 ? 0.13 : 0.18;
  const eduWeight = 0.1;

  const overallScore = Math.min(
    98,
    Math.max(
      15,
      Math.round(
        experienceScore * expWeight +
          certificationsScore * certWeight +
          technicalSkillsScore * techWeight +
          clientRelevanceScore * clientWeight +
          educationScore * eduWeight
      )
    )
  );

  const fitTier: FitTier =
    overallScore >= 82
      ? 'Strong Match'
      : overallScore >= 65
        ? 'Good Match'
        : overallScore >= 45
          ? 'Partial Match'
          : 'Weak Match';

  const recommendation: FitRecommendation =
    overallScore >= 65 ? 'Shortlist' : overallScore >= 45 ? 'Review' : 'Hold';

  const strengths: string[] = [];
  if (totalYearsDetected) strengths.push(`Demonstrates ${totalYearsDetected} of work experience.`);
  if (detectedCerts.length > 0) strengths.push(`Key credentials noted: ${detectedCerts.slice(0, 4).join(', ')}.`);
  if (hasGccOrMajorClient) strengths.push('Relevant GCC / regional or major industrial project alignment.');
  const metChecks = mustHaveChecks.filter((c) => c.status === 'Met');
  if (metChecks.length > 0) {
    strengths.push(`Meets ${metChecks.length} of ${mustHaveChecks.length} evaluated role criteria.`);
  }
  if (strengths.length === 0) {
    strengths.push('Resume text successfully scanned against target role criteria.');
  }

  const gaps = mustHaveChecks
    .filter((c) => c.status === 'Missing')
    .slice(0, 4)
    .map((c) => `${c.criterion} is not clearly documented in the CV.`);
  if (gaps.length === 0) {
    gaps.push('Verify exact project scope, notice period, and original certificates during interview.');
  }

  const interviewQuestions = [
    `Can you walk us through your most relevant recent project as a ${criteria.positionTitle}?`,
    gaps[0] && !gaps[0].startsWith('Verify exact')
      ? `Your CV did not clearly mention "${mustHaveChecks.find((c) => c.status === 'Missing')?.criterion || 'key criteria'}" — what hands-on experience do you have with it?`
      : 'What codes, standards, or compliance procedures did you directly manage in your latest role?',
    'What is your current mobilization readiness, notice period, and location availability?',
  ];

  const certPagesDetected =
    /\b(certificate of employment|to whom it may concern|this is to certify|experience certificate|degree certificate|bachelor of|diploma certificate)\b/i.test(
      safeText
    );

  const certificateVerification: CertificateVerificationSummary = {
    certificatesDetectedInFile: certPagesDetected,
    certificatePagesDetected: certPagesDetected
      ? 'Supporting certificate/letter wording detected in file text'
      : 'No certificates or training attached',
    verifiedCount: 0,
    mismatchCount: 0,
    missingCount: detectedCerts.length,
    verdict: certPagesDetected
      ? 'Evaluated using built-in offline engine — supporting certificate wording detected; manually verify exact dates and signatures on attached pages.'
      : 'No experience, education, or training certificates attached with this CV.',
    employmentChecks: [],
    missingCertificates: detectedCerts.slice(0, 6),
  };

  const summary = `${candidateNameDetected || 'Candidate'} scored ${overallScore}/100 (${fitTier}) for ${criteria.positionTitle} based on built-in offline criteria matching${
    totalYearsDetected ? ` (${totalYearsDetected} detected)` : ''
  }. Met ${metChecks.length}/${mustHaveChecks.length} key checks.`;

  return {
    overallScore,
    fitTier,
    recommendation,
    evaluatedPosition: criteria.positionTitle,
    usedCriteriaTitle: criteria.hasCustomCriteria
      ? `${criteria.positionTitle} (Saved Criteria · Offline Backup)`
      : `${criteria.positionTitle} (Industry Standard · Offline Backup)`,
    usedCriteriaMode: criteria.hasCustomCriteria ? 'custom' : 'industry_standard',
    candidateNameDetected,
    totalYearsDetected,
    summary,
    categoryScores: {
      experience: experienceScore,
      certifications: certificationsScore,
      technicalSkills: technicalSkillsScore,
      education: educationScore,
      clientRelevance: clientRelevanceScore,
    },
    mustHaveChecks,
    strengths: strengths.slice(0, 5),
    gaps: gaps.slice(0, 5),
    interviewQuestions,
    certificateVerification,
    fileName,
    evaluatedAt: new Date().toISOString(),
  };
}
