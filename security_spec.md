# Pit Wall — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict User Isolation (PII & Academic Data)**: Every document under `users/{userId}` and all nested subcollections (`examAttempts`, `sections`, `questions`, `mistakes`, `strategies`, `dailyActivity`, `progressSummaries`) is strictly readable and writable only by the verified authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **No Enumeration of Users**: `list` on `/users` is strictly denied (`if false`).
3. **Owner & Parent Binding (Master Gate)**: Every `examAttempt` must specify `ownerUid == request.auth.uid` and require the parent `users/{userId}` document to exist. Every nested `section`, `question`, `mistake`, and `strategy` must specify `ownerUid == request.auth.uid`, `attemptId == {attemptId}`, and verify the parent `examAttempt` exists (using `exists()` or `existsAfter()` for atomic batch writes).
4. **Path ID Poisoning Protection**: All document IDs (`userId`, `attemptId`, `sectionId`, `questionId`, `mistakeId`, `strategyId`, `summaryId`, `activityDate`) are validated with `isValidId()` (<=128 chars, alphanumeric/underscore/hyphen) on single-document operations (`get`, `create`, `update`, `delete`).
5. **Strict Schema & Size Guards**: Every document uses an `isValid[Entity](data)` helper enforcing `hasAll`, `hasOnly`, exact types, numeric ranges (`maximumMarks > 0`, `marksObtained >= 0`, `marksObtained <= maximumMarks`), string `.size()` limits, and array `.size()` limits.
6. **Temporal Integrity & Immutability**: `createdAt == request.time` on creation, `updatedAt == request.time` on update, and `ownerUid`, `attemptId`, `uid`, `createdAt` are immutable on update.
7. **Terminal State Locking**: Once an `examAttempt` reaches `analysisStatus == 'completed'`, its validated marks, `attemptSummary`, and status cannot be altered via client updates.
8. **Secure List Queries**: Every `allow list` verifies `resource.data.ownerUid == request.auth.uid` directly without `get()` lookups.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Cross-user profile read**: User B attempts `get` on `/users/userA`.
2. **User directory scrape**: Authenticated User A attempts `list` on `/users`.
3. **Unverified email write**: Authenticated user with `email_verified: false` attempts `create` on `/users/{uid}`.
4. **Shadow field injection on profile**: User A attempts `create` on `/users/userA` with extra field `isAdmin: true`.
5. **Identity spoofing on examAttempt**: User A attempts `create` on `/users/userA/examAttempts/att-1` with `ownerUid: "userB"`.
6. **ID poisoning**: User A attempts `create` on `/users/userA/examAttempts/../../evil$id` or 200-char ID.
7. **Deterministic marks violation**: User A attempts `create` on `examAttempt` with `marksObtained: 95, maximumMarks: 80` or `maximumMarks: 0`.
8. **Timestamp forgery**: User A attempts `create` on `examAttempt` with a client-supplied past timestamp instead of `request.time`.
9. **Terminal state mutation**: User A attempts `update` on a `completed` examAttempt to inflate `marksObtained` or change `analysisStatus`.
10. **Orphaned subcollection write**: User A attempts `create` on `/users/userA/examAttempts/nonexistent/mistakes/m1`.
11. **Value poisoning on strategy update**: User A attempts `update` on `strategies/s1` setting `completed: "yes"` (invalid type) or mutating `priority`.
12. **Unbounded array / oversized string DoW**: User A attempts `create` on `examAttempt` with `limitations` array of 50 items or `examName` of 5000 chars.
