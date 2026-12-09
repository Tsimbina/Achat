import React from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  FileEdit,
  Ban,
  ShieldAlert,
} from 'lucide-react';

const STATUT_LIBELLES: Record<string, string> = {
  BROUILLON: 'Brouillon',
  SOUMISE: 'Soumise',
  SOUMIS: 'Soumis',
  APPROUVEE: 'Approuvée',
  APPROUVE: 'Approuvé',
  EN_TRAITEMENT: 'En traitement',
  CLOTUREE: 'Clôturée',
  CLOTURE: 'Clôturé',
  REJETEE: 'Rejetée',
  REJETE: 'Rejeté',
  ANNULEE: 'Annulée',
  ANNULE: 'Annulé',
  DEMANDE: 'Demandé',
  RECU: 'Reçu',
  RETENU: 'Retenu',
  NON_RETENU: 'Non retenu',
  EXPIRE: 'Expiré',
  PARTIELLEMENT_RECU: 'Partiellement reçu',
  SOLDE: 'Soldé',
  SOLDEE: 'Soldée',
  VALIDEE: 'Validée · À payer',
  VALIDE: 'Validé',
  EN_ATTENTE: 'En attente',
  EN_ATTENTE_APPROBATION: 'En attente d’approbation',
  LIBEREE: 'Libérée',
  RETOURNEE: 'Retournée',
  REBUT_A_APPROUVER: 'Rebut à approuver',
  REBUTEE: 'Rebutée',
  A_EXPEDIER: 'À expédier',
  EXPEDIE: 'Expédié',
  AVOIR_ATTENDU: 'Avoir attendu',
  PARTIELLEMENT_SERVI: 'Partiellement servi',
  SERVI: 'Servi',
  SAISIE: 'Saisie',
  EN_CONTROLE: 'En contrôle',
  PARTIELLEMENT_VALIDEE: 'Partiellement validée',
  BLOQUEE: 'Bloquée',
  PARTIELLEMENT_PAYEE: 'Partiellement payée',
  PREPARE: 'Préparé',
  EN_COURS: 'En cours',
  RAPPROCHE: 'Rapproché',
  ACTIF: 'Actif',
  BLOQUE: 'Bloqué',
  INACTIF: 'Inactif',
};

export function getStatutLibelle(statut: string): string {
  return STATUT_LIBELLES[statut] ?? statut;
}

export const StatusLabel: React.FC<{ statut: string }> = ({ statut }) => {
  const label = getStatutLibelle(statut);

  if (
    [
      'APPROUVEE',
      'APPROUVE',
      'RETENU',
      'SOLDE',
      'SOLDEE',
      'VALIDEE',
      'VALIDE',
      'SERVI',
      'LIBEREE',
      'CLOTUREE',
      'CLOTURE',
      'ACTIF',
    ].includes(statut)
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  if (
    [
      'SOUMISE',
      'SOUMIS',
      'EN_TRAITEMENT',
      'PARTIELLEMENT_RECU',
      'PARTIELLEMENT_SERVI',
      'PARTIELLEMENT_VALIDEE',
      'PARTIELLEMENT_PAYEE',
      'EN_CONTROLE',
      'EN_ATTENTE',
      'EN_ATTENTE_APPROBATION',
      'A_EXPEDIER',
      'EXPEDIE',
      'AVOIR_ATTENDU',
      'PREPARE',
      'EN_COURS',
      'RAPPROCHE',
      'RECU',
    ].includes(statut)
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  if (['REJETEE', 'REJETE', 'BLOQUEE', 'BLOQUE', 'REBUT_A_APPROUVER', 'REBUTEE'].includes(statut)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 whitespace-nowrap">
        {statut === 'BLOQUEE' || statut === 'BLOQUE' ? (
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{label}</span>
      </span>
    );
  }

  if (['ANNULEE', 'ANNULE', 'EXPIRE', 'INACTIF', 'NON_RETENU'].includes(statut)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
        <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  if (statut === 'BROUILLON' || statut === 'SAISIE') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap">
        <FileEdit className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};
