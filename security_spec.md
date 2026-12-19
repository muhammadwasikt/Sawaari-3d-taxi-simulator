# Sawari Firestore Feedback Security Specification

## 1. Data Invariants
- Collection `/feedback/{feedbackId}` holds anonymous player feedback entries with **zero PII** (no email, phone, address, or user credentials).
- Every document ID `{feedbackId}` must match `^[a-zA-Z0-9_-]+$` and be at most 128 characters.
- Required & allowed keys are strictly `['rating', 'category', 'message', 'cityId', 'vehicleId', 'createdAt']`.
- `rating` must be an integer between `1` and `5` inclusive.
- `category` must be one of `'bug'`, `'suggestion'`, `'general'`.
- `message` must be a string with length `5..1000`.
- `cityId` and `vehicleId` must be strings matching `^[a-zA-Z0-9_-]+$` with length `1..64`.
- `createdAt` must equal the Firestore server timestamp `request.time`.
- Feedback entries are **create-only** for players and **immutable** (`allow update: if false`).
- `get`, `list`, and `delete` on `/feedback` are strictly restricted to the verified owner (`request.auth.token.email_verified == true && request.auth.token.email == 'wasikhatri4@gmail.com'`).

## 2. "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Shadow/Ghost Field Injection**: `{ rating: 5, category: "general", message: "Nice game!", cityId: "karachi", vehicleId: "compact_taxi", createdAt: SERVER_TIME, isAdmin: true }`
2. **Missing Required Field**: `{ rating: 5, category: "bug", cityId: "karachi", vehicleId: "compact_taxi", createdAt: SERVER_TIME }`
3. **Rating Out of Range (High)**: `{ rating: 9, category: "general", message: "Great game!", cityId: "karachi", vehicleId: "compact_taxi", createdAt: SERVER_TIME }`
4. **Rating Out of Range (Zero/Float)**: `{ rating: 3.5, category: "general", message: "Great game!", cityId: "karachi", vehicleId: "compact_taxi", createdAt: SERVER_TIME }`
5. **Invalid Category Enum**: `{ rating: 4, category: "spam", message: "Buy now!", cityId: "karachi", vehicleId: "compact_taxi", createdAt: SERVER_TIME }`
6. **Message Too Short**: `{ rating: 4, category: "bug", message: "hi", cityId: "karachi", vehicleId: "compact_taxi", createdAt: SERVER_TIME }`
7. **Message Oversized (>1000 chars)**: `{ rating: 4, category: "bug", message: "a".repeat(1001), cityId: "karachi", vehicleId: "compact_taxi", createdAt: SERVER_TIME }`
8. **ID Poisoning (invalid characters / >128 chars)**: document path `/feedback/bad$$id!` or 150-char ID.
9. **Spoofed Client Timestamp**: `{ rating: 5, category: "general", message: "Valid text", cityId: "karachi", vehicleId: "compact_taxi", createdAt: "2020-01-01T00:00:00Z" }`
10. **Unverified Admin Email Spoof on List/Get**: `auth.token = { email: "wasikhatri4@gmail.com", email_verified: false }` attempting `list /feedback`.
11. **Public Read/Scraping Attempt**: unauthenticated or non-owner user attempting `get /feedback/abc` or `list /feedback`.
12. **Mutation / Tampering Attempt**: any user (including admin) attempting `update /feedback/abc` to alter `message` or `rating`.
