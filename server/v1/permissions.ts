export const ALL_V1_SCOPES = [
  'users:read',
  'users:write',
  'users:admin',
  'vehicles:read',
  'vehicles:write',
  'credentials:read',
  'credentials:write',
  'balances:read',
  'recharges:read',
  'recharges:write',
  'transactions:read',
  'transactions:write',
  'tolls:read',
  'tolls:charge',
  'notifications:read',
  'notifications:write',
  'api_keys:manage',
  'webhooks:manage',
  'audit:read',
  'partner:nomelavo:read',
  'partner:nomelavo:write',
  'partner:nomelavo:events',
] as const;

export type V1Scope = (typeof ALL_V1_SCOPES)[number];

export const NOMELAVO_DEFAULT_SCOPES: V1Scope[] = [
  'partner:nomelavo:read',
  'partner:nomelavo:events',
  'tolls:read',
  'vehicles:read',
  'credentials:read',
];

export const ROLE_DEFAULT_SCOPES: Record<string, V1Scope[]> = {
  user: [
    'users:read',
    'users:write',
    'vehicles:read',
    'vehicles:write',
    'credentials:read',
    'credentials:write',
    'balances:read',
    'recharges:read',
    'recharges:write',
    'transactions:read',
    'transactions:write',
    'tolls:read',
    'tolls:charge',
    'notifications:read',
    'notifications:write',
    'api_keys:manage',
    'webhooks:manage',
    'audit:read',
    'partner:nomelavo:read',
    'partner:nomelavo:write',
    'partner:nomelavo:events',
  ],
  fleet_manager: [
    'users:read',
    'users:write',
    'vehicles:read',
    'vehicles:write',
    'credentials:read',
    'credentials:write',
    'balances:read',
    'recharges:read',
    'recharges:write',
    'transactions:read',
    'transactions:write',
    'tolls:read',
    'tolls:charge',
    'notifications:read',
    'notifications:write',
    'api_keys:manage',
    'webhooks:manage',
    'audit:read',
    'partner:nomelavo:read',
    'partner:nomelavo:write',
    'partner:nomelavo:events',
  ],
  admin: [...ALL_V1_SCOPES],
  super_admin: [...ALL_V1_SCOPES],
  operations_admin: [...ALL_V1_SCOPES],
  finance_admin: [...ALL_V1_SCOPES],
  support_agent: [
    'users:read',
    'vehicles:read',
    'credentials:read',
    'balances:read',
    'transactions:read',
    'tolls:read',
    'notifications:read',
    'notifications:write',
    'audit:read',
  ],
  auditor: [
    'users:read',
    'vehicles:read',
    'credentials:read',
    'balances:read',
    'recharges:read',
    'transactions:read',
    'tolls:read',
    'notifications:read',
    'audit:read',
  ],
};

export const INITIAL_ADMIN_EMAIL = 'sergiostevenrodriguezleon@gmail.com';

export function resolveScopesForRole(role: string): V1Scope[] {
  return ROLE_DEFAULT_SCOPES[role] ?? ROLE_DEFAULT_SCOPES['user'];
}

export function isValidScope(scope: string): scope is V1Scope {
  return (ALL_V1_SCOPES as readonly string[]).includes(scope);
}

export function intersectAllowedScopes(requested: string[], allowed: string[]): string[] {
  const allowedSet = new Set(allowed);
  return Array.from(new Set(requested.filter((s) => isValidScope(s) && allowedSet.has(s))));
}
