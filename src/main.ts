import "./styles.css";

const SEL_BALANCES = "0x27e235e3";
const SEL_BALANCES_TOKEN = "0xc23f001f";
const ZERO = "0x0000000000000000000000000000000000000000";
const CHAINS = [
  { chainId: 8453, name: "Base", rpc: "https://mainnet.base.org", legacy: "0x72e6f7948b1B1A343B477F39aAbd2E35E6D27dde", multi: "0x17fbf54d6d15ebff82eee77e616f701952d08bb4", flEth: "0x000000000D564D5be76f7f0d28fE52605afC7Cf8" },
  { chainId: 4663, name: "Robinhood Chain", rpc: "https://rpc.mainnet.chain.robinhood.com", legacy: "0x77A4513CDbE72bBfa8CEE7890D244B66b47f9573", multi: "0x4fb9de6bbe970a49c19fb967f937351728c01b8f", flEth: "0x00000000043C1117DAFA3A3D0C7148Eb48B30130" },
  { chainId: 1, name: "Ethereum", rpc: "https://ethereum-rpc.publicnode.com", legacy: "0x77A4513CDbE72bBfa8CEE7890D244B66b47f9573", multi: "0xd992F465d55B005E8D2Aff9fcE977Cb78f5652e0", flEth: "0x000000000bB1f9944965c64066D10038a84F9af2" },
  { chainId: 42161, name: "Arbitrum", rpc: "https://arb1.arbitrum.io/rpc", multi: "0x635B4afCf977ed946BDa31fc7E381c970159077a" },
  { chainId: 130, name: "Unichain", rpc: "https://mainnet.unichain.org", legacy: "0x77A4513CDbE72bBfa8CEE7890D244B66b47f9573" },
] as const;

type Coin = { owner?: string; ownerAddress?: string; tokenAddress: string; symbol: string; name: string; image?: string; createdAt?: number; feesEarned?: string; marketCapUSD?: string; royaltyMembers?: Array<{ address: string; percentage: number }>; socials?: { twitter?: string; x?: string }; twitter?: string; twitterUrl?: string };
type Bal = { chain: string; escrow: string; eth: number };
type Trade = { type: string; timestamp: number; amountUSD?: string; coin?: { address: string; symbol: string; name: string; image?: string } };
type Result = { wallet: string; balances: Bal[]; totalEth: number; ethUsd: number | null; coins: Coin[]; coinsNote: string; errors: string[]; trades: Trade[]; tradesNote: string; earningsEth?: number; earningsUsd?: number; launchMonths?: number[] };

const app = document.querySelector<HTMLDivElement>("#app")!;
const pad = (a: string) => a.toLowerCase().replace("0x", "").padStart(64, "0");
const fmtEth = (n: number) => (n === 0 ? "0" : n < 0.000001 ? n.toExponential(2) : n.toFixed(6).replace(/0+$/, "").replace(/\.$/, ""));
const fmtUsd = (n: number | null) => (n == null ? "—" : "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 }));
const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
type Identity = { username: string; name: string; avatar: string };
let identity: Identity | null = null;
const validAvatar = (v: string) => { try { const u = new URL(v); return u.protocol === "https:" && u.hostname === "pbs.twimg.com" ? u.toString().replace("_normal.", "_400x400.") : ""; } catch { return ""; } };
const identityHtml = (wallet: string) => identity
  ? `<div class="identity">${identity.avatar ? `<img class="avatar" src="${esc(identity.avatar)}" alt="@${esc(identity.username)} profile picture"/>` : ""}<div class="idtext"><b>${esc(identity.name || "@" + identity.username)}</b><span>@${esc(identity.username)}</span></div></div>`
  : `<div class="identity"><div class="idtext"><b>${short(wallet)}</b><span>creator wallet</span></div></div>`;
const MONTHS = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];

async function fetchJson(url: string, init?: RequestInit, ms = 12000): Promise<unknown> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { ...init, signal: ctl.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function rpcCall(rpc: string, to: string, data: string): Promise<bigint> {
  const out = (await fetchJson(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }) })) as { result?: string; error?: { message?: string } };
  if (out.error) throw new Error(out.error.message ?? "RPC error");
  return !out.result || out.result === "0x" ? 0n : BigInt(out.result);
}

