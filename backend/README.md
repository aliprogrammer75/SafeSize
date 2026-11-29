# SafeSize Go backend — isolated preview

This is a standalone read-only market API, not a production replacement for WordPress.
Run from this directory: go test -race ./...; go vet ./...; go run .
PORT defaults to 8080. Docker builds and tests the server.
GET /healthz reports process health; /readyz requires a valid fresh Bitunix snapshot.
GET /v1/market/tickers[?symbol=BTCUSDT] uses a shared 5-second REST polling cache; expired data is rejected after 30 seconds.
No account data, credentials, trade operations, push tokens, or Firebase private keys are stored by this preview.
The exact-decimal alert predicate is implemented and tested but intentionally not wired to notification delivery.
The SQL migration is a proposal, not an applied database or a claim of production-ready schema.

Migration order:
1. Validate staging market API and live upstream access, then add persistent upstream WebSocket and reconnect/backfill.
2. Provision dedicated PostgreSQL with backups and review schema. Implement authenticated account migration using a controlled, authorized identity bridge; never export passwords or exchange credentials into a public repository.
3. Implement revision-checked alert CRUD, transactionally create one event per rule revision, persistent outbox with retries, per-device delivery and FCM HTTP v1. Keep credentials in server-side secret storage only.
4. Add WebSocket client API, sync, journal and account migration tests. Keep existing web/app pointed at WordPress until validated.
5. Run real Android and web alert tests, including background operation; deploy on always-on infrastructure and switch clients gradually with rollback.
Free preview hosting may sleep and is NOT suitable for continuous price-alert delivery.
