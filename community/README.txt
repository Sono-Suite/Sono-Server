Sono-Server community backend update

Copy auth.js, sonolus.js, database.js, models.js to your project's community/ directory.
Only auth.js and sonolus.js have functional changes. The database.js and models.js copies are unchanged from your uploads.
Copy backup-community.js to community/ as a separate maintenance command.

Before deploying:
1. Back up your existing data/community.sqlite (and WAL/SHM files if present; for live databases use a consistent SQLite backup rather than copying only the .sqlite file).
2. Back up your original community/ files.
3. Stop Sono-Server, replace auth.js and sonolus.js, then restart.
4. Test native Sonolus reauthentication after a newly issued session expires (30 minutes), like/unlike, comments, and deletion with two distinct accounts.
5. Create an online SQLite snapshot: node community/backup-community.js
6. Store backups off the server and periodically test restoring them to a separate test instance.

Notes:
- Existing 30-day sessions retain their original expiration; new sessions last 30 minutes.
- Expired sessions are cleaned up on authentication at most once per hour per process.
- Comments are rate limited to 1 per 10 seconds and 30 per hour per user, with same-level duplicate detection within 1 hour.
- In-process comment serialization does not coordinate multiple Node processes or hosts.
- Rate-limit HTTP statuses 429/409 should be tested in your Sonolus client. If client displays poor errors, adapt statuses to supported behavior.
- This does not add admin moderation/reporting, account banning, website integration, R2, or uploads.
- Do not run sequelize.sync({alter:true}) or force:true against your live database.
