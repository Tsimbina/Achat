import React from 'react';
import { MailCheck, X } from 'lucide-react';

interface EmailConfirmModalProps {
  open: boolean;
  to: string;
  subject: string;
  body: string;
  sending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const EmailConfirmModal: React.FC<EmailConfirmModalProps> = ({
  open,
  to,
  subject,
  body,
  sending,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-email-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MailCheck className="w-5 h-5 text-teal-700 shrink-0" aria-hidden="true" />
            <h2 id="confirm-email-title" className="text-base font-semibold text-slate-900">
              Confirmer l’envoi de l’e-mail
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={sending}
            aria-label="Fermer la confirmation"
            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-sm">
          <p className="text-xs text-slate-600">
            Vérifiez les informations ci-dessous avant d’expédier ce message depuis votre boîte Gmail.
          </p>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2 text-xs">
            <div className="flex gap-2">
              <span className="font-semibold text-slate-600 w-16 shrink-0">À :</span>
              <span className="font-mono text-slate-900 break-all">{to}</span>
            </div>
            <div className="flex gap-2">
              <span className="font-semibold text-slate-600 w-16 shrink-0">Objet :</span>
              <span className="font-medium text-slate-900">{subject}</span>
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg p-3 max-h-48 overflow-y-auto bg-white">
            <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">{body}</p>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={sending}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg disabled:opacity-60"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={sending}
            className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60"
          >
            {sending ? 'Envoi en cours...' : 'Confirmer et envoyer'}
          </button>
        </div>
      </div>
    </div>
  );
};
