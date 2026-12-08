# FluxGram — Firestore Security Specification (Phase 0)

## Data Invariants

1. **Private User PII**: `/users/{userId}` documents can only be read, created, or updated by the verified authenticated owner (`request.auth.uid == userId`). Role is strictly locked to `'owner'`.
2. **Account Ownership**: `/instagramAccounts/{accountId}` documents belong strictly to `ownerId == request.auth.uid`. Users can only list, read, create, update, or delete their own connected accounts.
3. **Lead Relational Integrity**: Every `/leads/{leadId}` must reference an existing `/instagramAccounts/{instagramAccountId}` owned by `request.auth.uid`.
4. **Temporal & Schema Integrity**: `createdAt` equals `request.time` on creation and is immutable on update; `updatedAt` equals `request.time` on every write; unknown shadow fields are rejected via strict `hasAll`/`hasOnly` and `affectedKeys().hasOnly()`.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Unverified Email Write**: Creating `/users/{uid}` when `request.auth.token.email_verified == false`.
2. **Role Escalation**: Creating `/users/{uid}` with `role: "admin"`.
3. **Cross-Tenant PII Read**: Reading `/users/{otherUid}` as a different authenticated user.
4. **Shadow Field Injection (User)**: Creating `/users/{uid}` with extra field `isAdmin: true`.
5. **Owner Spoofing (Account)**: Creating `/instagramAccounts/acc_1` with `ownerId: "victim_uid"`.
6. **ID Poisoning**: Creating `/instagramAccounts/bad..id$%` or a 200-char ID.
7. **Denial-of-Wallet String Bloat**: Creating `/instagramAccounts/acc_1` with a 5KB `username`.
8. **Immutable Field Tampering**: Updating `/instagramAccounts/acc_1` to change `createdAt` or `ownerId`.
9. **Client Timestamp Forgery**: Creating `/instagramAccounts/acc_1` with a backdated `createdAt`.
10. **Orphaned Lead Creation**: Creating `/leads/lead_1` pointing to a non-existent or another user's `instagramAccountId`.
11. **Unbounded Tags Array**: Creating `/leads/lead_1` with 15 tags (`tags.size() > 10`).
12. **Terminal State Mutation**: Updating a `/leads/lead_1` document whose `status` is already `'archived'` without unarchiving via allowed transition, or mutating non-allowlisted fields.
