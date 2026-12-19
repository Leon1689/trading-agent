# trading agent · 加密回执

This isolated worker delivers short-lived, fixed-size encrypted pairing receipts. It never accepts a desktop invitation, a user-entered number, an Apple subscription in plaintext, a callback address, an account, a notification or a trade instruction. No other trading agent service runs here.

The phone deposits an opaque envelope indexed by a one-way digest. The desktop proves possession of its preimage. The worker checks expiry and clears the box in one transaction. Expired slots are inaccessible and are swept on the next valid operation. Provider logs, backups and database recovery may outlive the five-minute availability window. Use the offline QR path to avoid the relay entirely.

The request rate check is a per-isolate load limit. Authorization comes from a high-entropy lookup capability, the desktop's ephemeral decryption key and separate human confirmation. The service may be unavailable. No endpoint lists data.

Run `node --test test-receipt.mjs` on Node 24 or later. Bind D1 as DB and apply the migration in drizzle once. No runtime secrets are needed.
