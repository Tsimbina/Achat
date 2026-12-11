import React, { useEffect, useState } from 'react';
import { Bot, FileUp, Mail, RefreshCw, TableProperties, Send, Check, Download } from 'lucide-react';
import { ProcurementState, Utilisateur } from '../domain/types';
import {
  calculerSuggestionsReappro,
  creerDemandeAchat,
  creerProforma,
  formatAr,
  getArticlesAutorises,
} from '../domain/engine';
import {
  ExtractedProformaPayload,
  mapExtractionToProformaDraft,
} from '../domain/proformaImport';
import { isValidEmailAddress } from '../domain/gmailFormat';
import { getAllowedIaSubTabs, type IaSubTab } from '../domain/permissions';
import { postIaJson } from '../services/iaClient';
import {
  getCachedGmailAccessToken,
  signInWithGoogleForGmail,
  subscribeGmailTokenChange,
} from '../services/firebaseClient';
import { sendGmailMessage } from '../services/gmailClient';
import { GoogleSignInButton } from './GoogleSignInButton';
import { EmailConfirmModal } from './EmailConfirmModal';
import { SAMPLE_PROFORMA_PDFS } from './ProformaPdfImportPanel';

interface Props {
  state: ProcurementState;
  currentUser: Utilisateur;
  onStateChange: (next: ProcurementState, toast?: string) => void;
  onError: (msg: string) => void;
  onToast?: (msg: string) => void;
  onOpenMailbox?: () => void;
}

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  refus?: boolean;
  actionProposee?: {
    type: string;
    sku: string;
    quantite: number;
    dateSouhaitee: string;
    justification: string;
  } | null;
}

