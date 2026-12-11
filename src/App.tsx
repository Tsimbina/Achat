import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FileText,
  ShoppingCart,
  PackageCheck,
  Boxes,
  Receipt,
  Shield,
  Mail,
  Sparkles,
  LogOut,
  Menu,
  X,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { ProcurementState, ROLE_LABELS, Utilisateur } from './domain/types';
import { createSeedState } from './domain/seed';
import {
  canAccessNavTab,
  getAllowedNavTabs,
  getWorkspaceTitleForUser,
  resolveActiveTabForUser,
  type NavTab,
} from './domain/permissions';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { DashboardView } from './components/DashboardView';
import { DemandesAchatView } from './components/DemandesAchatView';
import { ProformasBcView } from './components/ProformasBcView';
import { ReceptionsQuarantaineView } from './components/ReceptionsQuarantaineView';
import { DistributionsStockView } from './components/DistributionsStockView';
import { FacturesPaiementsView } from './components/FacturesPaiementsView';
import { AdminAuditView } from './components/AdminAuditView';
import { EmailsGmailView, type EmailComposePrefill } from './components/EmailsGmailView';
import { EspaceIaView } from './components/EspaceIaView';
import {
  initGmailAuthWatcher,
  loadDomainRecord,
  onAuthStateChanged,
  persistDomainRecord,
  signInWithGooglePopup,
  signOutFirebase,
  syncWorkspaceSnapshot,
  testConnection,
  auth,
  type User,
} from './services/firebaseClient';

const RECETTE_STORAGE_KEY = 'approflow_recette_state_v2';

const NAV_ITEMS: { id: NavTab; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Tableau de bord', Icon: LayoutDashboard },
  { id: 'demandes', label: 'Demandes d’achat', Icon: FileText },
  { id: 'proformas', label: 'Pro-formas & BC', Icon: ShoppingCart },
  { id: 'receptions', label: 'Réceptions & Qualité', Icon: PackageCheck },
  { id: 'stock', label: 'Distributions & Stock', Icon: Boxes },
  { id: 'factures', label: 'Factures & Paiements', Icon: Receipt },
  { id: 'emails', label: 'Emails & Gmail', Icon: Mail },
  { id: 'ia', label: 'Espace IA', Icon: Sparkles },
  { id: 'admin', label: 'Administration & Audit', Icon: Shield },
];

function loadInitialRecetteState(): ProcurementState {
  try {
    const raw = localStorage.getItem(RECETTE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProcurementState;
      if (parsed && Array.isArray(parsed.utilisateurs) && parsed.parametres) {
        return parsed;
      }
    }
  } catch {
    // Repli sur le jeu de données initial
  }
  return createSeedState();
}

function formatFriendlyError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed && typeof parsed.error === 'string') {
      return `Erreur de synchronisation Cloud Firestore : ${parsed.error}`;
    }
  } catch {
    // Message texte standard
  }
  return err.message || fallback;
}