async function scan(wallet: string, handle = ""): Promise<Result> {
  const errors: string[] = []; const reads: Array<{ chain: string; escrow: string; call: Promise<bigint> }> = [];
  for (const c of CHAINS) {
    if ("legacy" in c && c.legacy) reads.push({ chain: c.name, escrow: "FeeEscrow", call: rpcCall(c.rpc, c.legacy, SEL_BALANCES + pad(wallet)) });
    if ("multi" in c && c.multi) {
      reads.push({ chain: c.name, escrow: "FeeEscrow v1.3 (ETH)", call: rpcCall(c.rpc, c.multi, SEL_BALANCES_TOKEN + pad(wallet) + pad(ZERO)) });
      if ("flEth" in c && c.flEth) reads.push({ chain: c.name, escrow: "FeeEscrow v1.3 (flETH)", call: rpcCall(c.rpc, c.multi, SEL_BALANCES_TOKEN + pad(wallet) + pad(c.flEth)) });
    }
  }
  const [settled, coinLists, price, royalties, activity] = await Promise.all([
    Promise.allSettled(reads.map((r) => r.call)),
    Promise.allSettled(["https://mcp.flaunch.gg/v1/base/coins/market-cap", "https://mcp.flaunch.gg/v1/base/coins/new", "https://mcp.flaunch.gg/v1/base/coins/top"].map((u) => fetchJson(u))),
    fetchJson("https://api.coinbase.com/v2/prices/ETH-USD/spot").catch(() => null),
    fetchJson(`/flaunch-api/v1/users/${wallet.toLowerCase()}/royalties`).catch(() => null),
    fetchJson(`/flaunch-api/v1/users/${wallet.toLowerCase()}/activity?limit=400`).catch(() => null),
  ]);
  const balances: Bal[] = []; let totalRaw = 0n; let fails = 0;
  settled.forEach((res, i) => { if (res.status === "rejected") { fails++; return; } if (res.value > 0n) { totalRaw += res.value; balances.push({ chain: reads[i]!.chain, escrow: reads[i]!.escrow, eth: Number(res.value) / 1e18 }); } });
  if (fails === reads.length) errors.push("All Flaunch escrow reads failed — revenue unavailable.");
  else if (fails > 0) errors.push(fails + " escrow read(s) failed; shown revenue may be partial.");
  const seen = new Set<string>(); const coins: Coin[] = [];
  for (const l of coinLists) { if (l.status !== "fulfilled") continue; const data = (l.value as { data?: Coin[] }).data ?? [];
    for (const coin of data) { if (seen.has(coin.tokenAddress.toLowerCase())) continue;
      if (coin.royaltyMembers?.some((m) => m.address.toLowerCase() === wallet.toLowerCase())) { seen.add(coin.tokenAddress.toLowerCase()); coins.push(coin); } } }
  if (coinLists.every((l) => l.status === "rejected")) errors.push("Flaunch coin lists unavailable.");
  // Creator coins from Flaunch's own API (all coins, not just top/newest).
  for (const c of ((royalties as { coins?: Array<Record<string, unknown>> } | null)?.coins ?? [])) {
    const addr = String(c.tokenAddress ?? ""); if (!addr || seen.has(addr.toLowerCase())) continue;
    seen.add(addr.toLowerCase());
    coins.push({ tokenAddress: addr, symbol: String(c.symbol ?? "?"), name: String(c.name ?? ""),
      image: typeof c.image === "string" ? c.image : undefined,
      feesEarned: typeof c.feesEarnedETH === "string" ? c.feesEarnedETH : undefined,
      createdAt: typeof c.createdAt === "number" ? c.createdAt : undefined });
  }
  const act = ((activity as { data?: Trade[] } | null)?.data ?? []);
  const trades = act.filter((t) => t.type === "buy" || t.type === "sell");
  const launchMonths = act.filter((t) => t.type === "launch" && t.timestamp).map((t) => t.timestamp);
  for (const c of coins) { const lt = act.find((t) => t.type === "launch" && t.coin?.address?.toLowerCase() === c.tokenAddress.toLowerCase());
    if (!c.createdAt && lt) c.createdAt = lt.timestamp; }
  const summary = (royalties as { summary?: Record<string, unknown> } | null)?.summary;
  // Coins whose name exactly matches the X handle (social-linked launches
  // whose creator wallet differs from the linked wallet).
  if (handle) { try { const out = await fetchJson("/flaunch-api/v1/coins/search?q=" + encodeURIComponent(handle)) as { data?: Coin[] };
    for (const c of out.data ?? []) { const norm = (c.name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (norm === handle.replace(/[^a-z0-9]/g, "") && !seen.has(c.tokenAddress.toLowerCase())) {
        seen.add(c.tokenAddress.toLowerCase()); coins.push(c); } } } catch { /* optional */ } }
  const ethUsd = price ? Number((price as { data?: { amount?: string } }).data?.amount) || null : null;
  return { wallet, balances, totalEth: Number(totalRaw) / 1e18, ethUsd, coins,
    coinsNote: "Creator coins from Flaunch's user API (all chains it indexes) + top/newest/market-cap lists + coins named exactly like your X handle.",
    trades, tradesNote: activity ? "Buy/sell from Flaunch's user API (up to 400 latest events; the API offers no pagination beyond that). Claims are revenue, not trades." : "Trading activity unavailable right now.",
    earningsEth: Number(summary?.totalEarningsETH) || 0, earningsUsd: Number(summary?.totalEarningsUSD) || 0,
    launchMonths, errors };
}

function screen(html: string) { app.innerHTML = html; window.scrollTo(0, 0); }
const clouds = `<div class="clouds" aria-hidden="true">${"<i></i>".repeat(6)}</div>`;

function pressStart() {
  screen(`<main class="stage start">${clouds}
    <video class="mascot bounce" src="/assets/intro.mp4" autoplay muted loop playsinline aria-label="Flaunchy, the pink Flaunch cat"></video>
    <h1>FLAUNCH<br/>REWIND</h1><p class="year">2026</p>
    <button id="start" class="press">▶ Press Start</button>
    <p class="sub">Your year of flaunching, in one journey.</p></main>`);
  document.querySelector("#start")!.addEventListener("click", intro);
}
function intro() {
  screen(`<main class="stage video"><video id="v" src="/assets/intro.mp4" autoplay muted playsinline></video>
    <div class="vbar"><button id="sound">Tap for sound</button><button id="skip">Skip ▶</button></div></main>`);
  const v = document.querySelector<HTMLVideoElement>("#v")!;
  v.addEventListener("ended", () => signIn()); document.querySelector("#skip")!.addEventListener("click", () => signIn());
  document.querySelector("#sound")!.addEventListener("click", () => { v.muted = false; v.play(); });
}
const xHandleOf = (c: Coin): string | null => {
  const raw = c.socials?.twitter ?? c.socials?.x ?? c.twitterUrl ?? c.twitter ?? "";
  const m = raw.match(/(?:x\.com|twitter\.com)\/@?([A-Za-z0-9_]{1,15})/) ?? raw.match(/^@?([A-Za-z0-9_]{1,15})$/);
  return m ? m[1]!.toLowerCase() : null;
};
// Flaunch's public API has no X-username → wallet lookup (docs.flaunch.gg).
// Honest path: scan the public coin lists for a coin whose linked X handle
// matches; only then journey from its royalty wallet. No match = say so.
async function resolveX(handle: string): Promise<string | null> {
  // General path for every X account: Flaunch identity search needs the
  // "@handle" form to resolve the linked wallet (bare handle can miss
  // renamed accounts); exact-match displayName or twitter link id.
  for (const q of [...new Set(["@" + handle, handle, "@" + handle.replace(/_/g, ""), "@" + handle.replace(/_+$/, "")])]) try {
    const out = await fetchJson("/flaunch-api/v1/coins/search?q=" + encodeURIComponent(q)) as
      { users?: Array<{ id?: string; displayName?: string; avatar?: string; source?: string; links?: Array<{ id?: string; source?: string; avatar?: string }> }> };
    const hit = (out.users ?? []).find((u) => ((u.displayName ?? "").toLowerCase() === "@" + handle
      || u.links?.some((l) => l.source === "twitter" && (l.id ?? "").toLowerCase() === "@" + handle))
      && /^0x[0-9a-fA-F]{40}$/.test(u.id ?? ""));
    if (hit?.id) {
      if (identity && identity.username.toLowerCase() === handle) {
        if (!identity.avatar) identity.avatar = validAvatar(hit.avatar ?? hit.links?.find((l) => l.source === "twitter")?.avatar ?? "");
        if (!identity.name && hit.displayName && !hit.displayName.startsWith("@")) identity.name = hit.displayName.slice(0, 50);
      }
      return hit.id;
    }
  } catch { /* try next variation */ }
  const saved = localStorage.getItem("flaunch-rewind-wallet:" + handle);
  if (saved && /^0x[0-9a-fA-F]{40}$/.test(saved)) return saved;
  const urls = ["https://mcp.flaunch.gg/v1/base/coins/market-cap", "https://mcp.flaunch.gg/v1/base/coins/new",
    ...[0,100,200,300,400,500,600,700,800,900,1000,1100,1200,1300,1400,1500,1600,1700,1800,1900].map((o) =>
      `https://dev-api.flayerlabs.xyz/v1/base/tokens?limit=100&offset=${o}`)];
  const lists = await Promise.allSettled(urls.map((u) => fetchJson(u)));
  for (const l of lists) { if (l.status !== "fulfilled") continue;
    for (const coin of ((l.value as { data?: Coin[] }).data ?? [])) {
      const w = coin.royaltyMembers?.[0]?.address ?? coin.ownerAddress ?? coin.owner;
      if (xHandleOf(coin) === handle && w) return w; } }
  return null;
}
// Real X OAuth 2.0 (authorization code + PKCE S256). Client ID is public;
// the secret lives only in Vercel env and is used by api/auth/callback.js.
const X_CLIENT_ID = "dzdTNkc0S2hDTXl1anh0SUg0Yjk6MTpjaQ";
const X_REDIRECT_URI = "https://flaunchrewind.vercel.app/auth/callback";
const b64url = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function signInWithX() {
  const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  sessionStorage.setItem("x_oauth_state", state);
  sessionStorage.setItem("x_oauth_verifier", verifier);
  // Short-lived cookie so the serverless callback can read the verifier.
  document.cookie = `x_pkce=${state}.${verifier}; Path=/; Max-Age=600; SameSite=Lax; Secure`;
  const q = new URLSearchParams({ response_type: "code", client_id: X_CLIENT_ID, redirect_uri: X_REDIRECT_URI,
    scope: "tweet.read users.read", state, code_challenge: challenge, code_challenge_method: "S256" });
  location.href = "https://x.com/i/oauth2/authorize?" + q.toString();
}
let connectedX = "";
function signIn(note = "") {
  screen(`<main class="stage">${clouds}
    <video class="mascot small" src="/assets/intro.mp4" autoplay muted loop playsinline></video>
    <h2>gm. Let's see your Flaunch Rewind.</h2>
    ${connectedX ? `<p class="sub">Connected as <b>@${esc(connectedX)}</b> ✓</p>${identity ? identityHtml("") : ""}` : `<button id="xbtn" class="xbtn">𝕏&nbsp; Sign in with X</button>`}
    <p class="note">Sign-in happens on X itself. We only read your username to find your Flaunch coins — no posting, no password here.</p>
    ${note ? `<p class="err">${note}</p>` : ""}
    <p class="sub">or paste the wallet you flaunch with:</p>
    <form id="f"><input id="w" placeholder="0x… your creator wallet" autocomplete="off" spellcheck="false"/>
    <button class="press" type="submit">Start my journey</button><p id="err" class="err"></p></form></main>`);
  document.querySelector("#xbtn")?.addEventListener("click", () => {
    signInWithX().catch(() => signIn("X sign-in needs the live site (flaunchrewind.vercel.app). Paste your wallet below meanwhile.")); });
  document.querySelector("#f")!.addEventListener("submit", (e) => { e.preventDefault();
    const w = document.querySelector<HTMLInputElement>("#w")!.value.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(w)) { document.querySelector("#err")!.textContent = "Enter a valid wallet address (0x + 40 hex characters)."; return; }
    if (connectedX) localStorage.setItem("flaunch-rewind-wallet:" + connectedX.toLowerCase(), w);
    journey(w);
  });
}

