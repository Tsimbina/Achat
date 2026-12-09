import {
  buildRawMimeEmail,
  parseGmailMessagePayload,
  type GmailApiMessage,
  type ParsedGmailMessage,
} from '../domain/gmailFormat';
import {
  clearCachedGmailAccessToken,
  getCachedGmailAccessToken,
} from './firebaseClient';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailAuthRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GmailAuthRequiredError';
  }
}

function requireGmailToken(): string {
  const token = getCachedGmailAccessToken();
  if (!token) {
    throw new GmailAuthRequiredError(
      'Veuillez vous connecter avec Google pour envoyer et consulter vos e-mails Gmail.'
    );
  }
  return token;
}

async function gmailFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = requireGmailToken();
  const res = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    clearCachedGmailAccessToken();
    throw new GmailAuthRequiredError(
      'La session Gmail a expiré. Reconnectez-vous avec Google pour continuer.'
    );
  }

  const rawText = await res.text();
  type GmailErrorPayload = { error?: { message?: string; status?: string; code?: number } };
  let parsed: GmailErrorPayload | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as GmailErrorPayload;
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    if (res.status === 403) {
      throw new Error(
        'Accès Gmail refusé. Vérifiez que les autorisations d’envoi et de lecture ont bien été accordées lors de la connexion Google.'
      );
    }
    if (res.status === 429) {
      throw new Error('Limite d’appels Gmail atteinte momentanément. Réessayez dans quelques instants.');
    }
    const detail = parsed?.error?.message;
    throw new Error(detail ? `Erreur Gmail : ${detail}` : `Erreur Gmail (HTTP ${res.status}).`);
  }

  return (parsed ?? {}) as T;
}

export async function getGmailProfileEmail(): Promise<string | null> {
  const data = await gmailFetch<{ emailAddress?: string }>('/profile');
  return data.emailAddress || null;
}

export async function listGmailMessages(options?: {
  folder?: 'INBOX' | 'SENT';
  query?: string;
  maxResults?: number;
}): Promise<ParsedGmailMessage[]> {
  const folder = options?.folder || 'INBOX';
  const maxResults = Math.min(Math.max(options?.maxResults || 12, 1), 25);
  const params = new URLSearchParams({
    maxResults: String(maxResults),
    labelIds: folder,
  });
  if (options?.query?.trim()) {
    params.set('q', options.query.trim());
  }

  const listData = await gmailFetch<{ messages?: { id: string; threadId?: string }[] }>(
    `/messages?${params.toString()}`
  );
  const refs = listData.messages || [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.map((ref) => gmailFetch<GmailApiMessage>(`/messages/${encodeURIComponent(ref.id)}?format=full`))
  );

  return details
    .map(parseGmailMessagePayload)
    .sort((a, b) => b.internalDateMs - a.internalDateMs);
}

export async function sendGmailMessage(params: {
  to: string;
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
}): Promise<{ id: string; threadId: string }> {
  const raw = buildRawMimeEmail({
    to: params.to,
    subject: params.subject,
    body: params.body,
    inReplyTo: params.inReplyTo,
  });

  const payload: { raw: string; threadId?: string } = { raw };
  if (params.threadId) {
    payload.threadId = params.threadId;
  }

  const sent = await gmailFetch<{ id?: string; threadId?: string }>('/messages/send', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  return {
    id: sent.id || '',
    threadId: sent.threadId || params.threadId || '',
  };
}