export default function App() {
  const [state, setState] = useState<ProcurementState>(() => loadInitialRecetteState());
  const exerciceRef = useRef(state.exercice);
  exerciceRef.current = state.exercice;

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [activeUserId, setActiveUserId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        return 'u-admin';
      }
    }
    return null;
  });

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [emailPrefill, setEmailPrefill] = useState<EmailComposePrefill | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Suivi Firebase Auth et synchronisation Cloud Firestore
  useEffect(() => {
    const unsubGmail = initGmailAuthWatcher();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setAuthError(null);
        setActiveUserId((prev) => prev || 'u-admin');
        try {
          await testConnection();
          await syncWorkspaceSnapshot(
            user.uid,
            user.displayName || user.email || 'Espace ApproFlow',
            exerciceRef.current
          );
          const remote = await loadDomainRecord(user.uid, 'WORKSPACE', 'MAIN');
          if (remote && remote.payload && (remote.payload as { state?: ProcurementState }).state) {
            setState((remote.payload as { state: ProcurementState }).state);
          }
        } catch (err) {
          const msg = formatFriendlyError(err, 'Erreur de synchronisation Cloud Firestore.');
          setErrorMsg(msg);
          setAuthError(msg);
        }
      }
    });
    return () => {
      unsubGmail();
      unsub();
    };
  }, []);

  const currentUser: Utilisateur | null = activeUserId
    ? state.utilisateurs.find((u) => u.id === activeUserId) || state.utilisateurs[0] || null
    : null;

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setErrorMsg(null);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 4500);
  };

  const handleError = (msg: string) => {
    setErrorMsg(msg);
    setToastMsg(null);
  };

  const handleStateChange = async (next: ProcurementState, toast?: string) => {
    setState(next);
    try {
      localStorage.setItem(RECETTE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignorer quota localStorage éventuel
    }
    if (toast) showToast(toast);

    if (firebaseUser) {
      try {
        await persistDomainRecord(
          firebaseUser.uid,
          'MAIN',
          'WORKSPACE',
          'ACTIF',
          next.parametres.version,
          { state: next } as unknown as Record<string, unknown>
        );
      } catch (err) {
        handleError(formatFriendlyError(err, 'Échec de sauvegarde Cloud Firestore.'));
      }
    }
  };

  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setAuthError(formatFriendlyError(err, 'Échec de connexion Google.'));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    if (firebaseUser) {
      await signOutFirebase();
    }
    setActiveUserId(null);
    setFirebaseUser(null);
    setToastMsg(null);
    setErrorMsg(null);
  };

  const handleResetRecette = () => {
    const fresh = createSeedState();
    setState(fresh);
    try {
      localStorage.setItem(RECETTE_STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // Ignorer
    }
    showToast('Données de test réinitialisées.');
  };

  if (!currentUser) {
    return (
      <ErrorBoundary>
        <LoginScreen
          utilisateurs={state.utilisateurs}
          onGoogleLogin={handleGoogleLogin}
          onSelectTestAccount={(uid) => {
            setActiveUserId(uid);
            setActiveTab('dashboard');
          }}
          authLoading={authLoading}
          authError={authError}
        />
      </ErrorBoundary>
    );
  }

  const allowedTabs = getAllowedNavTabs(state, currentUser);
  const visibleNavItems = NAV_ITEMS.filter((item) => allowedTabs.includes(item.id));
  const effectiveTab = resolveActiveTabForUser(state, currentUser, activeTab);
  const workspaceTitle = getWorkspaceTitleForUser(state, currentUser);
  const activeItem = visibleNavItems.find((i) => i.id === effectiveTab) || visibleNavItems[0] || NAV_ITEMS[0];
  const unreadCount = state.notifications.filter((n) => !n.lu).length;

  const switchActiveUser = (nextUserId: string) => {
    setActiveUserId(nextUserId);
    const nextUser = state.utilisateurs.find((u) => u.id === nextUserId);
    if (nextUser) {
      const nextTab = resolveActiveTabForUser(state, nextUser, activeTab);
      if (nextTab !== activeTab) {
        setActiveTab(nextTab);
      }
      showToast(`Basculé sur ${getWorkspaceTitleForUser(state, nextUser)}.`);
    } else {
      showToast('Compte actif basculé.');
    }
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-50 flex">
        {/* Barre latérale gauche desktop */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-100 border-r border-slate-800">
          <div className="px-5 py-5 border-b border-slate-800">
            <p className="text-base font-bold tracking-tight text-white">ApproFlow</p>
            <p className="text-xs text-teal-300 mt-0.5 truncate">{workspaceTitle}</p>
          </div>

          <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Navigation principale">
            {visibleNavItems.map((item) => {
              const isActive = effectiveTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors text-left ${
                    isActive
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <item.Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-800 space-y-3">
            <div className="text-xs">
              <p className="font-semibold text-white truncate">{currentUser.nom}</p>
              <p className="text-slate-400 truncate">
                {currentUser.roles.map((r) => ROLE_LABELS[r]).join(' · ')}
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetRecette}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white border border-slate-700 hover:bg-slate-800 rounded-lg whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Réinitialiser Recette</span>
            </button>
          </div>
        </aside>

        {/* Tiroir mobile */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/60"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative w-72 max-w-full bg-slate-900 text-slate-100 flex flex-col z-50">
              <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
                <span className="text-base font-bold text-white">ApproFlow</span>
                <button
                  type="button"
                  aria-label="Fermer le menu"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 text-slate-300 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
                {visibleNavItems.map((item) => {
                  const isActive = effectiveTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg text-left ${
                        isActive ? 'bg-teal-700 text-white' : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <item.Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-slate-800 space-y-3 min-w-0">
                <select
                  aria-label="Compte actif mobile"
                  value={currentUser.id}
                  onChange={(e) => {
                    switchActiveUser(e.target.value);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-w-0 max-w-full px-2.5 py-2 text-xs bg-slate-800 text-white border border-slate-700 rounded-lg"
                >
                  {state.utilisateurs.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nom} ({u.roles.map((r) => ROLE_LABELS[r]).join(', ')})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    handleResetRecette();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white border border-slate-700 hover:bg-slate-800 rounded-lg"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Réinitialiser Recette</span>
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Contenu principal */}
        <div className="flex-1 lg:pl-64 flex flex-col min-w-0 w-full overflow-x-hidden">
          <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                aria-label="Ouvrir le menu"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="text-sm font-medium text-slate-800 truncate">
                <span className="hidden md:inline text-teal-800">{workspaceTitle}</span>
                <span className="hidden md:inline text-slate-400 mx-1">/</span>
                <span className="md:hidden">ApproFlow <span className="text-slate-400 mx-1">/</span></span>
                {activeItem.label}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="hidden sm:flex items-center gap-2 min-w-0">
                <label htmlFor="role-switcher" className="text-xs text-slate-500 whitespace-nowrap">
                  Compte actif :
                </label>
                <select
                  id="role-switcher"
                  value={currentUser.id}
                  onChange={(e) => switchActiveUser(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg min-w-0 max-w-[230px]"
                >
                  {state.utilisateurs.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nom} ({u.roles.map((r) => ROLE_LABELS[r]).join(', ')})
                    </option>
                  ))}
                </select>
              </div>

              {unreadCount > 0 && (
                <span className="hidden md:inline text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                  {unreadCount} alertes
                </span>
              )}

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-300 rounded-lg whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Déconnexion</span>
              </button>
            </div>
          </header>

          <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto space-y-6">
            {toastMsg && (
              <div
                role="status"
                className="flex items-center justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-sm"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>{toastMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setToastMsg(null)}
                  className="text-xs font-medium text-emerald-800 hover:underline"
                >
                  Fermer
                </button>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 px-4 py-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-lg text-sm"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="text-xs font-medium text-rose-800 hover:underline"
                >
                  Fermer
                </button>
              </div>
            )}

            {effectiveTab === 'dashboard' && (
              <DashboardView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                onNavigate={(tab) => {
                  const target = tab as NavTab;
                  if (canAccessNavTab(state, currentUser, target)) {
                    setActiveTab(target);
                  }
                }}
                onMarkNotifRead={(id) => {
                  const next = structuredClone(state);
                  const n = next.notifications.find((x) => x.id === id);
                  if (n) n.lu = true;
                  handleStateChange(next);
                }}
              />
            )}

            {effectiveTab === 'demandes' && (
              <DemandesAchatView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                onStateChange={handleStateChange}
                onError={handleError}
              />
            )}

            {effectiveTab === 'proformas' && (
              <ProformasBcView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                onStateChange={handleStateChange}
                onError={handleError}
                onComposeEmail={
                  canAccessNavTab(state, currentUser, 'emails')
                    ? (prefill) => {
                        setEmailPrefill(prefill);
                        setActiveTab('emails');
                      }
                    : undefined
                }
              />
            )}

            {effectiveTab === 'receptions' && (
              <ReceptionsQuarantaineView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                onStateChange={handleStateChange}
                onError={handleError}
              />
            )}

            {effectiveTab === 'stock' && (
              <DistributionsStockView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                onStateChange={handleStateChange}
                onError={handleError}
              />
            )}

            {effectiveTab === 'factures' && (
              <FacturesPaiementsView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                onStateChange={handleStateChange}
                onError={handleError}
              />
            )}

            {effectiveTab === 'emails' && (
              <EmailsGmailView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                prefill={emailPrefill}
                onClearPrefill={() => setEmailPrefill(null)}
                onStateChange={handleStateChange}
                onToast={showToast}
                onError={handleError}
              />
            )}

            {effectiveTab === 'ia' && (
              <EspaceIaView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                onStateChange={handleStateChange}
                onError={handleError}
                onToast={showToast}
                onOpenMailbox={
                  canAccessNavTab(state, currentUser, 'emails')
                    ? () => setActiveTab('emails')
                    : undefined
                }
              />
            )}

            {effectiveTab === 'admin' && (
              <AdminAuditView
                key={currentUser.id}
                state={state}
                currentUser={currentUser}
                onStateChange={handleStateChange}
                onError={handleError}
              />
            )}
          </main>
        </div>
      </div>
    </ErrorBoundary>
  );
}