async function journey(wallet: string | null) {
  screen(`<main class="stage">${clouds}<video class="mascot run" src="/assets/intro.mp4" autoplay muted loop playsinline></video>
    <h2>FIRST, WHAT YOU FLAUNCHED</h2><p class="sub" id="prog">${wallet ? `Scanning Flaunch escrows and coin lists for ${short(wallet)}…` : "No Flaunch wallet linked to your X account yet — starting your journey from zero."}</p>
    <div class="coins" aria-hidden="true">${"<span>+1 coin</span>".repeat(5)}</div></main>`);
  // No linked wallet after X sign-in: honest zero journey, never a paste-wall.
  const r = wallet ? await scan(wallet, identity?.username.toLowerCase() ?? "").catch((e: unknown) => ({ wallet, balances: [], totalEth: 0, ethUsd: null, coins: [], coinsNote: "", errors: [String(e)], trades: [], tradesNote: "" } as Result))
    : { wallet: "", balances: [], totalEth: 0, ethUsd: null, coins: [],
        coinsNote: "No Flaunch coin is linked to your X account yet. Launch your first coin on Flaunch and it will show up here.",
        errors: [], trades: [], tradesNote: "No trades yet — your 2026 starts at zero, and that is fine." } as Result;
  const steps = [() => stepCoins(r), () => stepTrades(r), () => stepRevenue(r), () => stepMonths(r), () => finale(r)];
  let i = 0; const next = () => steps[i++]!();
  (window as unknown as { __next: () => void }).__next = next; next();
}
const nextBtn = (label = "Next ▶") => `<button class="press" onclick="window.__next()">${label}</button>`;

