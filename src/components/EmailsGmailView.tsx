import React, { useCallback, useEffect, useState } from 'react';
import {
  Inbox,
  Send,
  PenSquare,
  RefreshCw,
  Search,
  Reply,
  Sparkles,
  LogOut,
  MailOpen,
  Mail,
} from 'lucide-react';
import { ProcurementState, Utilisateur } from '../domain/types';
import { formatAr, marquerBcEnvoye } from '../domain/engine';
import {
  extractEmailAddress,
  isValidEmailAddress,
  type ParsedGmailMessage,
} from '../domain/gmailFormat';
import {
  clearCachedGmailAccessToken,
  getCachedGmailAccessToken,
  signInWithGoogleForGmail,
  subscribeGmailTokenChange,
} from '../services/firebaseClient';
import {
  getGmailProfileEmail,
  GmailAuthRequiredError,
  listGmailMessages,
  sendGmailMessage,
} from '../services/gmailClient';
import { postIaJson } from '../services/iaClient';
import { GoogleSignInButton } from './GoogleSignInButton';
import { EmailConfirmModal } from './EmailConfirmModal';

export interface EmailComposePrefill {
  to?: string;
  subject?: string;
  body?: string;
  bcId?: string;
}

interface EmailsGmailViewProps {
  state: ProcurementState;
  currentUser: Utilisateur;
  prefill?: EmailComposePrefill | null;
  onClearPrefill?: () => void;
  onStateChange: (next: ProcurementState, toast?: string) => void;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}

function formatGmailDate(internalDateMs: number, fallbackDate: string): string {
  if (!internalDateMs) return fallbackDate || '—';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(internalDateMs));
  } catch {
    return fallbackDate || '—';
  }
}

