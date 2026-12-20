# House Construction Ledger

The production site stores the shared ledger in Supabase Postgres. The browser
checks for updates every five seconds while it is not editing a field or dialog.
Changes are saved through the Vercel API with a revision check. Independent edits
are merged when possible. Conflicting edits require a choice in the sync banner.

Anyone with the production link can read and edit the ledger, including deleting
entries. Add authentication before using the site for private records.

The database connection stays in Vercel environment variables. Preview deployments
cannot access the production ledger. Run `node scripts/init-db.js` with
`POSTGRES_URL` set to initialize a new database. Initialization preserves an
existing ledger.

If an older browser contains local data that differs from the shared ledger, the
sync banner offers a local backup on first load. Restore that JSON in Settings
only if you intend to replace the shared data.
