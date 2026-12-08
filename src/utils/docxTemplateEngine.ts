import JSZip from 'jszip';
import type { SampleColumnDef } from '../types/mobilization';

const PLACEHOLDER_REGEX = /\{\{\s*([^{}\n\r\t]{1,60}?)\s*\}\}|\{\s*([^{}\n\r\t]{1,60}?)\s*\}/g;

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function getParagraphTextNodes(p: Element): Element[] {
  const allT = Array.from(p.getElementsByTagNameNS('*', 't'));
  return allT.filter((t) => {
    let parent = t.parentElement;
    while (parent && parent !== p) {
      if (parent.localName === 'p') {
        return false; // belongs to a nested paragraph
      }
      parent = parent.parentElement;
    }
    return true;
  });
}

function isTargetWordXmlPath(filePath: string): boolean {
  return /^word\/(document|header\d+|footer\d+)\.xml$/i.test(filePath);
}

export async function inspectDocxPlaceholders(buffer: ArrayBuffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(buffer);
  const found: string[] = [];
  const seen = new Set<string>();
  const parser = new DOMParser();

  const xmlPaths = Object.keys(zip.files).filter(
    (name) => !zip.files[name].dir && isTargetWordXmlPath(name)
  );

  for (const xmlPath of xmlPaths) {
    const xmlStr = await zip.files[xmlPath].async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p'));

    for (const p of paragraphs) {
      const tNodes = getParagraphTextNodes(p);
      if (tNodes.length === 0) continue;
      const fullText = tNodes.map((n) => n.textContent ?? '').join('');
      if (!fullText.includes('{')) continue;

      PLACEHOLDER_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = PLACEHOLDER_REGEX.exec(fullText)) !== null) {
        const key = (match[1] ?? match[2] ?? '').trim();
        if (key && !seen.has(key.toLowerCase())) {
          seen.add(key.toLowerCase());
          found.push(key);
        }
      }
    }
  }

  return found;
}

export async function populateDocxBuffer(
  buffer: ArrayBuffer,
  valuesByLowerKey: Record<string, string>
): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  const xmlPaths = Object.keys(zip.files).filter(
    (name) => !zip.files[name].dir && isTargetWordXmlPath(name)
  );

  for (const xmlPath of xmlPaths) {
    const xmlStr = await zip.files[xmlPath].async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p'));
    let modified = false;

    for (const p of paragraphs) {
      const tNodes = getParagraphTextNodes(p);
      if (tNodes.length === 0) continue;

      const segments = tNodes.map((node) => ({
        node,
        text: node.textContent ?? '',
        start: 0,
        end: 0,
      }));

      let cursor = 0;
      for (const seg of segments) {
        seg.start = cursor;
        cursor += seg.text.length;
        seg.end = cursor;
      }

      const fullText = segments.map((s) => s.text).join('');
      if (!fullText.includes('{')) continue;

      const matches: Array<{ start: number; end: number; replacement: string }> = [];
      PLACEHOLDER_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = PLACEHOLDER_REGEX.exec(fullText)) !== null) {
        const key = (match[1] ?? match[2] ?? '').trim().toLowerCase();
        if (key && Object.prototype.hasOwnProperty.call(valuesByLowerKey, key)) {
          matches.push({
            start: match.index,
            end: match.index + match[0].length,
            replacement: valuesByLowerKey[key],
          });
        }
      }

      if (matches.length === 0) continue;
      modified = true;

      // Apply replacements from end to start so earlier offsets remain accurate
      for (let mIdx = matches.length - 1; mIdx >= 0; mIdx--) {
        const { start: matchStart, end: matchEnd, replacement } = matches[mIdx];
        let isFirstOverlapping = true;

        for (const seg of segments) {
          if (seg.end <= matchStart || seg.start >= matchEnd) {
            continue;
          }
          if (isFirstOverlapping) {
            isFirstOverlapping = false;
            const prefix = seg.text.slice(0, Math.max(0, matchStart - seg.start));
            const suffix = matchEnd < seg.end ? seg.text.slice(matchEnd - seg.start) : '';
            seg.text = prefix + replacement + suffix;
          } else {
            if (matchEnd >= seg.end) {
              seg.text = '';
            } else {
              seg.text = seg.text.slice(matchEnd - seg.start);
            }
          }
          seg.node.textContent = seg.text;
          if (seg.text.startsWith(' ') || seg.text.endsWith(' ')) {
            seg.node.setAttribute('xml:space', 'preserve');
          }
        }
      }
    }

    if (modified) {
      zip.file(xmlPath, serializer.serializeToString(doc));
    }
  }

  return zip.generateAsync({ type: 'arraybuffer' });
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const ALIAS_GROUPS: string[][] = [
  ['name', 'candidate', 'candidatename', 'employee', 'employeename', 'fullname', 'empname', 'applicant', 'worker'],
  ['department', 'dept', 'division', 'section'],
  ['number', 'id', 'empid', 'idno', 'badgeno', 'badge', 'salt', 'saltno', 'saltnumber', 'contact', 'contactno', 'contactnumber', 'phone', 'mobile', 'mobileno'],
  ['email', 'emailaddress', 'companyemail', 'mail'],
  ['date', 'joiningdate', 'doj', 'startdate'],
  ['position', 'jobtitle', 'role', 'designation'],
  ['nationality', 'country', 'citizenship'],
  ['passport', 'passportno', 'passportnumber'],
];

export function findAutoMatchingColumn(
  placeholder: string,
  columns: SampleColumnDef[]
): SampleColumnDef | undefined {
  const lower = placeholder.trim().toLowerCase();
  const exact = columns.find((c) => c.label.trim().toLowerCase() === lower);
  if (exact) return exact;

  const norm = normalizeToken(placeholder);
  if (!norm) return undefined;

  const normMatch = columns.find((c) => normalizeToken(c.label) === norm);
  if (normMatch) return normMatch;

  for (const group of ALIAS_GROUPS) {
    if (group.includes(norm)) {
      const aliasMatch = columns.find((c) => group.includes(normalizeToken(c.label)));
      if (aliasMatch) return aliasMatch;
    }
  }

  return columns.find((c) => {
    const cNorm = normalizeToken(c.label);
    return cNorm.length >= 3 && (norm.includes(cNorm) || cNorm.includes(norm));
  });
}

export function replacePlaceholdersInText(
  text: string,
  valuesByLowerKey: Record<string, string>
): string {
  return text.replace(PLACEHOLDER_REGEX, (full, g1, g2) => {
    const key = String(g1 ?? g2 ?? '').trim().toLowerCase();
    if (key && Object.prototype.hasOwnProperty.call(valuesByLowerKey, key)) {
      return valuesByLowerKey[key];
    }
    return full;
  });
}
