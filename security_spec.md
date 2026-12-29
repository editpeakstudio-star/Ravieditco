# RaviEditCo — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Every unmatched path in Firestore and Storage denies both reads and writes.
2. **Public Visibility Isolation**: Unauthenticated visitors may ONLY `get` or `list` documents in `/portfolioVideos` where `resource.data.status == 'visible'`. Hidden drafts are strictly readable only by verified admins.
3. **Admin-Only Mutations**: Only authenticated, email-verified **Google Sign-In** users (`sign_in_provider == 'google.com'`) matching one of the two approved admin emails (`ravi.editco8@gmail.com` or `editpeakstudio@gmail.com`) may create, update, or delete `/portfolioVideos` documents.
4. **No Self-Assigned or Third-Party Roles**: `/admins/{adminUid}` is locked (`allow read, write: if false;`) so no additional accounts can grant themselves or others admin access.
5. **Strict Schema & Bounds**: Every write validates exact allowed/required keys, string types, URL scheme patterns (`http://` or `https://`), numeric order range (`0..10000`), and enum values (`visible` | `hidden`).
6. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on create and remain unchanged on update. `updatedAt` must equal `request.time` on every create and update. `updatedBy` must equal `request.auth.uid`.
7. **ID Poisoning Guard**: Every single-document operation (`get`, `create`, `update`, `delete`) validates document IDs match `^[a-zA-Z0-9_\-]+$` with max length 128.
8. **PII Isolation**: No admin emails or PII are exposed via any public Firestore collection.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated create**: `POST /portfolioVideos/test-1` with no auth token.
2. **Unverified admin email spoof**: `POST /portfolioVideos/test-2` with `email: "ravi.editco8@gmail.com"`, `email_verified: false`.
3. **Non-Google provider spoof**: `POST /portfolioVideos/test-3` with `email: "ravi.editco8@gmail.com"`, `sign_in_provider: "password"`.
4. **Public read of hidden video**: `GET /portfolioVideos/hidden-1` where `status: "hidden"` with no auth token.
5. **Public blanket list query**: `LIST /portfolioVideos` with no `where('status', '==', 'visible')` filter.
6. **Shadow field injection on create**: Admin creates video with extra field `isAdmin: true`.
7. **Shadow field injection on update**: Admin updates video adding `featured: true` (outside `affectedKeys().hasOnly(...)`).
8. **Client-spoofed timestamp**: Admin creates video with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **Immutable `createdAt` overwrite**: Admin updates video changing `createdAt`.
10. **Dangerous URL scheme**: Admin saves `videoUrl: "javascript:alert(1)"`.
11. **Oversized ID poisoning**: Admin creates `/portfolioVideos/aaa...(200 chars)`.
12. **Self-promotion to admin**: Non-admin creates `/admins/{ownUid}` with `{ email, role: "admin", createdAt: request.time, addedBy: ownUid }`.
