# Flaunch Rewind 2026

Press Start → Flaunchy intro → Sign in with X (real OAuth) or paste creator wallet → journey → THAT WAS YOUR 2026 on Flaunch (Receipt / Card / Bento).

## X OAuth (Sign in with X)

- App: Web app (confidential client), Read scope (`tweet.read users.read`).
- Registered callback: `https://flaunchrewind.vercel.app/auth/callback`
  (`vercel.json` rewrites it to the serverless function `api/auth/callback.js`).
- Flow: button → `https://x.com/i/oauth2/authorize` (code + PKCE S256,
  state/verifier in sessionStorage + short-lived `x_pkce` cookie) →
  callback exchanges the code at `https://api.x.com/2/oauth2/token`
  (Basic auth from env), reads `https://api.x.com/2/users/me`, redirects to
  `/?x=@username`. No token ever appears in a URL or in this repo.

### Env EL must set in Vercel (Project → Settings → Environment Variables)

- `X_CLIENT_ID` — the app's OAuth 2.0 Client ID (public, also in client code).
- `X_CLIENT_SECRET` — the app's OAuth 2.0 Client Secret. **Vercel env only;
  never commit it, never paste it in chat.**

Deploy domain must be `flaunchrewind.vercel.app` so the callback matches.

## Data (honest, read-only)

- Claimable creator revenue in ETH from Flaunch FeeEscrow contracts (legacy + v1.3 multi-token) on Base, Robinhood Chain, Ethereum, Arbitrum, Unichain — same reads as Fees Checker.
- Coins matched by royalty wallet from Flaunch public top + newest Base lists (`mcp.flaunch.gg/v1/base/coins/market-cap`, `/new`); older/smaller coins may not appear. After X sign-in, the journey starts from the royalty wallet of a coin whose linked X handle matches the signed-in username; if none is found the UI says so and offers paste-wallet.
- ETH/USD spot from Coinbase public API.
- Unavailable: RevenueManager/split-manager balances (not enumerable from a wallet), full coin history, trades/holders per wallet. Shown as —, never invented.

Mascot: frames extracted from EL's Flaunchy video (`public/assets/mascot-wave.png`, `mascot-run.png`, `intro.mp4`).
