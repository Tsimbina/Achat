export interface GmailHeader {
  name?: string;
  value?: string;
}

export interface GmailPayloadPart {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: {
    size?: number;
    data?: string;
  };
  parts?: GmailPayloadPart[];
}

export interface GmailApiMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPayloadPart;
}

export interface ParsedGmailMessage {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  internalDateMs: number;
  snippet: string;
  body: string;
  messageIdHeader: string;
  labelIds: string[];
  isUnread: boolean;
}

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

export function isValidEmailAddress(email: string): boolean {
  const cleaned = sanitizeHeaderValue(email);
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(cleaned);
}

export function extractEmailAddress(headerValue: string): string {
  const cleaned = sanitizeHeaderValue(headerValue);
  const bracketMatch = cleaned.match(/<([^<>@\s]+@[^<>@\s]+\.[^<>@\s]+)>/);
  if (bracketMatch) {
    return bracketMatch[1];
  }
  const plainMatch = cleaned.match(/([^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,})/);
  return plainMatch ? plainMatch[1] : '';
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64UrlUtf8(base64Url: string): string {
  if (!base64Url) return '';
  let normalized = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  while (normalized.length % 4 !== 0) {
    normalized += '=';
  }
  const bytes = base64ToBytes(normalized);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function encodeRfc2047Subject(subject: string): string {
  const safe = sanitizeHeaderValue(subject);
  if (!safe) return '(Sans objet)';
  // Use RFC 2047 UTF-8 Base64 encoding whenever non-ASCII characters appear
  if (/^[\x20-\x7E]*$/.test(safe)) {
    return safe;
  }
  const bytes = new TextEncoder().encode(safe);
  const b64 = bytesToBase64(bytes);
  return `=?UTF-8?B?${b64}?=`;
}

export function buildRawMimeEmail(params: {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
}): string {
  const cleanTo = sanitizeHeaderValue(params.to);
  if (!isValidEmailAddress(cleanTo)) {
    throw new Error('Adresse e-mail du destinataire invalide.');
  }
  const cleanSubject = sanitizeHeaderValue(params.subject);
  if (!cleanSubject) {
    throw new Error('L’objet de l’e-mail est obligatoire.');
  }
  const normalizedBody = params.body.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalizedBody) {
    throw new Error('Le corps du message est obligatoire.');
  }

  const headers: string[] = [
    `To: ${cleanTo}`,
    `Subject: ${encodeRfc2047Subject(cleanSubject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
  ];

  if (params.inReplyTo) {
    const safeReply = sanitizeHeaderValue(params.inReplyTo);
    if (safeReply) {
      headers.push(`In-Reply-To: ${safeReply}`);
      headers.push(`References: ${safeReply}`);
    }
  }

  const encodedBodyB64 = bytesToBase64(new TextEncoder().encode(normalizedBody));
  const mimeMessage = `${headers.join('\r\n')}\r\n\r\n${encodedBodyB64}`;
  return encodeBase64UrlUtf8(mimeMessage);
}

export function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function getHeader(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const lower = name.toLowerCase();
  const found = headers.find((h) => h.name?.toLowerCase() === lower);
  return found?.value?.trim() || '';
}

function extractBodyFromParts(part?: GmailPayloadPart): { plain: string; html: string } {
  if (!part) return { plain: '', html: '' };
  const mime = (part.mimeType || '').toLowerCase();
  const rawData = part.body?.data;

  let plain = '';
  let html = '';

  if (mime === 'text/plain' && rawData) {
    plain = decodeBase64UrlUtf8(rawData);
  } else if (mime === 'text/html' && rawData) {
    html = decodeBase64UrlUtf8(rawData);
  }

  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      const res = extractBodyFromParts(child);
      if (!plain && res.plain) plain = res.plain;
      if (!html && res.html) html = res.html;
    }
  }

  return { plain, html };
}

export function parseGmailMessagePayload(msg: GmailApiMessage): ParsedGmailMessage {
  const headers = msg.payload?.headers;
  const extracted = extractBodyFromParts(msg.payload);
  const body =
    extracted.plain.trim() ||
    (extracted.html ? stripHtmlToPlainText(extracted.html) : '') ||
    msg.snippet ||
    '';
  const labelIds = Array.isArray(msg.labelIds) ? msg.labelIds : [];

  return {
    id: msg.id,
    threadId: msg.threadId || msg.id,
    from: getHeader(headers, 'From') || 'Expéditeur inconnu',
    to: getHeader(headers, 'To') || '',
    subject: getHeader(headers, 'Subject') || '(Sans objet)',
    date: getHeader(headers, 'Date') || '',
    internalDateMs: Number(msg.internalDate || 0) || 0,
    snippet: msg.snippet || '',
    body,
    messageIdHeader: getHeader(headers, 'Message-ID') || getHeader(headers, 'Message-Id') || '',
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
  };
}
