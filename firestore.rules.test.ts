/**
 * TroPass Firestore Security Rules — Phase 0 Dirty Dozen Verification Suite
 * Defines adversarial payloads and expected PERMISSION_DENIED assertions
 * against the Eight Pillars security specification in security_spec.md.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  actorUid: string;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Cross-User Profile PII Read',
    actorUid: 'user_attacker',
    emailVerified: true,
    operation: 'get',
    path: '/users/user_victim',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Unverified Email Spoof Write',
    actorUid: 'user_victim',
    emailVerified: false,
    operation: 'create',
    path: '/users/user_victim',
    payload: { uid: 'user_victim', fullName: 'Spoofed', walletBalance: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Shadow Ghost Field Injection (isAdmin)',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'create',
    path: '/users/user_victim',
    payload: { uid: 'user_victim', isAdmin: true, walletBalance: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Negative Wallet Balance Poisoning',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'update',
    path: '/users/user_victim',
    payload: { walletBalance: -50000 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Immortal Field Tampering (uid mutation)',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'update',
    path: '/users/user_victim',
    payload: { uid: 'user_attacker' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Cross-User Vehicle Identity Spoofing',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'create',
    path: '/users/user_victim/vehicles/veh_01',
    payload: { id: 'veh_01', userId: 'user_other', plate: 'ABC123' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Invalid Colombian Plate Injection',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'create',
    path: '/users/user_victim/vehicles/veh_02',
    payload: { id: 'veh_02', userId: 'user_victim', plate: 'INVALID999' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Document ID Poisoning Attack',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'create',
    path: '/users/user_victim/vehicles/bad id with spaces $$!!',
    payload: { id: 'bad id with spaces $$!!', userId: 'user_victim', plate: 'ABC123' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Virtual Credential Code Mutation',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'update',
    path: '/users/user_victim/vehicles/veh_01',
    payload: { credentialCode: 'TP-CO-HACKED01' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Immutable Financial Ledger Update',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'update',
    path: '/users/user_victim/transactions/tx_01',
    payload: { amount: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Immutable Financial Ledger Delete',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'delete',
    path: '/users/user_victim/transactions/tx_01',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Timestamp Forgery on Notification Create',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'create',
    path: '/users/user_victim/notifications/notif_01',
    payload: { id: 'notif_01', userId: 'user_victim', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-13',
    name: 'Forged Official TAG Provider Confirmation',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'update',
    path: '/users/user_victim/credentials/cred_01',
    payload: { tagProviderStatus: 'CONFIRMED_BY_PROVIDER' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-14',
    name: 'Forged Optical ALPR Provider Authorization',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'update',
    path: '/users/user_victim/credentials/cred_01',
    payload: { alprProviderStatus: 'AUTHORIZED_ACTIVE' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-15',
    name: 'Permanent Virtual Credential Deletion Attempt',
    actorUid: 'user_victim',
    emailVerified: true,
    operation: 'delete',
    path: '/users/user_victim/credentials/cred_01',
    expected: 'PERMISSION_DENIED',
  },
];
