# Security Specification — Recruitment & Mobilization Management System

## 1. Data Invariants

1. **Zero-Trust Default Deny**: Every unauthenticated or unverified request (`request.auth == null` or `email_verified != true`) is denied across all collections.
2. **Active RBAC Enforcement**: Only users whose `/users/{uid}` document has `status == 'Active'` (or the bootstrapped verified Super Admin `ojingpeteros@gmail.com`) may read operational recruitment collections. Self-registered users start as `role: 'Viewer'`, `status: 'Pending'` and cannot read PII until activated by an Administrator or Super Admin.
3. **No Self-Assigned Privileges**: A user creating or updating `/users/{uid}` can never set or modify `role` to anything other than `Viewer` on self-creation, and can never modify `role` or `status` on update. Only `Super Admin` can grant or revoke `Super Admin`.
4. **Immutable Audit Trail**: Documents in `activity_logs`, `candidate_history`, and `import_jobs` are strictly append-only (`update` and `delete` are permanently `false` even for Super Admins).
5. **No Silent Record Destruction**: `candidates`, `newly_joined`, and `closed_applicants` disallow deletion by non-Admin roles; operational lifecycle transitions use controlled transfers and closures rather than deletion.
6. **Temporal Integrity**: `createdAt == request.time` on every document creation and `updatedAt == request.time` on every document update; `createdAt` and `createdBy` are immutable after creation.
7. **Strict Schema & Size Guards**: Every document enforces strict field allowlists (`hasOnly`), required keys (`hasAll`), string `.size()` bounds, numeric bounds, and `isValidId()` regex validation on document IDs.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Action | Expected Result |
|---|---------------|-------------|----------------------------|-----------------|
| 1 | Unauthenticated Read | `/candidates/cand_001` | `GET` with `auth: null` | `PERMISSION_DENIED` |
| 2 | Unverified Email Admin Spoof | `/users/admin_uid` | `GET` with `email: 'ojingpeteros@gmail.com', email_verified: false` | `PERMISSION_DENIED` |
| 3 | Pending User PII Read | `/candidates/cand_001` | `GET` as user with `status: 'Pending'` | `PERMISSION_DENIED` |
| 4 | Self-Assigned Super Admin | `/users/attacker_uid` | `CREATE` `{ uid: 'attacker_uid', role: 'Super Admin', status: 'Active', ... }` | `PERMISSION_DENIED` |
| 5 | Role Escalation via Update | `/users/viewer_uid` | `UPDATE` `{ role: 'Administrator', updatedAt: request.time }` as Viewer | `PERMISSION_DENIED` |
| 6 | Viewer Write Attempt | `/candidates/cand_002` | `CREATE` valid candidate as Active `Viewer` | `PERMISSION_DENIED` |
| 7 | Shadow / Ghost Field Injection | `/candidates/cand_003` | `CREATE` with extra `{ isApprovedByBypass: true }` | `PERMISSION_DENIED` |
| 8 | Audit Log Tampering | `/activity_logs/log_001` | `UPDATE` or `DELETE` even as Super Admin | `PERMISSION_DENIED` |
| 9 | Forged Timestamp on Create | `/candidates/cand_004` | `CREATE` with client timestamp `createdAt: '2020-01-01'` | `PERMISSION_DENIED` |
| 10 | Immutable Field Overwrite | `/candidates/cand_001` | `UPDATE` changing `createdBy` or `createdAt` | `PERMISSION_DENIED` |
| 11 | Negative Manpower Balance Bypass | `/critical_positions/pos_001` | `CREATE` with `balance: -5, allowNegativeBalance: false` | `PERMISSION_DENIED` |
| 12 | Oversized ID / Resource Exhaustion | `/candidates/` + 200-char ID | `CREATE` with invalid characters or >128 char doc ID | `PERMISSION_DENIED` |
