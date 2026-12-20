// X OAuth 2.0 callback (Vercel serverless function).
// Registered redirect URI: https://flaunchrewind.vercel.app/auth/callback
// (vercel.json rewrites /auth/callback -> /api/auth/callback).
// Secrets come only from Vercel env: X_CLIENT_ID, X_CLIENT_SECRET.
// The PKCE code_verifier + state arrive in the short-lived `x_pkce` cookie
// set by the client before redirecting to X. No token ever reaches the URL:
// the browser is redirected back with only the public X identity
// (?x=@username&xn=display name&xa=public profile image URL).
const REDIRECT_URI = "https://flaunchrewind.vercel.app/auth/callback";

function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export default async function handler(req, res) {
  const fail = (stage = "x") => {
    res.setHeader("Set-Cookie", "x_pkce=; Path=/; Max-Age=0; SameSite=Lax; Secure");
    res.statusCode = 302;
    res.setHeader("Location", "/?xerror=" + stage);
    res.end();
  };
  try {
    const url = new URL(req.url, "https://flaunchrewind.vercel.app");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state || url.searchParams.get("error")) return fail("nocode");

    const pkce = parseCookies(req.headers.cookie).x_pkce || "";
    const dot = pkce.indexOf(".");
    const cookieState = dot > 0 ? pkce.slice(0, dot) : "";
    const codeVerifier = dot > 0 ? pkce.slice(dot + 1) : "";
    if (!codeVerifier || cookieState !== state) return fail("cookie");

    const clientId = (process.env.X_CLIENT_ID || "").trim();
    const clientSecret = (process.env.X_CLIENT_SECRET || "").trim();
    if (!clientId || !clientSecret) return fail("env");

    const tokenRes = await fetch("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: "Basic " + Buffer.from(encodeURIComponent(clientId) + ":" + encodeURIComponent(clientSecret)).toString("base64"),
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: codeVerifier,
      }),
    });
    if (!tokenRes.ok) return fail("token" + tokenRes.status);
    const token = await tokenRes.json();
    if (!token.access_token) return fail("notoken");

    const meRes = await fetch("https://api.x.com/2/users/me?user.fields=profile_image_url,name", {
      headers: { authorization: "Bearer " + token.access_token },
    });
    if (!meRes.ok) return fail("me" + meRes.status);
    const me = await meRes.json();
    const username = me && me.data && me.data.username;
    if (!username || !/^[A-Za-z0-9_]{1,15}$/.test(username)) return fail();
    const name = String((me.data && me.data.name) || "").slice(0, 50);
    let avatar = "";
    try {
      const u = new URL(String((me.data && me.data.profile_image_url) || ""));
      if (u.protocol === "https:" && u.hostname === "pbs.twimg.com") avatar = u.toString().replace("_normal.", "_400x400.");
    } catch { /* avatar is optional */ }

    const back = new URLSearchParams({ x: "@" + username });
    if (name) back.set("xn", name);
    if (avatar) back.set("xa", avatar);
    res.setHeader("Set-Cookie", "x_pkce=; Path=/; Max-Age=0; SameSite=Lax; Secure");
    res.statusCode = 302;
    res.setHeader("Location", "/?" + back.toString());
    res.end();
  } catch {
    return fail();
  }
}
