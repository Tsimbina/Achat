import React, { useState } from 'react';
import { ShieldCheck, ArrowRight, UserCheck } from 'lucide-react';
import { ROLE_LABELS, Utilisateur } from '../domain/types';

interface LoginScreenProps {
  utilisateurs: Utilisateur[];
  onGoogleLogin: () => Promise<void>;
  onSelectTestAccount: (userId: string) => void;
  authLoading: boolean;
  authError: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  utilisateurs,
  onGoogleLogin,
  onSelectTestAccount,
  authLoading,
  authError,
}) => {
  const [selectedTestUserId, setSelectedTestUserId] = useState(utilisateurs[0]?.id || 'u-admin');

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Colonne de présentation sobre */}
        <div className="lg:col-span-5 bg-slate-900 text-white p-8 flex flex-col justify-between gap-8">
          <div className="space-y-4">
            <p className="text-xs font-medium tracking-wide text-teal-300">
              Plateforme Achats &amp; Stocks · Antananarivo
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-white [text-wrap:balance]">
              ApproFlow — Gestion centralisée des achats
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Traçabilité intégrale de la demande d’achat jusqu’à la distribution interne, avec valorisation au CUMP, rapprochement à trois voies et assistant IA métier.
            </p>
          </div>
          <div className="space-y-2 border-t border-slate-800 pt-5 text-xs text-slate-400">
            <p>Devise unique : Ariary (Ar) · Fuseau UTC+3</p>
            <p>Contrôle de rôle, horodatage et journal d’audit immuable</p>
          </div>
        </div>

        {/* Colonne d'accès */}
        <div className="lg:col-span-7 p-8 space-y-8">
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">Connexion Google (Workspace Cloud)</h2>
            <p className="text-sm text-slate-600">
              Authentifiez-vous avec votre compte Google vérifié pour synchroniser votre espace de travail dans Cloud Firestore.
            </p>
            {authError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                {authError}
              </div>
            )}
            <button
              type="button"
              onClick={onGoogleLogin}
              disabled={authLoading}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{authLoading ? 'Connexion en cours...' : 'Se connecter avec Google'}</span>
            </button>
          </div>

          <div className="border-t border-slate-200 pt-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">
                Accès rapide Recette (12 comptes de test métier)
              </h3>
              <p className="text-xs text-slate-600">
                Permet de tester la séparation des tâches sur les 8 rôles définis au cahier des charges.
              </p>
            </div>

            <div className="space-y-3">
              <label htmlFor="select-test-user" className="block text-xs font-medium text-slate-700">
                Sélectionner un compte utilisateur
              </label>
              <select
                id="select-test-user"
                value={selectedTestUserId}
                onChange={(e) => setSelectedTestUserId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {utilisateurs.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nom} — {u.roles.map((r) => ROLE_LABELS[r]).join(', ')} ({u.email})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => onSelectTestAccount(selectedTestUserId)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
              >
                <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Ouvrir l’espace avec ce compte</span>
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
