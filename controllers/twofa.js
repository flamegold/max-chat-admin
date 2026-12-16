import crypto from "node:crypto";

export function createTwofaClient({ base, secret, transport = fetch }) {
    const endpoint = new URL(base);
    if (endpoint.protocol !== "https:" || endpoint.pathname.replace(/\/$/, "") !== "/twofa/v1" ||
        endpoint.username || endpoint.password || endpoint.search || endpoint.hash || secret.length < 32)
        throw new Error("Invalid MAX 2FA configuration");
    return async (method, path, input) => {
        const url = new URL("/twofa/v1" + path, endpoint);
        const body = method === "GET" ? "" : JSON.stringify(input);
        const timestamp = String(Math.floor(Date.now() / 1000));
        const nonce = crypto.randomBytes(16).toString("hex");
        const signature = crypto.createHmac("sha256", secret)
            .update([timestamp, nonce, method, url.pathname + url.search, body].join(".")).digest("hex");
        try {
            const response = await transport(url, { method, body: body || undefined, redirect: "error", signal: AbortSignal.timeout(8000), headers: {
                "Content-Type": "application/json", "X-Twofa-Site": "botinfo", "X-Twofa-Timestamp": timestamp,
                "X-Twofa-Nonce": nonce, "X-Twofa-Signature": signature,
            } });
            if (response.status === 401 || response.status >= 500) return { ok: false, error: "max_unavailable" };
            const data = await response.json();
            return data && typeof data.ok === "boolean" ? data : { ok: false, error: "max_unavailable" };
        } catch { return { ok: false, error: "max_unavailable" }; }
    };
}

export async function checkPasswordWithLock(db, key, verify, clock = Date.now) {
    const conn = await db.getConnection();
    try {
        await conn.beginTransaction();
        await conn.execute("INSERT IGNORE INTO login_throttle (actor) VALUES (?)", [key]);
        const [[row]] = await conn.execute("SELECT failures, window_until, blocked_until FROM login_throttle WHERE actor=? FOR UPDATE", [key]);
        const now = clock();
        if (row.blocked_until > now) {
            await conn.commit();
            return { ok: false, retryAfter: Math.ceil((row.blocked_until - now) / 1000) };
        }
        const ok = await verify();
        if (ok) {
            await conn.execute("DELETE FROM login_throttle WHERE actor=?", [key]);
            await conn.commit();
            return { ok: true };
        }
        const failures = (row.window_until > now ? Number(row.failures) : 0) + 1;
        const windowUntil = row.window_until > now ? Number(row.window_until) : now + 300000;
        const blockedUntil = failures >= 5 ? now + 300000 : 0;
        await conn.execute("UPDATE login_throttle SET failures=?, window_until=?, blocked_until=? WHERE actor=?",
            [failures, windowUntil, blockedUntil, key]);
        await conn.commit();
        return { ok: false, retryAfter: blockedUntil ? 300 : 0 };
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally { conn.release(); }
}

export function twofaCookie(req, secret, verify) {
    const match = /(?:^|;\s*)botinfo_2fa=([A-Za-z0-9._-]+)/.exec(req.headers.cookie || "");
    const data = match ? verify(match[1], secret) : null;
    return data?.scope === "botinfo:max:pending" && data.uid && !data.mfa ? data : null;
}
