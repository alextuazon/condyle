# Condyle paywall worker
1. `npx wrangler kv namespace create CODES`, paste the id into wrangler.toml.
2. Set `PAGES` (the addresses Condyle is played at, main one first) and `SEMESTER_LINK` (Stripe `plink_...`) in wrangler.toml.
3. `npx wrangler secret put STRIPE_SECRET`
4. `npx wrangler secret put TOKEN_SECRET` (long random string)
5. `npx wrangler deploy`
6. Endpoints: `/claim?session_id=`, `/redeem?code=`, `/check?token=`.
7. Giveaway codes: `node gen-codes.mjs 20 1 120 "spring giveaway"`
8. Run the printed `wrangler kv key put` commands (also saved to gitignored codes-*.txt).
9. Self-check: `node test.mjs`