export const EspaceIaView: React.FC<Props> = ({
  state,
  currentUser,
  onStateChange,
  onError,
  onToast,
  onOpenMailbox,
}) => {
  const [subTab, setSubTab] = useState<'assistant' | 'extraction' | 'reappro' | 'tabulaire' | 'email'>('assistant');

  // IA-05 Assistant
  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      text: 'Bonjour. Je peux consulter le stock, lister les commandes ou préparer un brouillon de demande d’achat avec votre confirmation explicite. Les approbations et validations restent réservées aux utilisateurs autorisés.',
    },
  ]);
  const [chatLoading, setChatLoading] = useState(false);

  // IA-01 Extraction
  const [extDocType, setExtDocType] = useState<'PROFORMA' | 'BL' | 'FACTURE'>('PROFORMA');
  const [extPreviewUrl, setExtPreviewUrl] = useState<string | null>(null);
  const [extBlobUrl, setExtBlobUrl] = useState<string | null>(null);
  const [extFileName, setExtFileName] = useState<string | null>(null);
  const [extResult, setExtResult] = useState<{
    extraction: Record<string, unknown>;
    totalHtRecalcule: number;
    incoherenceTotal: boolean;
    aVerifier: boolean;
  } | null>(null);
  const [extLoading, setExtLoading] = useState(false);

  // IA-07 Tabulaire
  const [rawCsv, setRawCsv] = useState('SKU;Prix HT;Designation\nART-001;18500;Ramette A4\nART-002;10200;Stylo bleu');
  const [tabRows, setTabRows] = useState<{ sku: string; valeur: number; libelle: string; valide: boolean; erreur?: string }[]>([]);
  const [tabLoading, setTabLoading] = useState(false);

  // IA-04 Email
  const [emailDocNum, setEmailDocNum] = useState(state.bonsCommande[0]?.numero || 'BC-2026-00001');
  const [emailFrnId, setEmailFrnId] = useState(state.fournisseurs[0]?.id || 'FRN-A');
  const [emailTo, setEmailTo] = useState(state.fournisseurs[0]?.email || '');
  const [emailDraft, setEmailDraft] = useState<{ objet: string; corps: string } | null>(null);
  const [emailLoading, setEmailLoading] = useState(false);
  const [gmailToken, setGmailToken] = useState<string | null>(() => getCachedGmailAccessToken());
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [confirmEmailOpen, setConfirmEmailOpen] = useState(false);
  const [sendingGmail, setSendingGmail] = useState(false);

  useEffect(() => {
    return subscribeGmailTokenChange((token) => setGmailToken(token));
  }, []);

  const reappro = calculerSuggestionsReappro(state);
  const allowedSubTabs = getAllowedIaSubTabs(state, currentUser);
  const effectiveSubTab: IaSubTab = allowedSubTabs.includes(subTab)
    ? subTab
    : allowedSubTabs[0] || 'assistant';

  if (allowedSubTabs.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
        Accès restreint : aucune fonctionnalité d’assistant IA n’est activée pour votre rôle.
      </div>
    );
  }

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const msgText = chatInput.trim();
    setMessages((prev) => [...prev, { role: 'user', text: msgText }]);
    setChatInput('');
    setChatLoading(true);
    try {
      const allowedArticles = getArticlesAutorises(
        state,
        currentUser.id,
        currentUser.departementId || 'DEP-1',
        'DEPARTEMENT'
      );
      const data = await postIaJson<{
        reply: string;
        refus?: boolean;
        actionProposee?: ChatMsg['actionProposee'];
      }>('/api/ia/assistant', {
        message: msgText,
        userRole: currentUser.roles.join(', '),
        userNom: currentUser.nom,
        departementId: currentUser.departementId,
        stockSnapshot: Object.values(state.stock).map((s) => ({
          sku: s.sku,
          disponible: s.disponible,
          reserve: s.reserve,
        })),
        articles: allowedArticles.map((a) => ({ sku: a.sku, libelle: a.libelle, unite: a.uniteBase })),
        bonsCommande: state.bonsCommande.map((b) => ({ numero: b.numero, statut: b.statut })),
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply,
          refus: data.refus,
          actionProposee: data.actionProposee,
        },
      ]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur assistant IA.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleConfirmDaAction = (action: NonNullable<ChatMsg['actionProposee']>) => {
    try {
      const matchedSku =
        state.articles.find((a) => a.sku.toUpperCase() === action.sku.trim().toUpperCase())?.sku || action.sku;
      const res = creerDemandeAchat(state, {
        type: 'DEPARTEMENT',
        departementId: currentUser.departementId || 'DEP-1',
        demandeurId: currentUser.id,
        dateSouhaitee: action.dateSouhaitee,
        justification: action.justification,
        lignes: [{ sku: matchedSku, quantiteDemandee: action.quantite }],
        source: 'ASSISTANT_IA',
        operationId: `ia-da-${Date.now()}`,
      });
      onStateChange(res.state, `Brouillon ${res.da.numero} créé via assistant IA.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Impossible de créer le brouillon.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > state.parametres.tailleMaxFichierIaMo * 1024 * 1024) {
      onError(`Fichier trop volumineux (> ${state.parametres.tailleMaxFichierIaMo} Mo).`);
      return;
    }
    const inferredMime =
      file.type ||
      (file.name.toLowerCase().endsWith('.pdf')
        ? 'application/pdf'
        : file.name.toLowerCase().endsWith('.png')
          ? 'image/png'
          : 'image/jpeg');
    const objectUrl = URL.createObjectURL(file);
    setExtBlobUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return objectUrl;
    });
    setExtFileName(file.name);

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      setExtPreviewUrl(dataUrl);
      const base64Data = dataUrl.split(',')[1] || '';
      setExtLoading(true);
      try {
        const data = await postIaJson<{
          extraction: Record<string, unknown>;
          totalHtRecalcule: number;
          incoherenceTotal: boolean;
          aVerifier: boolean;
        }>('/api/ia/extract', {
          docType: extDocType,
          mimeType: inferredMime,
          base64Data,
          validSkus: state.articles.map((a) => a.sku),
          validSuppliers: state.fournisseurs.filter((f) => f.statut === 'ACTIF').map((f) => f.raisonSociale),
        });
        setExtResult(data);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Extraction échouée — utilisez la saisie manuelle.');
      } finally {
        setExtLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateProformaFromExtraction = () => {
    if (!extResult) return;
    try {
      const draft = mapExtractionToProformaDraft(
        state,
        extResult.extraction as ExtractedProformaPayload
      );
      const res = creerProforma(state, {
        fournisseurId: draft.fournisseurId,
        numeroFournisseur: draft.numeroFournisseur,
        dateValidite: draft.dateValidite,
        delaiLivraisonJours: draft.delaiLivraisonJours,
        lignes: draft.lignes,
        daIds: draft.daId ? [draft.daId] : [],
        utilisateurId: currentUser.id,
        source: 'IA',
        pieceJointeNom: extFileName || undefined,
      });
      onStateChange(
        res.state,
        `Pro-forma ${res.proforma.numero} créé depuis l'extraction PDF (${res.proforma.lignes.length} ligne(s)).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Impossible de créer le pro-forma.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Espace IA (Gemini serveur)</h1>
          <p className="text-sm text-slate-600 mt-1">
            L’IA propose, l’humain décide (RG-IA-01) · Garde-fous RBAC et journalisation des suggestions
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg">
          {[
            { id: 'assistant' as const, label: 'Assistant (IA-05)' },
            { id: 'extraction' as const, label: 'Extraction (IA-01)' },
            { id: 'reappro' as const, label: `Réappro (${reappro.length})` },
            { id: 'tabulaire' as const, label: 'Import CSV (IA-07)' },
            { id: 'email' as const, label: 'Emails (IA-04)' },
          ]
            .filter((t) => allowedSubTabs.includes(t.id))
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  effectiveSubTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>
      </div>

      {effectiveSubTab === 'assistant' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-teal-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">Assistant achats en langage naturel</h2>
          </div>

          <div className="space-y-3 max-h-96 overflow-y-auto border border-slate-100 rounded-lg p-4 bg-slate-50/50">
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-xl rounded-lg px-4 py-2.5 text-sm ${
                    m.role === 'user'
                      ? 'bg-slate-900 text-white'
                      : m.refus
                        ? 'bg-rose-50 border border-rose-200 text-rose-900'
                        : 'bg-white border border-slate-200 text-slate-800'
                  }`}
                >
                  {m.text}
                </div>
                {m.actionProposee && (
                  <div className="mt-2 max-w-xl w-full bg-white border border-teal-300 rounded-lg p-4 space-y-3">
                    <p className="text-xs font-semibold text-teal-800">
                      Carte de confirmation requise (RG-IA-01)
                    </p>
                    <p className="text-xs text-slate-700 font-mono">
                      Créer brouillon DA : {m.actionProposee.quantite} × {m.actionProposee.sku} pour le{' '}
                      {m.actionProposee.dateSouhaitee} ({m.actionProposee.justification})
                    </p>
                    <button
                      type="button"
                      onClick={() => handleConfirmDaAction(m.actionProposee!)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Confirmer et créer le brouillon</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleSendChat} className="flex gap-2">
            <input
              type="text"
              aria-label="Message à l'assistant IA"
              placeholder="Ex. Quel est le stock de stylos bleus ? ou Crée une DA de 10 stylos bleus pour le 25/12/2026"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              disabled={chatLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg disabled:opacity-60"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{chatLoading ? 'Envoi...' : 'Envoyer'}</span>
            </button>
          </form>
        </div>
      )}

      {effectiveSubTab === 'extraction' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <FileUp className="w-5 h-5 text-teal-700" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Extraction de documents (IA-01 · Écran à deux volets)
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <select
                value={extDocType}
                onChange={(e) => setExtDocType(e.target.value as 'PROFORMA' | 'BL' | 'FACTURE')}
                className="min-w-0 max-w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="FACTURE">Facture fournisseur</option>
                <option value="PROFORMA">Pro-forma</option>
                <option value="BL">Bon de livraison</option>
              </select>
              <label className="px-3 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg cursor-pointer">
                <span>Importer PDF / JPEG / PNG</span>
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {extDocType === 'PROFORMA' && (
            <div className="border border-slate-200 rounded-lg bg-slate-50/70 p-3 space-y-2">
              <p className="text-xs font-semibold text-slate-800">
                Exemples PDF pro-forma issus des demandes d’achat :
              </p>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_PROFORMA_PDFS.map((s) => (
                  <a
                    key={s.filename}
                    href={`/exemples-proformas/${s.filename}`}
                    download={s.filename}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 hover:border-teal-400 text-slate-800 rounded-md"
                  >
                    <Download className="w-3 h-3 text-teal-700" aria-hidden="true" />
                    <span>{s.label}</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {extLoading && <p className="text-sm text-slate-600">Extraction Gemini en cours...</p>}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="border border-slate-200 rounded-lg p-4 min-h-64 flex flex-col items-center justify-center bg-slate-50">
              {extPreviewUrl ? (
                extPreviewUrl.startsWith('data:image') ? (
                  <img
                    src={extPreviewUrl}
                    alt="Aperçu du document importé"
                    className="max-h-80 object-contain"
                    referrerPolicy="no-referrer"
                  />
                ) : extBlobUrl ? (
                  <iframe
                    src={extBlobUrl}
                    title="Aperçu du document PDF"
                    className="w-full h-80 rounded border border-slate-200 bg-white"
                  />
                ) : (
                  <p className="text-xs text-slate-600">Document PDF chargé pour analyse serveur.</p>
                )
              ) : (
                <p className="text-xs text-slate-500">Volet gauche : aperçu du document original</p>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg p-4 space-y-3">
              <p className="text-xs font-semibold text-slate-700">Volet droit : champs extraits à vérifier</p>
              {!extResult ? (
                <p className="text-xs text-slate-500">Importez un document pour lancer l’extraction JSON.</p>
              ) : (
                <div className="space-y-3 text-xs">
                  {extResult.aVerifier && (
                    <p className="p-2 bg-amber-50 border border-amber-200 text-amber-800 rounded">
                      À vérifier : incohérence de total ou champ manquant détecté par les contrôles serveur (T-23).
                    </p>
                  )}
                  <pre className="bg-slate-50 p-3 rounded border border-slate-200 overflow-x-auto font-mono text-[11px]">
                    {JSON.stringify(extResult.extraction, null, 2)}
                  </pre>
                  <p className="font-mono text-slate-700">
                    Total HT recalculé serveur : {formatAr(extResult.totalHtRecalcule)}
                  </p>
                  {extDocType === 'PROFORMA' && (
                    <button
                      type="button"
                      onClick={handleCreateProformaFromExtraction}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Créer le pro-forma dans Pro-formas &amp; BC</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {effectiveSubTab === 'reappro' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-5 h-5 text-teal-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Suggestions de réapprovisionnement (IA-06)
            </h2>
          </div>
          {reappro.length === 0 ? (
            <p className="text-sm text-slate-500">Aucun article sous seuil minimum actuellement.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {reappro.map((r) => (
                <div key={r.sku} className="py-3 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {r.sku} · {r.libelle}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Disponible : {r.disponible} ≤ Min : {r.seuilMinimum} · En commande : {r.enCommande} · Max :{' '}
                      {r.seuilMaximum} · Quantité suggérée : +{r.qteSuggeree}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        const res = creerDemandeAchat(state, {
                          type: 'STOCK',
                          departementId: 'DEP-STOCK',
                          demandeurId: currentUser.id,
                          dateSouhaitee: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
                          justification: `Réapprovisionnement automatique IA-06 (${r.sku} sous seuil ${r.seuilMinimum})`,
                          lignes: [{ sku: r.sku, quantiteDemandee: r.qteSuggeree }],
                          source: 'ASSISTANT_IA',
                        });
                        onStateChange(res.state, `Brouillon DA de stock ${res.da.numero} créé (non soumis).`);
                      } catch (err) {
                        onError(err instanceof Error ? err.message : 'Erreur création DA stock (rôle ACHAT/MAGASINIER requis).');
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800"
                  >
                    Créer brouillon DA de stock
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {effectiveSubTab === 'tabulaire' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <TableProperties className="w-5 h-5 text-teal-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Analyse de fichiers tabulaires CSV/TSV (IA-07)
            </h2>
          </div>
          <textarea
            rows={4}
            value={rawCsv}
            onChange={(e) => setRawCsv(e.target.value)}
            className="w-full p-3 text-xs font-mono border border-slate-300 rounded-lg"
          />
          <button
            type="button"
            disabled={tabLoading}
            onClick={async () => {
              setTabLoading(true);
              try {
                const data = await postIaJson<{
                  lignes?: { sku: string; valeur: number; libelle: string; valide: boolean; erreur?: string }[];
                }>('/api/ia/import-tabular', {
                  rawCsv,
                  validSkus: state.articles.map((a) => a.sku),
                });
                setTabRows(data.lignes || []);
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Erreur analyse tabulaire.');
              } finally {
                setTabLoading(false);
              }
            }}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg disabled:opacity-60"
          >
            {tabLoading ? 'Analyse en cours...' : 'Analyser et prévisualiser (contrôle SKU serveur)'}
          </button>

          {tabRows.length > 0 && (
            <table className="w-full text-xs text-left border-t border-slate-200 pt-3">
              <thead>
                <tr className="text-slate-500 border-b border-slate-100">
                  <th className="py-1.5">SKU</th>
                  <th className="py-1.5">Libellé</th>
                  <th className="py-1.5 text-right">Valeur</th>
                  <th className="py-1.5 pl-3">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tabRows.map((r, i) => (
                  <tr key={i}>
                    <td className="py-2 font-mono">{r.sku}</td>
                    <td className="py-2">{r.libelle}</td>
                    <td className="py-2 text-right font-mono">{r.valeur}</td>
                    <td className={`py-2 pl-3 ${r.valide ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {r.valide ? 'Valide' : r.erreur}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {effectiveSubTab === 'email' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Mail className="w-5 h-5 text-teal-700" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900">
                Assistant email fournisseur (IA-04 · Validation humaine requise)
              </h2>
            </div>
            {onOpenMailbox && (
              <button
                type="button"
                onClick={onOpenMailbox}
                className="text-xs font-medium text-teal-700 hover:underline"
              >
                Ouvrir la boîte Gmail (Réception &amp; Envois)
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Référence document</label>
              <input
                type="text"
                value={emailDocNum}
                onChange={(e) => setEmailDocNum(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-medium text-slate-700 mb-1">Fournisseur</label>
              <select
                value={emailFrnId}
                onChange={(e) => {
                  const id = e.target.value;
                  setEmailFrnId(id);
                  const frn = state.fournisseurs.find((f) => f.id === id);
                  if (frn?.email) setEmailTo(frn.email);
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
            <button
              type="button"
              disabled={emailLoading}
              onClick={async () => {
                const frn = state.fournisseurs.find((f) => f.id === emailFrnId);
                setEmailLoading(true);
                try {
                  const data = await postIaJson<{ objet: string; corps: string }>('/api/ia/email-draft', {
                    documentType: 'Demande de pro-forma / Bon de commande',
                    numero: emailDocNum,
                    fournisseurNom: frn?.raisonSociale,
                    lignes: state.articles.slice(0, 2).map((a) => ({ sku: a.sku, libelle: a.libelle, quantite: 10 })),
                  });
                  if (frn?.email && !emailTo.trim()) setEmailTo(frn.email);
                  setEmailDraft({ objet: data.objet, corps: data.corps });
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Erreur rédaction email.');
                } finally {
                  setEmailLoading(false);
                }
              }}
              className="px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg disabled:opacity-60"
            >
              {emailLoading ? 'Rédaction en cours...' : 'Rédiger le brouillon IA'}
            </button>
          </div>

          {emailDraft && (
            <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ia-email-to" className="block text-xs font-medium text-slate-700 mb-1">
                    Destinataire (À)
                  </label>
                  <input
                    id="ia-email-to"
                    type="email"
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                    placeholder="ex. ventes@fournisseur.mg"
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="ia-email-subject" className="block text-xs font-medium text-slate-700 mb-1">
                    Objet
                  </label>
                  <input
                    id="ia-email-subject"
                    type="text"
                    value={emailDraft.objet}
                    onChange={(e) => setEmailDraft({ ...emailDraft, objet: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <textarea
                rows={5}
                value={emailDraft.corps}
                onChange={(e) => setEmailDraft({ ...emailDraft, corps: e.target.value })}
                className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-lg"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Conformément à RG-GML-02, aucun envoi automatique n’est effectué sans confirmation explicite.
                </p>
                {!gmailToken ? (
                  <GoogleSignInButton
                    loading={connectingGmail}
                    label="Connecter Google pour envoyer"
                    onClick={async () => {
                      setConnectingGmail(true);
                      try {
                        await signInWithGoogleForGmail();
                        onToast?.('Gmail connecté. Vous pouvez maintenant envoyer le message.');
                      } catch (err) {
                        onError(err instanceof Error ? err.message : 'Échec de connexion Google.');
                      } finally {
                        setConnectingGmail(false);
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!isValidEmailAddress(emailTo)) {
                        onError('Veuillez saisir une adresse e-mail de destinataire valide.');
                        return;
                      }
                      if (!emailDraft.objet.trim() || !emailDraft.corps.trim()) {
                        onError('L’objet et le message sont obligatoires.');
                        return;
                      }
                      setConfirmEmailOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Envoyer via Gmail</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <EmailConfirmModal
        open={confirmEmailOpen}
        to={emailTo}
        subject={emailDraft?.objet || ''}
        body={emailDraft?.corps || ''}
        sending={sendingGmail}
        onCancel={() => setConfirmEmailOpen(false)}
        onConfirm={async () => {
          if (!emailDraft) return;
          setSendingGmail(true);
          try {
            await sendGmailMessage({
              to: emailTo.trim(),
              subject: emailDraft.objet.trim(),
              body: emailDraft.corps.trim(),
            });
            setConfirmEmailOpen(false);
            onToast?.(`E-mail envoyé à ${emailTo.trim()} via Gmail.`);
          } catch (err) {
            setConfirmEmailOpen(false);
            onError(err instanceof Error ? err.message : 'Échec de l’envoi via Gmail.');
          } finally {
            setSendingGmail(false);
          }
        }}
      />
    </div>
  );
};