function stepCoins(r: Result) {
  const fees = r.coins.reduce((s, c) => s + (Number(c.feesEarned) || 0), 0);
  screen(`<main class="stage">${clouds}<video class="mascot small" src="/assets/intro.mp4" autoplay muted loop playsinline></video>
    <p class="kicker">FIRST, WHAT YOU FLAUNCHED</p>
    <h2>${r.coins.length ? `You flaunched ${r.coins.length} coin${r.coins.length > 1 ? "s" : ""} we could find` : "No coins found for this wallet"}</h2>
    ${r.coins.length ? `<div class="cards">${r.coins.slice(0, 6).map((c) => `<a class="card" href="https://flaunch.gg/base/coin/${c.tokenAddress}" target="_blank" rel="noreferrer">${c.image ? `<img src="${c.image}" alt=""/>` : ""}<b>$${c.symbol}</b><span>${c.name}</span><span>fees earned ${fmtEth(Number(c.feesEarned) || 0)} ETH</span></a>`).join("")}</div>
    <p class="sub">Lifetime fees earned by these coins: <b>${fmtEth(fees)} ETH</b></p>` : `<p class="sub">That can mean a fresh wallet, or coins outside the lists we can read.</p>`}
    <p class="note">${r.coinsNote}</p>${nextBtn()}</main>`);
}
function stepTrades(r: Result) {
  const buys = r.trades.filter((t) => t.type === "buy"), sells = r.trades.filter((t) => t.type === "sell");
  const vol = r.trades.reduce((s2, t) => s2 + (Number(t.amountUSD) || 0), 0);
  const traded = new Map<string, { symbol: string; n: number }>();
  for (const t of r.trades) if (t.coin) { const e = traded.get(t.coin.address) ?? { symbol: t.coin.symbol, n: 0 }; e.n++; traded.set(t.coin.address, e); }
  const top = [...traded.values()].sort((a, b) => b.n - a.n).slice(0, 6);
  screen(`<main class="stage">${clouds}<video class="mascot small run" src="/assets/intro.mp4" autoplay muted loop playsinline></video>
    <p class="kicker">AND WHAT YOU TRADED</p>
    <h2>${r.trades.length ? `You traded ${traded.size} coin${traded.size > 1 ? "s" : ""} on Flaunch` : "No trades found for this wallet"}</h2>
    ${r.trades.length ? `<div class="rows">
      <div class="row"><span>Buys</span><b>${buys.length}</b></div>
      <div class="row"><span>Sells</span><b>${sells.length}</b></div>
      <div class="row"><span>Trade volume (readable)</span><b>${fmtUsd(vol)}</b></div>
      ${top.map((t) => `<div class="row"><span>$${t.symbol}</span><b>${t.n} trade${t.n > 1 ? "s" : ""}</b></div>`).join("")}</div>`
    : `<p class="sub">No buy/sell activity recorded for this wallet in the data we can read.</p>`}
    <p class="note">${r.tradesNote}</p>${nextBtn()}</main>`);
}
function stepRevenue(r: Result) {
  screen(`<main class="stage">${clouds}<video class="mascot small run" src="/assets/intro.mp4" autoplay muted loop playsinline></video>
    <p class="kicker">NOW, WHAT YOU EARNED</p>
    <h2>${fmtEth(r.totalEth)} ETH</h2><p class="sub">claimable creator revenue waiting in Flaunch escrows ≈ ${fmtUsd(r.ethUsd ? r.totalEth * r.ethUsd : null)}</p>
    ${r.balances.length ? `<div class="rows">${r.balances.map((b) => `<div class="row"><span>${b.chain} · ${b.escrow}</span><b>${fmtEth(b.eth)} ETH</b></div>`).join("")}</div>` : `<p class="sub">Nothing waiting to claim right now.</p>`}
    ${r.errors.map((e) => `<p class="err">${e}</p>`).join("")}
    <p class="note">RevenueManager / split-manager balances are not readable from a wallet alone and are not included.</p>${nextBtn()}</main>`);
}
function stepMonths(r: Result) {
  const counts = new Array(12).fill(0) as number[];
  for (const c of r.coins) if (c.createdAt) { const d = new Date(c.createdAt * 1000); if (d.getFullYear() === 2026) counts[d.getMonth()]!++; }
  if (!counts.some(Boolean)) for (const ts of r.launchMonths ?? []) { const d = new Date(ts * 1000); if (d.getFullYear() === 2026) counts[d.getMonth()]!++; }
  const max = Math.max(...counts); const best = max > 0 ? MONTHS[counts.indexOf(max)] : null;
  screen(`<main class="stage">${clouds}<p class="kicker">YOUR 2026, MONTH BY MONTH</p>
    <h2>${best ? `Your biggest launch month: ${best}` : "Launch months unavailable"}</h2>
    ${best ? `<div class="bars">${counts.map((n, i) => `<div class="bar ${n === max && n > 0 ? "hot" : ""}"><i style="height:${8 + (n / max) * 92}%"></i><span>${MONTHS[i]}</span><b>${n || ""}</b></div>`).join("")}</div>` : `<p class="sub">— No dated coins found for this wallet, so we won't invent a calendar.</p>`}
    <p class="note">Based on creation dates of coins matched above.</p>${nextBtn("See my finale ▶")}</main>`);
}
function finale(r: Result) {
  const fees = r.coins.reduce((s, c) => s + (Number(c.feesEarned) || 0), 0);
  const counts = new Array(12).fill(0) as number[];
  for (const c of r.coins) if (c.createdAt) { const d = new Date(c.createdAt * 1000); if (d.getFullYear() === 2026) counts[d.getMonth()]!++; }
  if (!counts.some(Boolean)) for (const ts of r.launchMonths ?? []) { const d = new Date(ts * 1000); if (d.getFullYear() === 2026) counts[d.getMonth()]!++; }
  const max = Math.max(...counts); const best = max > 0 ? MONTHS[counts.indexOf(max)] : "—";
  const stats: Array<[string, string]> = [["Coins flaunched (found)", String(r.coins.length)], ["Claimable revenue", fmtEth(r.totalEth) + " ETH"],
    ["Lifetime earnings", r.earningsEth ? fmtEth(r.earningsEth) + " ETH" : fmtUsd(r.ethUsd ? r.totalEth * r.ethUsd : null)], ["Coin fees earned", fmtEth(fees) + " ETH"],
    ["Biggest launch month", best], ["Chains with revenue", String(new Set(r.balances.map((b) => b.chain)).size || "—")],
    ["Top coin", r.coins[0] ? "$" + r.coins[0].symbol : "—"],
    ["Trades (buy/sell)", `${r.trades.filter((t) => t.type === "buy").length} / ${r.trades.filter((t) => t.type === "sell").length}`],
    ["Trade volume", fmtUsd(r.trades.reduce((s2, t) => s2 + (Number(t.amountUSD) || 0), 0))],
    ["Wallet", r.wallet ? short(r.wallet) : "—"]];
  const slide = (kind: string) => kind === "receipt"
    ? `<div class="receipt"><h3>FLAUNCH REWIND — RECEIPT</h3>${identityHtml(r.wallet)}${stats.map(([k, v]) => `<div class="row"><span>${k}</span><b>${v}</b></div>`).join("")}<p class="note">Honest data only. Unavailable fields show —.</p></div>`
    : kind === "card"
    ? `<div class="poster">${identityHtml(r.wallet)}<img src="/assets/mascot-wave.png" alt="Flaunchy"/><h3>THAT WAS MY 2026<br/>ON FLAUNCH</h3><p>${r.coins.length} coins · ${fmtEth(r.totalEth)} ETH claimable</p><p>${identity ? "@" + esc(identity.username) : short(r.wallet)}${identity && r.wallet ? " · " + short(r.wallet) : ""}</p></div>`
    : `<div class="bento"><div class="tile wide">${identityHtml(r.wallet)}</div>${stats.map(([k, v]) => `<div class="tile"><span>${k}</span><b>${v}</b></div>`).join("")}</div>`;
  let kind = "card";
  const draw = () => { document.querySelector("#slide")!.innerHTML = slide(kind);
    document.querySelectorAll("[data-kind]").forEach((b) => b.classList.toggle("on", (b as HTMLElement).dataset.kind === kind));
    const sv = document.querySelector("#save"); if (sv) sv.textContent = "Save " + kind[0]!.toUpperCase() + kind.slice(1); };
  screen(`<main class="stage finale">${clouds}<h2>THAT WAS YOUR 2026<br/>ON FLAUNCH</h2>
    <div class="tabs">${["receipt", "card", "bento"].map((k) => `<button data-kind="${k}">${k[0]!.toUpperCase() + k.slice(1)}</button>`).join("")}</div>
    <div id="slide"></div>
    <div class="actions"><button id="share" class="press">Share</button><button id="copy">Copy summary</button><button id="save">Save Card</button><button id="replay">Replay</button></div>
    <p id="msg" class="note"></p></main>`);
  draw();
  document.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => { kind = (b as HTMLElement).dataset.kind!; draw(); }));
  const text = `${identity ? "@" + identity.username + " — that" : "That"} was my 2026 on Flaunch 🩷 ${r.coins.length} coins flaunched, ${fmtEth(r.totalEth)} ETH creator revenue claimable. Press Start and see yours:`;
  document.querySelector("#share")!.addEventListener("click", async () => { const url = location.href;
    if (navigator.share) await navigator.share({ title: "Flaunch Rewind 2026", text, url }).catch(() => {});
    else window.open("https://x.com/intent/post?text=" + encodeURIComponent(text + " " + url), "_blank"); });
  document.querySelector("#copy")!.addEventListener("click", async () => { await navigator.clipboard.writeText(text + " " + location.href).catch(() => {});
    document.querySelector("#msg")!.textContent = "Copied."; });
  document.querySelector("#save")!.addEventListener("click", async () => {
    const cv = document.createElement("canvas"); cv.width = 1080; cv.height = 1350;
    const g = cv.getContext("2d")!; g.fillStyle = "#ffe3f2"; g.fillRect(0, 0, 1080, 1350);
    const load = (src: string) => new Promise<HTMLImageElement | null>((res) => { const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
    const rr = (x: number, y: number, w: number, h: number, rad: number) => { g.beginPath(); g.roundRect(x, y, w, h, rad); };
    const clip = (t: string, max: number) => { let out = t; while (out.length > 1 && g.measureText(out).width > max) out = out.slice(0, -1); return out === t ? t : out + "…"; };
    // Header: X identity (avatar circle + name + @username), honest wallet fallback.
    let hy = 64;
    if (kind !== "card") {
    if (identity?.avatar) { const av = await load(identity.avatar);
      if (av) { g.save(); g.beginPath(); g.arc(540, hy + 62, 62, 0, Math.PI * 2); g.clip(); g.drawImage(av, 478, hy, 124, 124); g.restore(); hy += 148; } }
    g.textAlign = "center"; g.fillStyle = "#2a0a2e"; g.font = "900 54px system-ui, sans-serif";
    g.fillText(clip(identity ? (identity.name || "@" + identity.username) : short(r.wallet), 960), 540, hy + 56);
    g.font = "700 42px system-ui, sans-serif"; g.fillStyle = "#d6006e";
    g.fillText(identity ? "@" + identity.username : "creator wallet", 540, hy + 118);
    const top = hy + 160;
    g.fillStyle = "#d6006e"; g.font = "900 76px system-ui, sans-serif";
    g.fillText("FLAUNCH REWIND", 540, top + 70);
    g.fillStyle = "#2a0a2e"; g.font = "900 48px system-ui, sans-serif";
    g.fillText(kind === "receipt" ? "2026 RECEIPT" : kind === "bento" ? "2026 BENTO" : "THAT WAS MY 2026 ON FLAUNCH", 540, top + 140);
    const bodyY = top + 185; } const bodyY2 = 0;
    if (kind === "card") {
      // Card-only poster redesign: one rounded panel, mascot in a soft circle
      // (no white box), compact stats row. Receipt/Bento untouched.
      const grad = g.createLinearGradient(0, 0, 0, 1350);
      grad.addColorStop(0, "#ffd9ec"); grad.addColorStop(1, "#fff0f7");
      g.fillStyle = grad; g.fillRect(0, 0, 1080, 1350);
      g.fillStyle = "rgba(255,255,255,.75)";
      for (const [cx, cy, cw] of [[150, 120, 210], [880, 90, 240], [120, 1180, 260], [920, 1210, 220]] as const) {
        rr(cx - cw / 2, cy - 26, cw, 52, 26); g.fill(); }
      g.shadowColor = "rgba(214,0,110,.18)"; g.shadowBlur = 48; g.shadowOffsetY = 18;
      rr(70, 70, 940, 1130, 56); g.fillStyle = "#ffffff"; g.fill();
      g.shadowBlur = 0; g.shadowOffsetY = 0;
      let cy2 = 128;
      if (identity?.avatar) { const av = await load(identity.avatar);
        if (av) { g.beginPath(); g.arc(540, cy2 + 58, 66, 0, Math.PI * 2); g.fillStyle = "#ffd9ec"; g.fill();
          g.save(); g.beginPath(); g.arc(540, cy2 + 58, 58, 0, Math.PI * 2); g.clip();
          g.drawImage(av, 482, cy2, 116, 116); g.restore(); cy2 += 142; } }
      g.textAlign = "center"; g.fillStyle = "#2a0a2e"; g.font = "900 52px system-ui, sans-serif";
      g.fillText(clip(identity ? (identity.name || "@" + identity.username) : short(r.wallet), 840), 540, cy2 + 52);
      g.font = "700 40px system-ui, sans-serif"; g.fillStyle = "#d6006e";
      g.fillText(identity ? "@" + identity.username : "creator wallet", 540, cy2 + 108);
      g.font = "900 72px system-ui, sans-serif";
      g.fillText("FLAUNCH REWIND", 540, cy2 + 196);
      g.fillStyle = "#2a0a2e"; g.font = "900 42px system-ui, sans-serif";
      g.fillText("THAT WAS MY 2026 ON FLAUNCH", 540, cy2 + 254);
      const mascot = await load("/assets/mascot-wave.png");
      const my = cy2 + 300;
      g.beginPath(); g.arc(540, my + 170, 178, 0, Math.PI * 2); g.fillStyle = "#ffe3f2"; g.fill();
      if (mascot) { // knock out near-white bg so mascot blends into the circle
        const off = document.createElement("canvas"); off.width = 240; off.height = 340;
        const og = off.getContext("2d")!; og.drawImage(mascot, 150, 0, 190, 270, 0, 0, 240, 340);
        try { const px = og.getImageData(0, 0, 240, 340);
          for (let i = 0; i < px.data.length; i += 4) {
            const m = Math.min(px.data[i]!, px.data[i + 1]!, px.data[i + 2]!);
            if (m > 225) px.data[i + 3] = Math.max(0, 255 - (m - 225) * 8); }
          og.putImageData(px, 0, 0); } catch { /* keep as-is */ }
        g.save(); g.beginPath(); g.arc(540, my + 170, 170, 0, Math.PI * 2); g.clip();
        g.drawImage(off, 420, my); g.restore(); }
      const sy = my + 392;
      rr(140, sy, 800, 150, 36); g.fillStyle = "#fff0f7"; g.fill();
      const cells: Array<[string, string]> = [["Coins", String(r.coins.length)],
        ["Claimable", fmtEth(r.totalEth) + " ETH"],
        ["Trade volume", stats[8]![1] !== "—" ? stats[8]![1] : "$0"]];
      cells.forEach(([k, v], i) => { const x = 273 + i * 267;
        g.fillStyle = "#7a4a6e"; g.font = "700 32px system-ui, sans-serif"; g.fillText(k, x, sy + 58);
        g.fillStyle = "#2a0a2e"; g.font = "900 44px system-ui, sans-serif"; g.fillText(clip(v, 240), x, sy + 116); });
      g.fillStyle = "#d6006e"; g.font = "700 36px system-ui, sans-serif";
      g.fillText("flaunchrewind.vercel.app", 540, 1272);
    } else if (kind === "receipt") {
      rr(90, (hy + 345), 900, 1350 - (hy + 345) - 70, 36); g.fillStyle = "#ffffff"; g.fill();
      const step = (1350 - (hy + 345) - 190) / stats.length; let y = (hy + 345) + step * 0.72;
      for (const [k, v] of stats) { g.textAlign = "left"; g.fillStyle = "#7a4a6e"; g.font = "600 38px system-ui, sans-serif";
        g.fillText(clip(k, 560), 150, y);
        g.textAlign = "right"; g.fillStyle = "#2a0a2e"; g.font = "900 42px system-ui, sans-serif";
        g.fillText(clip(v, 340), 930, y); y += step; }
      g.textAlign = "center"; g.fillStyle = "#7a4a6e"; g.font = "600 32px system-ui, sans-serif";
      g.fillText("Honest data only. Unavailable fields show —.", 540, y + 6);
    } else {
      const cols = 2, gap = 24, tw = (1080 - 180 - gap) / cols, th = Math.min(150, (1350 - (hy + 345) - 90 - gap * 4) / 5);
      stats.forEach(([k, v], i) => { const x = 90 + (i % cols) * (tw + gap), y = (hy + 345) + Math.floor(i / cols) * (th + gap);
        rr(x, y, tw, th, 30); g.fillStyle = "#ffffff"; g.fill();
        g.textAlign = "left"; g.fillStyle = "#7a4a6e"; g.font = "600 32px system-ui, sans-serif";
        g.fillText(clip(k, tw - 56), x + 28, y + 56);
        g.fillStyle = "#2a0a2e"; g.font = "900 48px system-ui, sans-serif";
        g.fillText(clip(v, tw - 56), x + 28, y + 118); });
    }
    if (kind !== "card") { g.textAlign = "center"; g.fillStyle = "#d6006e"; g.font = "700 36px system-ui, sans-serif";
    g.fillText("flaunchrewind.vercel.app", 540, 1312); }
    const a = document.createElement("a");
    try { a.href = cv.toDataURL("image/png"); }
    catch { a.href = "/assets/poster.png"; document.querySelector("#msg")!.textContent = "Canvas export blocked here — saved the static poster instead."; }
    a.download = `flaunch-rewind-${kind}${identity ? "-" + identity.username : ""}-2026.png`; a.click();
  });
  document.querySelector("#replay")!.addEventListener("click", pressStart);
}
// Returning from X OAuth: /?x=@username (never a token in the URL).
async function boot() {
  const params = new URLSearchParams(location.search);
  const x = (params.get("x") || "").replace(/^@/, "");
  const xn = (params.get("xn") || "").slice(0, 50);
  const xa = validAvatar(params.get("xa") || "");
  if (params.has("x") || params.has("xerror")) history.replaceState(null, "", location.pathname);
  if (params.has("xerror")) { signIn("X sign-in didn't finish (code: " + (params.get("xerror") || "?") + "). Try again, or paste your creator wallet below."); return; }
  if (/^[A-Za-z0-9_]{1,15}$/.test(x)) {
    connectedX = x;
    identity = { username: x, name: xn, avatar: xa };
    screen(`<main class="stage">${clouds}<video class="mascot run" src="/assets/intro.mp4" autoplay muted loop playsinline></video>
      ${identityHtml("")}<h2>gm @${esc(x)}</h2><p class="sub">Connected ✓ Looking for Flaunch coins linked to your X account…</p></main>`);
    const wallet = await resolveX(x.toLowerCase()).catch(() => null);
    journey(wallet); // null wallet = zero journey with X identity, no paste-wall
    return;
  }
  pressStart();
}
boot();
