import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRawMimeEmail,
  decodeBase64UrlUtf8,
  encodeBase64UrlUtf8,
  encodeRfc2047Subject,
  extractEmailAddress,
  isValidEmailAddress,
  parseGmailMessagePayload,
  sanitizeHeaderValue,
  stripHtmlToPlainText,
} from './gmailFormat';

test('UTF-8 base64url round-trip preserves French accents and symbols', () => {
  const text = 'Bonjour Société Alpha — Pro-forma n° 12 : 450 000 Ar (TVA incluse) €';
  const encoded = encodeBase64UrlUtf8(text);
  assert.equal(encoded.includes('+'), false);
  assert.equal(encoded.includes('/'), false);
  assert.equal(encoded.includes('='), false);
  assert.equal(decodeBase64UrlUtf8(encoded), text);
});

test('sanitizeHeaderValue strips CRLF injection attempts', () => {
  const dirty = 'fournisseur@example.mg\r\nBcc: attacker@evil.com\nX-Test: 1';
  assert.equal(sanitizeHeaderValue(dirty), 'fournisseur@example.mg Bcc: attacker@evil.com X-Test: 1');
});

test('isValidEmailAddress & extractEmailAddress handle standard and display-name formats', () => {
  assert.equal(isValidEmailAddress('contact@alpha.mg'), true);
  assert.equal(isValidEmailAddress('pas-un-email'), false);
  assert.equal(extractEmailAddress('Alpha Equipements <ventes@alpha.mg>'), 'ventes@alpha.mg');
  assert.equal(extractEmailAddress('simple@domaine.com'), 'simple@domaine.com');
});

test('encodeRfc2047Subject keeps ASCII plain and encodes UTF-8 accents', () => {
  assert.equal(encodeRfc2047Subject('BC-2026-00001'), 'BC-2026-00001');
  const encoded = encodeRfc2047Subject('Demande de pro-forma · Réapprovisionnement');
  assert.ok(encoded.startsWith('=?UTF-8?B?'));
  assert.ok(encoded.endsWith('?='));
});

test('buildRawMimeEmail produces valid base64url MIME payload with To, Subject, and Body', () => {
  const raw = buildRawMimeEmail({
    to: 'fournisseur@alpha.mg',
    subject: 'Bon de commande BC-2026-00001 — Confirmation',
    body: 'Bonjour,\nVeuillez trouver notre commande confirmée.\nCordialement.',
    inReplyTo: '<abc@mail.gmail.com>',
  });
  const decoded = decodeBase64UrlUtf8(raw);
  assert.ok(decoded.includes('To: fournisseur@alpha.mg\r\n'));
  assert.ok(decoded.includes('Subject: =?UTF-8?B?'));
  assert.ok(decoded.includes('In-Reply-To: <abc@mail.gmail.com>\r\n'));
  assert.ok(decoded.includes('Content-Type: text/plain; charset="UTF-8"'));
});

test('parseGmailMessagePayload extracts plain text or strips HTML fallback safely', () => {
  const htmlBody = '<div><p>Bonjour,</p><p>Voici notre <b>pro-forma</b> &amp; devis.</p><script>alert(1)</script></div>';
  assert.equal(stripHtmlToPlainText(htmlBody), 'Bonjour,\nVoici notre pro-forma & devis.');

  const parsed = parseGmailMessagePayload({
    id: 'msg-1',
    threadId: 'thr-1',
    labelIds: ['INBOX', 'UNREAD'],
    snippet: 'Voici notre pro-forma...',
    internalDate: '1765200000000',
    payload: {
      mimeType: 'multipart/alternative',
      headers: [
        { name: 'From', value: 'Beta Fournitures <devis@beta.mg>' },
        { name: 'To', value: 'achats@approflow.mg' },
        { name: 'Subject', value: 'Devis PF-2026-001' },
        { name: 'Date', value: 'Tue, 08 Dec 2026 10:00:00 +0300' },
      ],
      parts: [
        {
          mimeType: 'text/html',
          body: { data: encodeBase64UrlUtf8(htmlBody) },
        },
      ],
    },
  });

  assert.equal(parsed.from, 'Beta Fournitures <devis@beta.mg>');
  assert.equal(parsed.subject, 'Devis PF-2026-001');
  assert.equal(parsed.isUnread, true);
  assert.equal(parsed.body, 'Bonjour,\nVoici notre pro-forma & devis.');
});
