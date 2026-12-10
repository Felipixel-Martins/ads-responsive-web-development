# Security Specification — Barbearia Studio

## 1. Data Invariants
1. **Zero Public PII**: No unauthenticated or non-admin user may read `customers`, `appointments`, `cancellation_tokens`, `sales`, `payments`, `expenses`, `stock_movements`, `notification_jobs`, `notification_logs`, or `audit_logs` directly from Firestore.
2. **Server-Authoritative Public Endpoints**: All public booking queries, availability calculations, booking creation, and token-based cancellations pass exclusively through Express `/api/public/*` endpoints backed by `firebase-admin`, returning only sanitized non-PII slots or the caller's own booking confirmation receipt.
3. **Immutable Audit & Stock Ledgers**: `stock_movements`, `audit_logs`, and `cancellation_tokens` cannot be overwritten or deleted from client SDKs.
4. **Verified Admin Only**: Direct Firestore access is strictly restricted to verified admin users (`request.auth.token.email_verified == true` and bootstrapped owner email or presence in `/admins/{uid}`).
5. **Strict Key Allowlisting & Length Bounds**: Every client-accessible Firestore rule enforces `isValidId()`, key allowlisting (`hasAll`/`hasOnly`), type assertions, and `.size()` caps.

## 2. "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Customer Scrape**: `GET /customers` without auth -> `PERMISSION_DENIED`.
2. **Unauthenticated Appointment List Scrape**: `LIST /appointments` without auth -> `PERMISSION_DENIED`.
3. **Non-Admin Signed-In Read of PII**: Signed-in non-admin `GET /customers/c1` -> `PERMISSION_DENIED`.
4. **Email Spoofing (`email_verified: false`)**: Admin email with `email_verified: false` attempting `GET /services/s1` or `WRITE /services/s1` -> `PERMISSION_DENIED`.
5. **Self-Assigned Admin Escalation**: Non-admin attempting `CREATE /admins/{myUid}` with `role: "admin"` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection on Service**: Admin attempting `CREATE /services/s1` with extra `shadowField: true` -> `PERMISSION_DENIED`.
7. **ID Poisoning (Oversized ID)**: Admin attempting `CREATE /services/{200-char-invalid-id}` -> `PERMISSION_DENIED`.
8. **Negative Price / Stock Injection**: Admin attempting `CREATE /products/p1` with `priceCents: -100` or `stockQuantity: -5` -> `PERMISSION_DENIED`.
9. **Audit Log Tampering**: Even an admin attempting `UPDATE` or `DELETE` on `/audit_logs/{logId}` -> `PERMISSION_DENIED`.
10. **Stock Movement Deletion**: Attempting `DELETE /stock_movements/{id}` -> `PERMISSION_DENIED`.
11. **Cancellation Token Enumeration**: Unauthenticated or non-admin attempting `LIST /cancellation_tokens` -> `PERMISSION_DENIED`.
12. **Timestamp Spoofing on Admin Write**: Creating a service with `createdAt != request.time` (when using server timestamp rules) or invalid string length > 40 -> `PERMISSION_DENIED`.
