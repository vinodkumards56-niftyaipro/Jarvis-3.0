# Jarvis Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Owner Isolation**: Every user profile (`/users/{userId}`), synced memory record (`/users/{userId}/memoryItems/{itemId}`), and audit log (`/users/{userId}/auditLogs/{logId}`) is strictly readable and writable only by the verified authenticated owner whose `request.auth.uid == userId`.
2. **Master Gate Parent Existence**: No `memoryItems` or `auditLogs` document may be created unless the parent `/users/{userId}` document exists.
3. **Immutable Audit Trail**: `auditLogs` entries can be created and read by the verified owner, and deleted only on explicit user account reset, but NEVER updated (`allow update: if false`).
4. **Terminal State Lock**: Any `memoryItems` record with `status == 'archived'` is locked from further client mutations.
5. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on create and update.
6. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/u1/memoryItems/m1` with `auth: null`.
2. **Cross-Tenant Read**: User `u2` attempts `GET /users/u1/memoryItems/m1`.
3. **Cross-Tenant List**: User `u2` attempts `LIST /users/u1/memoryItems` without matching `ownerId`.
4. **Identity Spoofing on Create**: User `u1` creates `/users/u1/memoryItems/m1` with `{ ownerId: "u2", ... }`.
5. **Unverified Email Write**: User `u1` with `email_verified: false` attempts to create `/users/u1`.
6. **Shadow Ghost Field Injection**: User `u1` adds `{ isAdmin: true }` to `/users/u1` or `/users/u1/memoryItems/m1`.
7. **ID Poisoning**: Creating a document with ID containing invalid chars or >128 chars (`"../../../etc/passwd"`).
8. **Denial-of-Wallet Oversized String**: Creating a `MemoryRecord` with `content` > 8000 characters or `title` > 200 characters.
9. **Unbounded Array Attack**: Creating a `MemoryRecord` with `tags` array containing > 10 entries or non-string element `[123]`.
10. **Client Timestamp Forgery**: Creating a `MemoryRecord` with a backdated `createdAt` instead of `serverTimestamp()`.
11. **Immutable Audit Tampering**: User `u1` attempts `UPDATE /users/u1/auditLogs/a1` to change `outcome` from `blocked` to `allowed`.
12. **Terminal State Violation**: User `u1` attempts `UPDATE` on a `MemoryRecord` whose existing `status` is `'archived'`.
