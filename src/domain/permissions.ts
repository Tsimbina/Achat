import { ProcurementState, ROLE_LABELS, RoleCode, Utilisateur } from './types';
import { getRolesEffectifs } from './engine';

export type NavTab =
  | 'dashboard'
  | 'demandes'
  | 'proformas'
  | 'receptions'
  | 'stock'
  | 'factures'
  | 'emails'
  | 'ia'
  | 'admin';

export type IaSubTab = 'assistant' | 'extraction' | 'reappro' | 'tabulaire' | 'email';
export type StockSubTab = 'distributions' | 'stock' | 'inventaires';

const NAV_ORDER: NavTab[] = [
  'dashboard',
  'demandes',
  'proformas',
  'receptions',
  'stock',
  'factures',
  'emails',
  'ia',
  'admin',
];

const ROLE_TAB_MAP: Record<RoleCode, NavTab[]> = {
  DEMANDEUR: ['dashboard', 'demandes', 'stock', 'ia'],
  CHEF_SERVICE: ['dashboard', 'demandes', 'proformas', 'stock', 'ia'],
  ACHAT: ['dashboard', 'demandes', 'proformas', 'receptions', 'stock', 'factures', 'emails', 'ia', 'admin'],
  MAGASINIER: ['dashboard', 'demandes', 'receptions', 'stock', 'ia'],
  CONTROLEUR_QUALITE: ['dashboard', 'receptions', 'stock'],
  COMPTABLE: ['dashboard', 'factures', 'emails', 'ia'],
  FINANCE: ['dashboard', 'demandes', 'proformas', 'stock', 'factures', 'emails', 'ia', 'admin'],
  ADMIN: [...NAV_ORDER],
};

const ROLE_IA_SUBTAB_MAP: Record<RoleCode, IaSubTab[]> = {
  DEMANDEUR: ['assistant'],
  CHEF_SERVICE: ['assistant'],
  ACHAT: ['assistant', 'extraction', 'reappro', 'tabulaire', 'email'],
  MAGASINIER: ['assistant', 'extraction', 'reappro'],
  CONTROLEUR_QUALITE: [],
  COMPTABLE: ['extraction', 'tabulaire', 'email'],
  FINANCE: ['assistant', 'extraction', 'email'],
  ADMIN: ['assistant', 'extraction', 'reappro', 'tabulaire', 'email'],
};

const ROLE_STOCK_SUBTAB_MAP: Record<RoleCode, StockSubTab[]> = {
  DEMANDEUR: ['distributions', 'stock'],
  CHEF_SERVICE: ['distributions', 'stock'],
  ACHAT: ['distributions', 'stock'],
  MAGASINIER: ['distributions', 'stock', 'inventaires'],
  CONTROLEUR_QUALITE: ['stock'],
  COMPTABLE: [],
  FINANCE: ['stock', 'inventaires'],
  ADMIN: ['distributions', 'stock', 'inventaires'],
};

function hasAnyEffectiveRole(state: ProcurementState, user: Utilisateur, allowed: RoleCode[]): boolean {
  const { roles } = getRolesEffectifs(state, user);
  return roles.some((r) => allowed.includes(r));
}

export function getAllowedNavTabs(state: ProcurementState, user: Utilisateur): NavTab[] {
  const { roles } = getRolesEffectifs(state, user);
  const allowed = new Set<NavTab>(['dashboard']);
  for (const role of roles) {
    for (const tab of ROLE_TAB_MAP[role] || []) {
      allowed.add(tab);
    }
  }
  return NAV_ORDER.filter((tab) => allowed.has(tab));
}

export function canAccessNavTab(state: ProcurementState, user: Utilisateur, tab: NavTab): boolean {
  return getAllowedNavTabs(state, user).includes(tab);
}

export function resolveActiveTabForUser(
  state: ProcurementState,
  user: Utilisateur,
  currentTab: NavTab
): NavTab {
  const allowed = getAllowedNavTabs(state, user);
  if (allowed.includes(currentTab)) return currentTab;
  return allowed[0] || 'dashboard';
}

export function getWorkspaceTitleForUser(state: ProcurementState, user: Utilisateur): string {
  const primary = user.roles[0];
  const base = primary ? `Espace ${ROLE_LABELS[primary]}` : 'Espace ApproFlow';
  const { roles } = getRolesEffectifs(state, user);
  const delegatedExtra = roles.filter((r) => !user.roles.includes(r));
  if (delegatedExtra.length > 0) {
    return `${base} (+ délégation ${delegatedExtra.map((r) => ROLE_LABELS[r]).join(', ')})`;
  }
  return base;
}

export function getAllowedIaSubTabs(state: ProcurementState, user: Utilisateur): IaSubTab[] {
  const { roles } = getRolesEffectifs(state, user);
  const order: IaSubTab[] = ['assistant', 'extraction', 'reappro', 'tabulaire', 'email'];
  const allowed = new Set<IaSubTab>();
  for (const role of roles) {
    for (const st of ROLE_IA_SUBTAB_MAP[role] || []) {
      allowed.add(st);
    }
  }
  return order.filter((st) => allowed.has(st));
}

export function getAllowedStockSubTabs(state: ProcurementState, user: Utilisateur): StockSubTab[] {
  const { roles } = getRolesEffectifs(state, user);
  const order: StockSubTab[] = ['distributions', 'stock', 'inventaires'];
  const allowed = new Set<StockSubTab>();
  for (const role of roles) {
    for (const st of ROLE_STOCK_SUBTAB_MAP[role] || []) {
      allowed.add(st);
    }
  }
  return order.filter((st) => allowed.has(st));
}

export function canCreateDa(state: ProcurementState, user: Utilisateur): boolean {
  return hasAnyEffectiveRole(state, user, [
    'DEMANDEUR',
    'CHEF_SERVICE',
    'ACHAT',
    'MAGASINIER',
    'FINANCE',
    'ADMIN',
  ]);
}

export function canReceiveGoods(state: ProcurementState, user: Utilisateur): boolean {
  return hasAnyEffectiveRole(state, user, ['MAGASINIER', 'ADMIN']);
}

export function canDecideQuarantine(state: ProcurementState, user: Utilisateur): boolean {
  return hasAnyEffectiveRole(state, user, ['CONTROLEUR_QUALITE', 'ADMIN']);
}

export function canApproveRebut(state: ProcurementState, user: Utilisateur): boolean {
  return hasAnyEffectiveRole(state, user, ['ADMIN']);
}

export function canApproveDistribution(state: ProcurementState, user: Utilisateur): boolean {
  return hasAnyEffectiveRole(state, user, ['CHEF_SERVICE', 'ACHAT', 'ADMIN']);
}

export function canServeDistribution(state: ProcurementState, user: Utilisateur): boolean {
  return hasAnyEffectiveRole(state, user, ['MAGASINIER', 'ADMIN']);
}

export function canApproveOrCountInventaire(state: ProcurementState, user: Utilisateur): boolean {
  return hasAnyEffectiveRole(state, user, ['MAGASINIER', 'FINANCE', 'ADMIN']);
}
