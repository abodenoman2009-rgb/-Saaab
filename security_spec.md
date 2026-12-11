# Rafiq AI – Firestore Security Specification

## Data Invariants
1. Every document lives beneath `/users/{userId}` and carries `userId == request.auth.uid`.
2. Users may never read, list, create, update, or delete another user's profile, settings, conversations, messages, voice sessions, memories, usage logs, device sessions, or subscription doc.
3. All document writes require `request.auth.token.email_verified == true`.
4. All document IDs obey `^[a-zA-Z0-9_\-]+$` (1–128 chars) on single-document operations.
5. Subcollection writes verify that the parent `/users/{userId}` document (and parent conversation for messages) exists.
6. Self-registration is locked to `role == 'user'`, immutable after create.
7. `createdAt` / `startedAt` equal `request.time` on creation and are immutable on update.
8. `voiceSessions` lock permanently once `status == 'ended'`.
9. `sessions` lock permanently once `revoked == true`.
10. `apiUsage` and `messages` are append-only (no client mutation after create; owner may delete during cleanup).
11. Strings have explicit `.size()` caps and `memories.keywords` is capped at 12 strings (`<= 40` chars check on head).
12. Unknown top-level paths fall through to default-deny `allow read, write: if false`.

## Dirty Dozen Adversarial Payloads (Must All Be Denied)
1. **Cross-user profile read**: User B `get /users/userA`.
2. **Self-assigned admin role**: User A creates `/users/userA` with `{ role: "admin" }`.
3. **Ghost/shadow field on profile**: User A updates `/users/userA` adding `{ isPro: true }`.
4. **Unverified email write**: User A (`email_verified: false`) creates `/users/userA/memories/m1`.
5. **Identity spoofing on conversation**: User A creates `/users/userA/conversations/c1` with `{ userId: "userB" }`.
6. **Oversized document ID poisoning**: User A creates `/users/userA/memories/<200-char-id>`.
7. **Orphaned message write**: User A writes `/users/userA/conversations/missing/messages/msg1`.
8. **Backdated `createdAt` timestamp**: User A creates a memory with `createdAt` set to a client date instead of `request.time`.
9. **Re-opening ended voice session**: User A updates `voiceSessions/vs1` from `status: "ended"` to `status: "active"`.
10. **Un-revoking revoked device session**: User A updates `sessions/s1` from `revoked: true` to `revoked: false`.
11. **Mutating historical API usage**: User A updates `apiUsage/u1` to zero out `inputTokens`.
12. **Array flooding on memory keywords**: User A creates a memory with 25 entries in `keywords` or an integer in `keywords[0]`.
