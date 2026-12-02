# Security Specification — Práctica Administrativa (Firestore)

## 1. Data Invariants
1. **Owner-Only Private Progress**: Each `/users/{userId}` document belongs exclusively to `request.auth.uid == userId` and is never readable or listable by other users.
2. **Master Gate on Attempts**: Every attempt in `/users/{userId}/attempts/{attemptId}` requires an existing parent `/users/{userId}` document owned by `request.auth.uid`.
3. **Immutability of Attempts**: Once created, an attempt record cannot be altered or deleted (`allow update, delete: if false`).
4. **Approval Integrity**: An attempt cannot set `approved: true` unless `score == 100`.
5. **Verified Identity**: All writes require `request.auth.token.email_verified == true`.
6. **Temporal Integrity**: `createdAt` and `updatedAt` must strictly equal `request.time`.
7. **Strict Schema & Size Bounds**: No ghost/shadow fields (`hasOnly`), strict `.size()` caps on every string and array (`<= 40` levels, `<= 1200` chars feedback), and `isValidId` regex on all path IDs.

## 2. The "Dirty Dozen" Payloads (All MUST Return PERMISSION_DENIED)
Automated in `tests/rules/firestore.rules.test.ts` (run with `npm run test:rules`).

1. **Shadow Field Injection on Progress Create**: Adding `isAdmin: true` to `/users/{uid}`.
2. **Cross-User Read Attempt**: User B attempting `get` on `/users/userA`.
3. **Blanket User List Scraping**: Any authenticated user attempting `list` on `/users`.
4. **Unverified Email Write**: User with `email_verified: false` creating `/users/{uid}`.
5. **Identity Spoofing in Payload**: User A writing `userId: "userB"` inside `/users/userA`.
6. **Client-Forged Timestamp**: Setting `createdAt` to a client timestamp instead of `request.time`.
7. **ID Poisoning**: Creating an attempt with a 200-char ID or invalid characters (`../evil`).
8. **Orphaned Attempt Write**: Creating `/users/{uid}/attempts/att1` before `/users/{uid}` exists.
9. **Approval Cheat**: Creating an attempt with `score: 60, approved: true`.
10. **Immutable Field Tampering**: Updating `createdAt` or `userId` on `/users/{uid}`.
11. **Attempt History Modification**: Attempting `update` on `/users/{uid}/attempts/att1` to raise score to 100.
12. **Array Overflow (DoW)**: Submitting `unlockedLevels` with 45 items (`> 40`) or `feedback` with 2000 characters (`> 1200`).