export const EmailsGmailView: React.FC<EmailsGmailViewProps> = ({
  state,
  currentUser,
  prefill,
  onClearPrefill,
  onStateChange,
  onToast,
  onError,
}) => {
  const [gmailToken, setGmailToken] = useState<string | null>(() => getCachedGmailAccessToken());
  const [profileEmail, setProfileEmail] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [activeTab, setActiveTab] = useState<'inbox' | 'sent' | 'compose'>(() =>
    prefill ? 'compose' : 'inbox'
  );
  const [messages, setMessages] = useState<ParsedGmailMessage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Compose state
  const [selectedSupplierId, setSelectedSupplierId] = useState(state.fournisseurs[0]?.id || '');
  const [selectedBcId, setSelectedBcId] = useState(state.bonsCommande[0]?.id || '');
  const [composeTo, setComposeTo] = useState(
    prefill?.to || state.fournisseurs[0]?.email || ''
  );
  const [composeSubject, setComposeSubject] = useState(prefill?.subject || '');
  const [composeBody, setComposeBody] = useState(prefill?.body || '');
  const [replyThreadId, setReplyThreadId] = useState<string | undefined>(undefined);
  const [replyInReplyTo, setReplyInReplyTo] = useState<string | undefined>(undefined);
  const [linkedBcId, setLinkedBcId] = useState<string | undefined>(prefill?.bcId);
  const [aiDraftLoading, setAiDraftLoading] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    return subscribeGmailTokenChange((token) => {
      setGmailToken(token);
      if (!token) {
        setProfileEmail(null);
        setMessages([]);
        setSelectedId(null);
      }
    });
  }, []);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.to) setComposeTo(prefill.to);
    if (prefill.subject) setComposeSubject(prefill.subject);
    if (prefill.body) setComposeBody(prefill.body);
    setLinkedBcId(prefill.bcId);
    setReplyThreadId(undefined);
    setReplyInReplyTo(undefined);
    setActiveTab('compose');
    onClearPrefill?.();
  }, [prefill, onClearPrefill]);

  const loadMailbox = useCallback(
    async (folder: 'INBOX' | 'SENT', queryText: string) => {
      if (!getCachedGmailAccessToken()) return;
      setLoadingList(true);
      try {
        const [emailAddr, msgs] = await Promise.all([
          getGmailProfileEmail().catch(() => null),
          listGmailMessages({ folder, query: queryText, maxResults: 15 }),
        ]);
        if (emailAddr) setProfileEmail(emailAddr);
        setMessages(msgs);
        setSelectedId((prev) => (prev && msgs.some((m) => m.id === prev) ? prev : msgs[0]?.id || null));
      } catch (err) {
        if (err instanceof GmailAuthRequiredError) {
          onError(err.message);
        } else {
          onError(err instanceof Error ? err.message : 'Impossible de charger les messages Gmail.');
        }
      } finally {
        setLoadingList(false);
      }
    },
    [onError]
  );

  useEffect(() => {
    if (!gmailToken) return;
    if (activeTab === 'inbox' || activeTab === 'sent') {
      loadMailbox(activeTab === 'sent' ? 'SENT' : 'INBOX', searchQuery);
    } else if (!profileEmail) {
      getGmailProfileEmail()
        .then((emailAddr) => {
          if (emailAddr) setProfileEmail(emailAddr);
        })
        .catch(() => {
          // Ignoré si le jeton n'est plus actif
        });
    }
  }, [gmailToken, activeTab, loadMailbox, searchQuery, profileEmail]);

  const handleConnectGoogle = async () => {
    setConnecting(true);
    try {
      const { user } = await signInWithGoogleForGmail();
      setProfileEmail(user.email || null);
      onToast('Compte Gmail connecté pour l’envoi et la réception d’e-mails.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Échec de connexion Google Gmail.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectGmail = () => {
    clearCachedGmailAccessToken();
    onToast('Session Gmail déconnectée.');
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!gmailToken) return;
    loadMailbox(activeTab === 'sent' ? 'SENT' : 'INBOX', searchQuery);
  };

  const handleStartReply = (msg: ParsedGmailMessage) => {
    const replyToAddr = extractEmailAddress(msg.from);
    setComposeTo(replyToAddr || '');
    const cleanSubject = msg.subject.replace(/^Re:\s*/i, '');
    setComposeSubject(`Re: ${cleanSubject}`);
    setComposeBody(`\n\n--- Message précédent (${msg.from}) ---\n${msg.body}`);
    setReplyThreadId(msg.threadId);
    setReplyInReplyTo(msg.messageIdHeader || undefined);
    setLinkedBcId(undefined);
    setActiveTab('compose');
  };

  const handleGenerateAiDraft = async () => {
    const frn = state.fournisseurs.find((f) => f.id === selectedSupplierId);
    const bc = state.bonsCommande.find((b) => b.id === selectedBcId);
    setAiDraftLoading(true);
    try {
      const lignes = bc
        ? bc.lignes.map((l) => {
            const art = state.articles.find((a) => a.sku === l.sku);
            return { sku: l.sku, libelle: art?.libelle || l.sku, quantite: l.quantiteCommandee };
          })
        : state.articles.slice(0, 2).map((a) => ({ sku: a.sku, libelle: a.libelle, quantite: 10 }));

      const data = await postIaJson<{ objet: string; corps: string }>('/api/ia/email-draft', {
        documentType: bc ? 'Bon de commande' : 'Demande de pro-forma / Relance fournisseur',
        numero: bc?.numero || 'PF-2026',
        fournisseurNom: frn?.raisonSociale || 'Fournisseur',
        lignes,
      });

      if (frn?.email && !composeTo.trim()) {
        setComposeTo(frn.email);
      }
      setComposeSubject(data.objet);
      setComposeBody(data.corps);
      if (bc) setLinkedBcId(bc.id);
      onToast('Brouillon rédigé par l’IA. Vérifiez avant envoi.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la rédaction IA.');
    } finally {
      setAiDraftLoading(false);
    }
  };

  const handleRequestSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!gmailToken) {
      onError('Connectez votre compte Google ci-dessus avant d’envoyer un e-mail.');
      return;
    }
    if (!isValidEmailAddress(composeTo)) {
      onError('Veuillez saisir une adresse e-mail de destinataire valide.');
      return;
    }
    if (!composeSubject.trim()) {
      onError('Veuillez saisir un objet pour l’e-mail.');
      return;
    }
    if (!composeBody.trim()) {
      onError('Veuillez saisir le contenu du message.');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSend = async () => {
    setSending(true);
    try {
      await sendGmailMessage({
        to: composeTo.trim(),
        subject: composeSubject.trim(),
        body: composeBody.trim(),
        threadId: replyThreadId,
        inReplyTo: replyInReplyTo,
      });

      if (linkedBcId) {
        const bc = state.bonsCommande.find((b) => b.id === linkedBcId);
        if (bc && !bc.envoyeLe && ['APPROUVE', 'PARTIELLEMENT_RECU'].includes(bc.statut)) {
          try {
            const res = marquerBcEnvoye(state, { bcId: bc.id, utilisateurId: currentUser.id });
            onStateChange(res.state, `E-mail envoyé via Gmail et ${bc.numero} tracé comme envoyé.`);
          } catch {
            onToast(`E-mail envoyé à ${composeTo.trim()} via Gmail.`);
          }
        } else {
          onToast(`E-mail envoyé à ${composeTo.trim()} via Gmail.`);
        }
      } else {
        onToast(`E-mail envoyé à ${composeTo.trim()} via Gmail.`);
      }

      setConfirmOpen(false);
      setComposeSubject('');
      setComposeBody('');
      setReplyThreadId(undefined);
      setReplyInReplyTo(undefined);
      setLinkedBcId(undefined);
      setActiveTab('sent');
    } catch (err) {
      setConfirmOpen(false);
      onError(err instanceof Error ? err.message : 'Échec de l’envoi via Gmail.');
    } finally {
      setSending(false);
    }
  };

  const selectedMsg = messages.find((m) => m.id === selectedId) || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Messagerie Gmail</h1>
          <p className="text-sm text-slate-600 mt-1">
            Envoyez vos commandes et relances fournisseurs et consultez vos e-mails reçus en direct
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setActiveTab('inbox')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              activeTab === 'inbox' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Boîte de réception</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sent')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              activeTab === 'sent' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Messages envoyés</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('compose')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              activeTab === 'compose' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <PenSquare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Nouvel e-mail</span>
          </button>
        </div>
      </div>

      {/* Bannière d'état de connexion Gmail */}
      {!gmailToken ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Connexion requise pour accéder à votre boîte Gmail
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Connectez votre compte Google afin de lire les e-mails reçus et d’envoyer vos messages directement depuis ApproFlow.
            </p>
          </div>
          <GoogleSignInButton
            onClick={handleConnectGoogle}
            loading={connecting}
            className="shrink-0"
          />
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" aria-hidden="true" />
            <span>
              Boîte Gmail connectée :{' '}
              <strong className="font-mono text-slate-900">{profileEmail || 'Compte Google'}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            {activeTab !== 'compose' && (
              <button
                type="button"
                onClick={() => loadMailbox(activeTab === 'sent' ? 'SENT' : 'INBOX', searchQuery)}
                disabled={loadingList}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Actualiser</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDisconnectGmail}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-300 rounded-lg"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Déconnecter Gmail</span>
            </button>
          </div>
        </div>
      )}

      {/* Boîte de réception ou Messages envoyés */}
      {activeTab !== 'compose' && (
        <div className="space-y-4">
          {gmailToken && (
            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label="Rechercher dans Gmail"
                  placeholder="Rechercher par expéditeur, objet ou mot-clé..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={loadingList}
                className="px-4 py-2 text-sm font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg disabled:opacity-60"
              >
                Rechercher
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Liste des messages */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  {activeTab === 'sent' ? 'Messages envoyés' : 'Boîte de réception'}
                </h2>
                <span className="text-xs font-mono text-slate-500">{messages.length}</span>
              </div>

              {!gmailToken ? (
                <p className="p-6 text-xs text-slate-500 text-center">
                  Connectez votre compte Google pour afficher vos e-mails.
                </p>
              ) : loadingList ? (
                <p className="p-6 text-xs text-slate-500 text-center">
                  Chargement des e-mails depuis Gmail...
                </p>
              ) : messages.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">
                  Aucun message trouvé dans ce dossier.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                  {messages.map((m) => {
                    const isSelected = m.id === selectedId;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedId(m.id)}
                        className={`w-full text-left px-4 py-3 transition-colors space-y-1 ${
                          isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {activeTab === 'sent' ? `À : ${m.to || '—'}` : m.from}
                          </span>
                          {m.isUnread && (
                            <span className="text-[11px] font-medium text-teal-800 shrink-0">
                              Non lu
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-slate-800 truncate">{m.subject}</p>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="truncate">{m.snippet}</span>
                          <span className="font-mono shrink-0">
                            {formatGmailDate(m.internalDateMs, m.date)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Lecteur de message */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 min-h-[360px]">
              {!selectedMsg ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 space-y-2 py-12">
                  <MailOpen className="w-8 h-8" aria-hidden="true" />
                  <p className="text-sm text-slate-500">
                    Sélectionnez un e-mail pour afficher son contenu complet.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-4">
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-base font-semibold text-slate-900 break-words">
                        {selectedMsg.subject}
                      </h3>
                      <p className="text-xs text-slate-600 break-all">
                        <span className="font-medium">De :</span> {selectedMsg.from}
                      </p>
                      {selectedMsg.to && (
                        <p className="text-xs text-slate-600 break-all">
                          <span className="font-medium">À :</span> {selectedMsg.to}
                        </p>
                      )}
                      <p className="text-xs font-mono text-slate-500">
                        {formatGmailDate(selectedMsg.internalDateMs, selectedMsg.date)}
                      </p>
                    </div>

                    {activeTab === 'inbox' && (
                      <button
                        type="button"
                        onClick={() => handleStartReply(selectedMsg)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg shrink-0"
                      >
                        <Reply className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Répondre</span>
                      </button>
                    )}
                  </div>

                  <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed break-words max-h-[420px] overflow-y-auto">
                    {selectedMsg.body || '(Message sans contenu texte)'}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rédaction et envoi d'un nouvel e-mail */}
      {activeTab === 'compose' && (
        <form
          onSubmit={handleRequestSend}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Rédiger un e-mail</h2>
              <p className="text-xs text-slate-500">
                Pré-remplissez depuis un fournisseur ou générez un brouillon IA avant confirmation d’envoi
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateAiDraft}
              disabled={aiDraftLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg disabled:opacity-60 self-start"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{aiDraftLoading ? 'Rédaction IA...' : 'Rédiger avec l’IA'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div className="min-w-0">
              <label htmlFor="gmail-supplier-select" className="block text-xs font-medium text-slate-700 mb-1">
                Pré-remplir destinataire fournisseur
              </label>
              <select
                id="gmail-supplier-select"
                value={selectedSupplierId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedSupplierId(id);
                  const frn = state.fournisseurs.find((f) => f.id === id);
                  if (frn?.email) setComposeTo(frn.email);
                }}
                className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {state.fournisseurs.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.raisonSociale} ({f.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="gmail-bc-select" className="block text-xs font-medium text-slate-700 mb-1">
                Bon de commande associé (pour brouillon IA)
              </label>
              <select
                id="gmail-bc-select"
                value={selectedBcId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedBcId(id);
                  const bc = state.bonsCommande.find((b) => b.id === id);
                  if (bc) {
                    setLinkedBcId(bc.id);
                    const frn = state.fournisseurs.find((f) => f.id === bc.fournisseurId);
                    if (frn?.email) setComposeTo(frn.email);
                    if (!composeSubject.trim()) {
                      setComposeSubject(`Bon de commande ${bc.numero} — ${formatAr(bc.totalTtc)} TTC`);
                    }
                  }
                }}
                className="w-full min-w-0 max-w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Aucun BC spécifique</option>
                {state.bonsCommande.map((bc) => (
                  <option key={bc.id} value={bc.id}>
                    {bc.numero} · {formatAr(bc.totalTtc)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="gmail-compose-to" className="block text-xs font-medium text-slate-700 mb-1">
                Destinataire (À)
              </label>
              <input
                id="gmail-compose-to"
                type="email"
                required
                placeholder="ex. ventes@fournisseur.mg"
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="gmail-compose-subject" className="block text-xs font-medium text-slate-700 mb-1">
                Objet
              </label>
              <input
                id="gmail-compose-subject"
                type="text"
                required
                placeholder="Ex. Demande de pro-forma / Bon de commande BC-2026-00001"
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="gmail-compose-body" className="block text-xs font-medium text-slate-700 mb-1">
                Message
              </label>
              <textarea
                id="gmail-compose-body"
                rows={8}
                required
                placeholder="Rédigez votre message..."
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="text-xs text-slate-500">
              Une fenêtre de confirmation s’ouvrira avant l’envoi définitif via Gmail.
            </p>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>Envoyer via Gmail</span>
            </button>
          </div>
        </form>
      )}

      <EmailConfirmModal
        open={confirmOpen}
        to={composeTo}
        subject={composeSubject}
        body={composeBody}
        sending={sending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleConfirmSend}
      />
    </div>
  );
};
