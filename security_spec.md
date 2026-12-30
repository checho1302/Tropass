# TroPass Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants
1. **Strict PII & Wallet Isolation**: `/users/{userId}` and all subcollections (`vehicles`, `credentials`, `transactions`, `notifications`) are strictly accessible only to the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`). No blanket `isSignedIn()` reads or lists exist.
2. **Master Gate Relational Sync**: Every subcollection write (`vehicles`, `credentials`, `transactions`, `notifications`) requires the parent `/users/{userId}` document to exist (via `existsAfter` on create, `exists` on get/update/delete). Creating a `VirtualCredential` also enforces `vehicleExistsAfter(userId, incoming().vehicleId)`.
3. **Permanent Auditable Credentials & Immutable Financial Ledger**: Documents in `/users/{userId}/credentials/{credentialId}` cannot be deleted (`allow delete: if false;`) and must be suspended instead. Documents in `/users/{userId}/transactions/{transactionId}` are append-only (`allow update, delete: if false;`).
4. **Honest Provider Activation Guard**: Clients cannot self-activate official physical RFID TAGs (`tagProviderStatus == 'CONFIRMED_BY_PROVIDER'` or vehicle `rfidStatus == 'ACTIVE'`) nor self-authorize optical ALPR (`alprProviderStatus == 'AUTHORIZED_ACTIVE'`) without prior authorized provider confirmation.
5. **Validation Blueprint Synchronicity**: Every string field enforces strict `.size()` bounds and regex patterns matching `firebase-blueprint.json` (Colombian plate `^[A-Z]{3}[0-9]{2}[0-9A-Z]$`, Credential ID `^TP-CO-[A-Z0-9]{4,18}$`, physical TAG reference `^(|[A-Z0-9\-]{6,32})$`).
6. **Action-Based Updates & Immortal Fields**: `uid`, `userId`, `ownerId`, `id`, `vehicleId`, `credentialCode`, and `createdAt` are immutable after creation. Every `allow update` begins with `isValid[Entity](incoming())` and enumerates exact `affectedKeys().hasOnly([...])` branches.
7. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`.

## 2. Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-User Profile Read (PII Leak)**: User B calls `get(/users/userA)` -> DENIED.
2. **Unverified Email Spoof**: Auth token with `email_verified: false` writes to `/users/userA` -> DENIED.
3. **Shadow Ghost Field Injection**: User A creates `/users/userA` with extra field `isAdmin: true` -> DENIED (`hasOnly` check).
4. **Negative Wallet Balance Poisoning**: User A updates `walletBalance: -50000` -> DENIED (`walletBalance >= 0`).
5. **Immortal Field Tampering**: User A updates `createdAt` or `uid` on `/users/userA` -> DENIED.
6. **Cross-User Vehicle Creation (Identity Spoofing)**: User A creates `/users/userA/vehicles/v1` with `userId: "userB"` -> DENIED.
7. **Invalid Colombian Plate Injection**: User A creates vehicle with `plate: "INVALID_PLATE_999"` -> DENIED (regex + size check).
8. **ID Poisoning Attack**: User A creates vehicle with 200-char doc ID containing spaces/symbols -> DENIED (`isValidId`).
9. **Credential Code Mutation**: User A attempts to alter `credentialCode` on existing vehicle or credential -> DENIED (not in update `affectedKeys`).
10. **Ledger Tampering (Update Transaction)**: User A tries to update `amount: 1` on a completed transaction -> DENIED (`allow update: if false`).
11. **Ledger Deletion (Delete Transaction)**: User A tries to delete a toll debit transaction -> DENIED (`allow delete: if false`).
12. **Timestamp Forgery**: User A creates a notification with backdated `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()` -> DENIED (`createdAt == request.time`).
13. **Simulated Official TAG Self-Activation**: Client attempts to create/update a `VirtualCredential` with `tagProviderStatus: "CONFIRMED_BY_PROVIDER"` or vehicle `rfidStatus: "ACTIVE"` -> DENIED.
14. **Simulated ALPR Self-Authorization**: Client attempts to set `alprProviderStatus: "AUTHORIZED_ACTIVE"` without provider authorization -> DENIED.
15. **Permanent Credential Deletion**: Client attempts to delete `/users/userA/credentials/cred_01` -> DENIED (`allow delete: if false`).
