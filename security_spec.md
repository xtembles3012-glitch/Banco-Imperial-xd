# BankEmpire Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}`, `/users/{userId}/accounts/{accountId}`, and `/users/{userId}/transfers/{transferId}` belongs strictly to `userId == request.auth.uid` with `email_verified == true` for writes.
2. **PII Isolation**: User email lives only in `/users/{userId}` with `allow get` restricted to `isOwner(userId)` and `allow list: if false`.
3. **No Overdrafts / Exact Integer Cents**: `balanceCents` is always an integer between `0` and `100000000000`. `amountCents` is always an integer between `1` and `100000000000`.
4. **Atomic Conservation of Funds**: A `transfer` record can only be created in the same atomic transaction/batch that decrements `fromAccountId.balanceCents` by exactly `amountCents` and increments `toAccountId.balanceCents` by exactly `amountCents`, with matching currency and `fromAccountId != toAccountId`.
5. **Immutable Ledger**: `/users/{userId}/transfers/{transferId}` denies all `update` and `delete` operations.
6. **Non-Zero Account Deletion Guard**: A bank account can only be deleted when `balanceCents == 0`.
7. **Server Timestamps**: `createdAt` and `updatedAt` must strictly equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (all MUST return PERMISSION_DENIED)
1. **Cross-user read**: Authenticated user `bob` tries `get /users/alice/accounts/acc-1`.
2. **Cross-user list**: Authenticated user `bob` tries `list /users/alice/accounts`.
3. **Unverified email write**: User with `email_verified: false` tries `create /users/alice/accounts/acc-1`.
4. **Shadow field on create**: `{ ownerId, name, accountNumber, accountType, currency, balanceCents: 1000, createdAt, updatedAt, isAdmin: true }`.
5. **Negative balance**: `{ balanceCents: -500 }` on account create or update.
6. **Float amount**: `{ amountCents: 100.5 }` on transfer create.
7. **Self-transfer**: `{ kind: "transfer", fromAccountId: "acc-1", toAccountId: "acc-1", amountCents: 1000 }`.
8. **Forged transfer (no balance update)**: Creating a `transfer` document without atomically updating both source and destination accounts.
9. **Cross-currency transfer**: Transferring from a `USD` account to an `EUR` account.
10. **Ledger tamper**: Calling `update` or `delete` on an existing `/users/alice/transfers/tx-1`.
11. **Delete funded account**: Deleting `/users/alice/accounts/acc-1` while `balanceCents > 0`.
12. **ID poisoning / oversized string**: Creating an account with a 150-char `accountId` or 500-char `name`.
