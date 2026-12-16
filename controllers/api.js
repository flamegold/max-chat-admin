import { all } from "../db/connection.js";
import { getOverview } from "../models/overview.js";
import { listSnapshots, insertSnapshot } from "../models/snapshots.js";
import { listTrackedChatsWithLatestSnapshot, removeTrackedChat, trackedChatExists, upsertTrackedChat } from "../models/trackedChats.js";
import { getLatestMembersSnapshot, listLatestMembersSnapshots } from "../models/members.js";
import bcrypt from "bcryptjs";
import { getUserByUsername, verifyUserPassword } from "../models/users.js";
import axios from "axios";
import Busboy from "busboy";
import FormData from "form-data";
import crypto from "crypto";
import { isIP } from "node:net";
import { createSnapshotJob } from "./snapshot-job.js";
import { checkPasswordWithLock, twofaCookie } from "./twofa.js";

function sendJson(res, status, body) {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
    });
    res.end(payload);
}

function normalizeAttachments(v) {
    if (!Array.isArray(v)) return [];
    return v
        .map((a) => {
            const type = String(a?.type || "").trim();
            const payload = a?.payload && typeof a.payload === "object" ? a.payload : null;
            if (!type || !payload) return null;
            return { type, payload };
        })
        .filter(Boolean);
}

async function readJson(req, limitBytes = 64 * 1024) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
        total += chunk.length;
        if (total > limitBytes) throw new Error("payload too large");
        chunks.push(chunk);
    }
    if (!chunks.length) return null;
    const text = Buffer.concat(chunks).toString("utf-8");
    return JSON.parse(text);
}

async function requireAdmin(req, res, adminToken, twofa, db) {
    // Legacy bearer token auth (optional).
    if (!twofa && adminToken) {
        const auth = String(req.headers.authorization || "").trim();
        const xToken = String(req.headers["x-admin-token"] || "").trim();
        const bearer = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
        const token = bearer || xToken;
        if (token && token === adminToken) return true;
    }

    // Cookie session auth.
    const secret = String(process.env.AUTH_SECRET || "").trim();
    if (secret) {
        const s = getSessionFromCookie(req, secret);
        if (s) {
            const user = await getUserByUsername(db, s.username);
            if (user && !user.disabled_at && String(user.id) === String(s.uid) &&
                (!(twofa || user.requires_max) || s.mfa === true)) return true;
        }
    }

    sendJson(res, 401, { ok: false, error: "unauthorized" });
    return false;
}

function parseCookies(req) {
    const header = String(req.headers.cookie || "");
    const out = {};
    for (const part of header.split(";")) {
        const p = part.trim();
        if (!p) continue;
        const i = p.indexOf("=");
        if (i <= 0) continue;
        const k = p.slice(0, i).trim();
        const v = p.slice(i + 1).trim();
        try { out[k] = decodeURIComponent(v); } catch { /* malformed cookie */ }
    }
    return out;
}

function base64urlEncode(buf) {
    return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64urlDecodeToString(s) {
    const b64 = String(s).replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    return Buffer.from(b64 + pad, "base64").toString("utf-8");
}

function signSession(payloadObj, secret) {
    const payload = base64urlEncode(JSON.stringify(payloadObj));
    const sig = base64urlEncode(crypto.createHmac("sha256", secret).update(payload).digest());
    return `${payload}.${sig}`;
}

function timingSafeEqualStr(a, b) {
    const ba = Buffer.from(String(a));
    const bb = Buffer.from(String(b));
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
}

function verifySession(token, secret) {
    const t = String(token || "");
    const i = t.lastIndexOf(".");
    if (i <= 0) return null;
    const payload = t.slice(0, i);
    const sig = t.slice(i + 1);
    const expect = base64urlEncode(crypto.createHmac("sha256", secret).update(payload).digest());
    if (!timingSafeEqualStr(sig, expect)) return null;
    let obj = null;
    try {
        obj = JSON.parse(base64urlDecodeToString(payload));
    } catch {
        return null;
    }
    const exp = Number(obj?.exp || 0);
    if (!Number.isFinite(exp) || exp <= Date.now()) return null;
    return obj;
}

function getSessionFromCookie(req, secret) {
    const cookies = parseCookies(req);
    const token = cookies.session || "";
    if (!token) return null;
    return verifySession(token, secret);
}

function setCookie(res, cookie) {
    const prev = res.getHeader("Set-Cookie");
    if (!prev) res.setHeader("Set-Cookie", cookie);
    else if (Array.isArray(prev)) res.setHeader("Set-Cookie", [...prev, cookie]);
    else res.setHeader("Set-Cookie", [prev, cookie]);
}

function setSessionCookie(req, res, token, { maxAgeSec }) {
    const proto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
    const secure = proto === "https";
    const attrs = [
        `session=${encodeURIComponent(token)}`,
        `Max-Age=${Math.max(1, Number(maxAgeSec) || 3600)}`,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
    ];
    if (secure) attrs.push("Secure");
    setCookie(res, attrs.join("; "));
}

function clearSessionCookie(req, res) {
    const proto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
    const secure = proto === "https";
    const attrs = ["session=", "Max-Age=0", "Path=/", "HttpOnly", "SameSite=Lax"];
    if (secure) attrs.push("Secure");
    setCookie(res, attrs.join("; "));
}

function setTwofaCookie(req, res, token, age) {
    const tls = String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https" || req.socket?.encrypted;
    setCookie(res, `botinfo_2fa=${token}; Max-Age=${age}; Path=/api/auth; HttpOnly; SameSite=Strict${tls ? "; Secure" : ""}`);
}

const trustedCookieName = "__Host-botinfo_max_browser";
const trustedTtl = 30 * 24 * 60 * 60;
function trustedMaxClaims(req, user, secret) {
    const raw = parseCookies(req)[trustedCookieName];
    const claims = raw ? verifySession(raw, secret) : null;
    const proof = crypto.createHmac("sha256", secret).update("botinfo:trusted:" + user.password_hash).digest("hex");
    return claims?.scope === "botinfo:max:trusted" && claims.uid === String(user.id) &&
        timingSafeEqualStr(claims.proof || "", proof) ? claims : null;
}
function setTrustedMax(res, user, secret, link) {
    const proof = crypto.createHmac("sha256", secret).update("botinfo:trusted:" + user.password_hash).digest("hex");
    const token = signSession({scope:"botinfo:max:trusted", uid:String(user.id), proof, linkedAt:String(link.linked_at),
        exp:Date.now()+trustedTtl*1000}, secret);
    setCookie(res, trustedCookieName + "=" + token + "; Max-Age=" + trustedTtl + "; Path=/; HttpOnly; Secure; SameSite=Lax");
}

function finishLogin(req, res, user, secret, mfa = false) {
    const maxAgeSec = 14 * 24 * 60 * 60;
    const token = signSession({ uid: user.id, username: user.username, displayName: user.display_name || "",
        mfa, exp: Date.now() + maxAgeSec * 1000 }, secret);
    setSessionCookie(req, res, token, { maxAgeSec });
    sendJson(res, 200, { ok: true, user: { id: user.id, username: user.username, displayName: user.display_name || "" } });
}

function allowedLink(link) {
    try {
        const u = new URL(link);
        return u.origin === "https://max.ru" && /^tw_[A-Za-z0-9_-]+$/.test(u.searchParams.get("start")) ? u.href : "";
    } catch { return ""; }
}

function pendingEnrollment(req, secret) {
    const token = parseCookies(req).botinfo_2fa;
    const pending = token ? verifySession(token, secret) : null;
    return pending?.scope === "botinfo:max:enroll" && allowedLink(pending.link) ? pending : null;
}

function pendingView(p, now = Date.now()) {
    const hasCode = Boolean(p.challenge && (p.codeUntil || p.exp) > now);
    const out = {ok:true,pending:true};
    const wait = Math.max(0, Math.ceil(((p.retryAt || 0)-now)/1000));
    if (wait) out.retry_after = wait;
    if (!hasCode) out.noCode = true;
    if (p.deliveryError) out.deliveryError = true;
    return out;
}

function endPending(req, res, user, secret, result, previous = null) {
    const now = Date.now();
    const sent = result.ok && /^[a-f0-9]{32}$/.test(result.challenge_id || "");
    if (!sent && result.error === "not_linked") return sendTwofaError(res,result);
    const expiry = previous?.exp || now + 900000;
    const attemptsCooldown = result.error === "rate_limited" ? Math.min(86400, Math.max(1, Number(result.retry_after)||60)) : 0;
    const next = {
        scope:"botinfo:max:pending",uid:String(user.id),username:user.username,
        challenge:sent ? result.challenge_id : (previous?.challenge || null),
        codeUntil:sent ? now + 300000 : (previous?.codeUntil || (previous?.challenge ? previous.exp : 0)),
        retryAt:attemptsCooldown ? now+attemptsCooldown*1000 : (sent ? now+60000 : now+15000),
        deliveryError:!sent && !attemptsCooldown,
        exp:expiry,
    };
    setTwofaCookie(req,res,signSession(next,secret),Math.max(1,Math.ceil((expiry-now)/1000)));
    sendJson(res,200,pendingView(next));
}

function sendTwofaError(res, result) {
    const error = result.error || "max_unavailable";
    if (error === "rate_limited") res.setHeader("Retry-After", String(Number(result.retry_after) || 60));
    sendJson(res, error === "max_unavailable" ? 503 : error === "rate_limited" ? 429 : 403,
        { ok: false, error, ...(Number.isInteger(result.attempts_left) ? { attempts_left: result.attempts_left } : {}) });
}

export function observedClientIp(req) {
    const normalize = value => String(value || "").trim().replace(/^::ffff:/i, "");
    const peer=normalize(req.socket?.remoteAddress);
    if (peer === "127.0.0.1" || peer === "::1") {
        // Production Nginx appends its observed source to X-Forwarded-For.
        const last=normalize(String(req.headers["x-forwarded-for"] || "").split(",").at(-1));
        return isIP(last) ? last : "";
    }
    return isIP(peer) ? peer : "";
}

function safeApiError(err) {
    const status = err?.response?.status;
    const data = err?.response?.data;
    const message = err?.message || "request failed";
    return { message, status: Number.isFinite(status) ? status : null, data: data ?? null };
}

function maxApiErrorCode(err) {
    const d = err?.response?.data;
    return String(d?.code || d?.error?.code || d?.data?.code || "").trim() || null;
}

function isChatDenied(err) {
    return maxApiErrorCode(err) === "chat.denied";
}

async function readMultipartFile(req, { maxBytes = 50 * 1024 * 1024 } = {}) {
    return await new Promise((resolve, reject) => {
        const bb = Busboy({
            headers: req.headers,
            limits: { files: 1, fileSize: maxBytes },
        });

        let got = null;
        let ended = false;

        bb.on("file", (_name, stream, info) => {
            const chunks = [];
            let size = 0;

            stream.on("data", (d) => {
                size += d.length;
                chunks.push(d);
            });
            stream.on("limit", () => {
                stream.resume();
                reject(new Error("file too large"));
            });
            stream.on("end", () => {
                got = {
                    filename: info?.filename || "upload.bin",
                    mimeType: info?.mimeType || "application/octet-stream",
                    buffer: Buffer.concat(chunks),
                    size,
                };
            });
        });

        bb.on("error", (err) => reject(err));
        bb.on("finish", () => {
            ended = true;
            resolve(got);
        });

        req.pipe(bb);

        setTimeout(() => {
            if (!ended) reject(new Error("upload timeout"));
        }, 60_000).unref?.();
    });
}

function inferMembersCount(membersPayload) {
    if (!membersPayload) return null;
    if (Array.isArray(membersPayload)) return membersPayload.length;
    if (Number.isFinite(membersPayload?.count)) return Number(membersPayload.count);
    if (Number.isFinite(membersPayload?.total)) return Number(membersPayload.total);
    if (Number.isFinite(membersPayload?.total_count)) return Number(membersPayload.total_count);
    if (Number.isFinite(membersPayload?.members_count)) return Number(membersPayload.members_count);
    if (Number.isFinite(membersPayload?.membersCount)) return Number(membersPayload.membersCount);
    return null;
}

function normalizeMembersPayload(payload) {
    if (!payload) return { members: [], marker: null, membersCount: null, raw: payload };
    if (Array.isArray(payload)) return { members: payload, marker: null, membersCount: payload.length, raw: payload };
    const members = Array.isArray(payload?.members)
        ? payload.members
        : Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload?.items)
            ? payload.items
            : [];
    const marker = payload?.marker ?? payload?.next_marker ?? payload?.nextMarker ?? null;
    const membersCount = inferMembersCount(payload);
    return { members, marker, membersCount, raw: payload };
}

function memberIdOf(m) {
    return String(m?.user_id ?? m?.id ?? "").trim();
}

async function fetchChatMembersCount(maxApi, chatId, { pageSize = 100, maxPages = 200, maxMembers = 5000 } = {}) {
    const fast = await maxApi.getChatMembers(chatId, { count: 1 });
    const fastTotal = inferMembersCount(fast);
    if (Number.isFinite(fastTotal) && fastTotal >= 0) return fastTotal;

    const seen = new Set();
    let marker = null;
    const seenMarkers = new Set();

    for (let page = 0; page < maxPages; page++) {
        const params = { count: pageSize };
        if (marker) params.marker = marker;
        const raw = await maxApi.getChatMembers(chatId, params);
        const parsed = normalizeMembersPayload(raw);

        for (const m of parsed.members || []) {
            const id = memberIdOf(m);
            if (!id) continue;
            seen.add(id);
            if (seen.size >= maxMembers) break;
        }

        if (seen.size >= maxMembers) break;

        const next = parsed.marker;
        if (!next) {
            marker = null;
            break;
        }
        if (seenMarkers.has(next)) {
            marker = null;
            break;
        }
        seenMarkers.add(next);
        marker = next;
    }

    return seen.size;
}

async function fetchAllChatMembers(maxApi, chatId, { pageSize = 100, maxPages = 200, maxAccumulate = 5000 } = {}) {
    const acc = [];
    const seen = new Set();
    let marker = null;
    let membersCount = null;
    const seenMarkers = new Set();

    for (let page = 0; page < maxPages; page++) {
        const params = { count: pageSize };
        if (marker) params.marker = marker;
        const raw = await maxApi.getChatMembers(chatId, params);
        const parsed = normalizeMembersPayload(raw);

        if (membersCount == null && parsed.membersCount != null) membersCount = parsed.membersCount;

        for (const m of parsed.members || []) {
            const id = memberIdOf(m);
            if (id) {
                if (seen.has(id)) continue;
                seen.add(id);
            }
            acc.push(m);
            if (acc.length >= maxAccumulate) break;
        }

        if (acc.length >= maxAccumulate) break;

        const next = parsed.marker;
        if (!next) {
            marker = null;
            break;
        }
        if (seenMarkers.has(next)) {
            marker = null;
            break;
        }
        seenMarkers.add(next);
        marker = next;

        if (membersCount != null && acc.length >= membersCount) break;
    }

    return { members: acc, membersCount: membersCount ?? acc.length, marker };
}

function normalizeChatsPayload(payload) {
    if (!payload) return { chats: [], marker: null, raw: payload };
    if (Array.isArray(payload)) return { chats: payload, marker: null, raw: payload };
    const chats = Array.isArray(payload?.chats)
        ? payload.chats
        : Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload?.items)
            ? payload.items
            : [];
    const marker = payload?.marker ?? payload?.next_marker ?? payload?.nextMarker ?? null;
    return { chats, marker, raw: payload };
}

function chatIdOf(c) {
    return String(c?.chat_id ?? c?.chatId ?? c?.id ?? "").trim();
}

function chatLabelOf(c) {
    return String(c?.title ?? c?.name ?? c?.chatTitle ?? c?.displayName ?? "").trim();
}

let snapshotJobInstance = null;
function snapshotJob() {
    if (!snapshotJobInstance) snapshotJobInstance = createSnapshotJob({ fetchAllChatMembers, isChatDenied, safeApiError });
    return snapshotJobInstance;
}

// Server-side schedule (SNAPSHOT_INTERVAL_MIN, default 30; 0 disables).
export function scheduleSnapshots(ctx) {
    return snapshotJob().schedule(ctx);
}

export async function handleApi(req, res, url, ctx) {
    const { db, adminToken, maxApi, twofa, enrollmentHub = twofa } = ctx;

    if (req.method === "GET" && url.pathname === "/api/health") {
        sendJson(res, 200, { ok: true });
        return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/me") {
        const secret = String(process.env.AUTH_SECRET || "").trim();
        if (!secret) {
            sendJson(res, 200, { ok: true, user: null, auth: "disabled" });
            return;
        }
        const s = getSessionFromCookie(req, secret);
        const user = s && await getUserByUsername(db, s.username);
        if (!user || user.disabled_at || String(user.id) !== String(s.uid) || ((twofa || user.requires_max) && s.mfa !== true)) {
            const enroll = enrollmentHub && pendingEnrollment(req,secret);
            const pending=enrollmentHub && twofaCookie(req,secret,verifySession);
            sendJson(res, 200, {ok:true,user:null,...(pending ? pendingView(pending) : {pending:false}),
                ...(enroll ? {enrollUrl:enroll.link} : {})});
            return;
        }
        sendJson(res, 200, { ok: true, user: { id: s.uid, username: s.username, displayName: s.displayName || "" } });
        return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/setup") {
        const body = await readJson(req, 2048);
        const token = typeof body?.token === "string" ? body.token : "";
        const password = typeof body?.password === "string" ? body.password : "";
        if (!/^[a-f0-9]{64}$/.test(token)) return sendJson(res,400,{ok:false,error:"setup_invalid"});
        if ([...password].length<16 || Buffer.byteLength(password)>72 || !/[\p{Lu}]/u.test(password) ||
            !/[\p{Ll}]/u.test(password) || !/[0-9]/.test(password) || !/[^\p{L}\p{N}\s]/u.test(password))
            return sendJson(res,400,{ok:false,error:"password_policy"});
        if (!enrollmentHub) return sendJson(res,503,{ok:false,error:"max_unavailable"});
        const hash=crypto.createHash("sha256").update(token).digest("hex");
        const conn=await db.getConnection();
        let username;
        try {
            await conn.beginTransaction();
            const [[row]]=await conn.execute("SELECT id,username FROM users WHERE setup_hash=? AND setup_until>? AND requires_max=1 AND disabled_at IS NULL FOR UPDATE",[hash,Date.now()]);
            if (!row) {
                await conn.rollback();
                return sendJson(res,403,{ok:false,error:"setup_invalid"});
            }
            await conn.execute("UPDATE users SET password_hash=?, setup_hash=NULL, setup_until=NULL WHERE id=?",
                [await bcrypt.hash(password,12),row.id]);
            username=row.username;
            await conn.commit();
        } catch(e) { await conn.rollback(); throw e; } finally {conn.release();}
        return sendJson(res,200,{ok:true,username});
    }

    if (req.method === "POST" && url.pathname === "/api/auth/login") {
        const secret = String(process.env.AUTH_SECRET || "").trim();
        if (!secret) {
            sendJson(res, 400, { ok: false, error: "AUTH_SECRET is not configured" });
            return;
        }
        const body = await readJson(req);
        const username = String(body?.username || "").trim();
        const password = String(body?.password || "");
        if (!username || username.length > 64 || !password || Buffer.byteLength(password) > 1024) {
            sendJson(res, 400, { ok: false, error: "username and password are required" });
            return;
        }
        const user = await getUserByUsername(db, username);
        const identity = user ? "user:" + user.id : "missing:" + username.normalize("NFKC").toLowerCase();
        const key = crypto.createHmac("sha256", secret).update(identity).digest("hex");
        const passwordResult = await checkPasswordWithLock(db, key, async () => {
            if (user && !user.disabled_at) return verifyUserPassword(user, password);
            await verifyUserPassword({ password_hash: "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy" }, password);
            return false;
        });
        if (passwordResult.retryAfter) {
            res.setHeader("Retry-After", String(passwordResult.retryAfter));
            sendJson(res, 429, { ok: false, error: "password_locked", retry_after: passwordResult.retryAfter });
            return;
        }
        if (!passwordResult.ok) {
            sendJson(res, 401, { ok: false, error: "invalid credentials" });
            return;
        }
        if (!twofa && !user.requires_max) return finishLogin(req,res,user,secret);
        if (!enrollmentHub) return sendTwofaError(res,{error:"max_unavailable"});
        const userId=String(user.id);
        const trusted=trustedMaxClaims(req,user,secret);
        if (trusted) {
            const linked=await enrollmentHub("GET","/link/status?user_id="+encodeURIComponent(userId));
            if (linked.ok && linked.linked && linked.linked_at != null && String(linked.linked_at)===trusted.linkedAt)
                return finishLogin(req,res,user,secret,true);
        }
        const pending = twofaCookie(req,secret,verifySession);
        if (pending?.uid===userId && !pendingView(pending).noCode) return sendJson(res,200,pendingView(pending));
        if (pending?.uid===userId && pending.retryAt > Date.now()) return sendJson(res,200,pendingView(pending));
        const oldEnrollment=pendingEnrollment(req,secret);
        if(oldEnrollment?.uid===userId) return sendJson(res,200,{ok:true,enrollUrl:oldEnrollment.link});
        const challenge=await enrollmentHub("POST","/challenge",{user_id:userId,ip: observedClientIp(req), user_agent:String(req.headers["user-agent"]||"").slice(0,256)});
        if (challenge.error!=="not_linked" || !user.requires_max) return endPending(req,res,user,secret,challenge);
        const started=await enrollmentHub("POST","/link/start",{user_id:userId,user_label:user.display_name || user.username});
        const link=started.ok && allowedLink(started.link_url);
        if (!link) return sendTwofaError(res,{error:"max_unavailable"});
        setTwofaCookie(req,res,signSession({scope:"botinfo:max:enroll",uid:userId,username:user.username,link,exp:Date.now()+600000},secret),600);
        return sendJson(res,200,{ok:true,enrollUrl:link});
        return;
    }

    if (req.method === "POST" && url.pathname === "/api/auth/enroll") {
        const secret=String(process.env.AUTH_SECRET || "").trim();
        const p=secret && enrollmentHub && pendingEnrollment(req,secret);
        if (!p) return sendJson(res,401,{ok:false,error:"max_session_expired"});
        const user=await getUserByUsername(db,p.username);
        if (!user || user.disabled_at || !user.requires_max || String(user.id)!==p.uid)
            return sendJson(res,401,{ok:false,error:"max_session_expired"});
        const status=await enrollmentHub("GET","/link/status?user_id="+encodeURIComponent(p.uid));
        if (!status.ok) return sendTwofaError(res,status);
        if (!status.linked) return sendTwofaError(res,{error:"max_not_confirmed"});
        const result=await enrollmentHub("POST","/challenge",{user_id:p.uid,ip: observedClientIp(req), user_agent:String(req.headers["user-agent"]||"").slice(0,256)});
        return endPending(req,res,user,secret,result);
    }

    if (req.method === "POST" && url.pathname === "/api/auth/resend") {
        const secret=String(process.env.AUTH_SECRET || "").trim();
        const p=secret && enrollmentHub && twofaCookie(req,secret,verifySession);
        if (!p) return sendJson(res,401,{ok:false,error:"max_session_expired"});
        const user=await getUserByUsername(db,p.username);
        if (!user || user.disabled_at || String(user.id)!==p.uid || (!twofa && !user.requires_max))
            return sendJson(res,401,{ok:false,error:"max_session_expired"});
        if (p.retryAt>Date.now()) return sendJson(res,200,pendingView(p));
        const result=await enrollmentHub("POST","/challenge",{user_id:p.uid,ip: observedClientIp(req), user_agent:String(req.headers["user-agent"]||"").slice(0,256)});
        return endPending(req,res,user,secret,result,p);
    }

    if (req.method === "POST" && url.pathname === "/api/auth/verify") {
        const secret = String(process.env.AUTH_SECRET || "").trim();
        const pending = enrollmentHub && secret ? twofaCookie(req, secret, verifySession) : null;
        if (!pending) return sendJson(res, 401, { ok: false, error: "max_session_expired" });
        const body = await readJson(req, 2048);
        const code = typeof body?.code === "string" ? body.code.trim() : "";
        if (!/^\d{6}$/.test(code) && !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(code))
            return sendJson(res, 400, { ok: false, error: "invalid_code_format" });
        const user = await getUserByUsername(db, pending.username);
        if (!user || user.disabled_at || String(user.id) !== pending.uid || (!twofa && !user.requires_max)) return sendJson(res, 401, { ok: false, error: "max_session_expired" });
        if (/^\d{6}$/.test(code) && pendingView(pending).noCode) return sendJson(res,400,{ok:false,error:"max_code_needed"});
        const result = /^\d{6}$/.test(code)
            ? await enrollmentHub("POST", "/verify", { challenge_id: pending.challenge, user_id: pending.uid, code })
            : await enrollmentHub("POST", "/recovery/verify", { user_id: pending.uid, code: code.toUpperCase() });
        if (!result.ok) return sendTwofaError(res, result);
        setTwofaCookie(req, res, "", 0);
        if (body.remember === true && /^\d{6}$/.test(code)) {
            const linked=await enrollmentHub("GET","/link/status?user_id="+encodeURIComponent(pending.uid));
            if (linked.ok && linked.linked && linked.linked_at != null) setTrustedMax(res,user,secret,linked);
        }
        if (user.requires_max) {
            await db.execute("UPDATE users SET disabled_at=CURRENT_TIMESTAMP(3) WHERE id=1 AND username='admin' AND requires_max=0 AND disabled_at IS NULL");
        }
        return finishLogin(req, res, user, secret, true);
    }

    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
        clearSessionCookie(req, res);
        setTwofaCookie(req, res, "", 0);
        sendJson(res, 200, { ok: true });
        return;
    }

    if (!await requireAdmin(req, res, adminToken, twofa, db)) return;

    if (req.method === "GET" && url.pathname === "/api/schedule-stats") {
        if (!String(process.env.AUTH_SECRET || "").trim()) {
            return sendJson(res, 503, { ok: false, error: "schedule_stats_unavailable" });
        }
        try {
            const { readFile } = await import("node:fs/promises");
            const stats = JSON.parse(await readFile(process.env.SCHEDULE_STATS_FILE || "./data/schedule-stats.json", "utf8"));
            return sendJson(res, 200, { ok: true, stats });
        } catch {
            return sendJson(res, 503, { ok: false, error: "schedule_stats_unavailable" });
        }
    }

    if (req.method === "GET" && url.pathname === "/api/overview") {
        const o = await getOverview(db);
        sendJson(res, 200, { ok: true, overview: o });
        return;
    }

    if (req.method === "GET" && url.pathname === "/api/tracked-chats") {
        const chats = await listTrackedChatsWithLatestSnapshot(db);
        sendJson(res, 200, { ok: true, chats });
        return;
    }

    if (req.method === "POST" && url.pathname === "/api/tracked-chats") {
        const body = await readJson(req);
        const chatId = String(body?.chatId || "").trim();
        const label = String(body?.label || "").trim();
        if (!/^-?[1-9]\d{0,19}$/.test(chatId) || label.length > 255) {
            sendJson(res, 400, { ok: false, error: "Некорректный ID чата или название" });
            return;
        }
        await upsertTrackedChat(db, { chatId, label: label || null });
        sendJson(res, 200, { ok: true });
        return;
    }

    if (req.method === "POST" && url.pathname === "/api/tracked-chats/import-max") {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        try {
            const body = (await readJson(req)) || {};
            // MAX API обычно лимитирует count (часто 100). Дадим возможность переопределить,
            // но безопасно ограничим сверху.
            const count = Math.max(1, Math.min(100, Number(body?.count || 100) || 100));
            const prefetchMembersCount = body?.prefetchMembersCount !== false;
            const syncDeleteInaccessible = body?.syncDeleteInaccessible === true;

            const imported = [];
            const seen = new Set();
            let marker = String(body?.marker || "").trim() || null;
            let pages = 0;
            let membersCountFetched = 0;
            const membersCountErrors = [];
            const accessibleChatIds = new Set();

            // Safety limit to avoid infinite loops if API keeps returning the same marker.
            for (let page = 0; page < 50; page++) {
                pages = page + 1;
                const params = { count };
                if (marker) params.marker = marker;
                const payload = await maxApi.listChats(params);
                const parsed = normalizeChatsPayload(payload);

                for (const c of parsed.chats) {
                    const chatId = chatIdOf(c);
                    if (!chatId) continue;
                    if (seen.has(chatId)) continue;
                    seen.add(chatId);
                    accessibleChatIds.add(chatId);
                    const label = chatLabelOf(c) || null;

                    if (prefetchMembersCount) {
                        try {
                            const existing = await getLatestMembersSnapshot(db, { chatId });
                            if (!existing?.takenAt) {
                                const membersCount = await fetchChatMembersCount(maxApi, chatId);
                                await insertSnapshot(db, { chatId, chat: c, members: null, membersCount });
                                membersCountFetched += 1;
                            }
                        } catch (err) {
                            if (isChatDenied(err)) {
                                accessibleChatIds.delete(chatId);
                                continue;
                            }
                            membersCountErrors.push({ chatId, error: safeApiError(err) });
                        }
                    }

                    await upsertTrackedChat(db, { chatId, label });
                    imported.push({ chatId, label });

                    if (prefetchMembersCount) {
                        // If we got denied earlier, we would have continued and not added the chat.
                        // Nothing else to do here.
                    }
                }

                if (!parsed.marker || parsed.marker === marker) break;
                marker = parsed.marker;
                if (imported.length >= 5000) break;
            }

            const deletedInaccessible = [];
            if (syncDeleteInaccessible) {
                const tracked = await listTrackedChatsWithLatestSnapshot(db);
                for (const t of tracked) {
                    if (!accessibleChatIds.has(t.chatId)) {
                        await removeTrackedChat(db, { chatId: t.chatId });
                        deletedInaccessible.push(t.chatId);
                    }
                }
            }

            sendJson(res, 200, {
                ok: true,
                importedCount: imported.length,
                pages,
                lastMarker: marker,
                imported,
                ...(prefetchMembersCount ? { membersCountFetched, membersCountErrors } : {}),
                ...(syncDeleteInaccessible ? { deletedInaccessibleCount: deletedInaccessible.length, deletedInaccessible } : {}),
            });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "MAX не вернул список чатов. Добавьте чат по chat_id.", details: safeApiError(err) });
        }
        return;
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/tracked-chats/")) {
        const chatId = decodeURIComponent(url.pathname.slice("/api/tracked-chats/".length));
        if (!chatId) {
            sendJson(res, 400, { ok: false, error: "chatId is required" });
            return;
        }
        const ok = await removeTrackedChat(db, { chatId });
        sendJson(res, 200, { ok: true, deleted: ok });
        return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/snapshots/")) {
        const chatId = decodeURIComponent(url.pathname.slice("/api/snapshots/".length));
        const limit = url.searchParams.get("limit") || "20";
        const snaps = await listSnapshots(db, { chatId, limit });
        sendJson(res, 200, { ok: true, snapshots: snaps });
        return;
    }

    if (req.method === "POST" && url.pathname.startsWith("/api/tracked-chats/") && url.pathname.endsWith("/refresh")) {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const base = url.pathname.slice(0, -"/refresh".length);
        const chatId = decodeURIComponent(base.slice("/api/tracked-chats/".length));
        if (!chatId) {
            sendJson(res, 400, { ok: false, error: "chatId is required" });
            return;
        }
        if (!(await trackedChatExists(db, { chatId }))) {
            sendJson(res, 404, { ok: false, error: "chatId is not tracked" });
            return;
        }
        try {
            const chat = await maxApi.getChat(chatId);
            const { members, membersCount } = await fetchAllChatMembers(maxApi, chatId);
            const snapshotId = await insertSnapshot(db, { chatId, chat, members, membersCount });
            sendJson(res, 200, { ok: true, snapshotId, membersCount });
        } catch (err) {
            if (isChatDenied(err)) {
                await removeTrackedChat(db, { chatId });
                sendJson(res, 403, {
                    ok: false,
                    error: "chat denied",
                    details: { ...safeApiError(err), code: "chat.denied", deleted: true },
                });
            } else {
                sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
            }
        }
        return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/tracked-chats/") && url.pathname.endsWith("/members")) {
        const base = url.pathname.slice(0, -"/members".length);
        const chatId = decodeURIComponent(base.slice("/api/tracked-chats/".length));
        if (!chatId) {
            sendJson(res, 400, { ok: false, error: "chatId is required" });
            return;
        }

        const source = String(url.searchParams.get("source") || "auto");
        const count = url.searchParams.get("count");
        const marker = url.searchParams.get("marker");

        if (!(await trackedChatExists(db, { chatId }))) {
            sendJson(res, 404, { ok: false, error: "chatId is not tracked" });
            return;
        }

        const wantApi = source === "api" || (source === "auto" && Boolean(maxApi));
        if (wantApi) {
            if (!maxApi) {
                sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
                return;
            }
            try {
                const params = {};
                if (count) params.count = Number(count);
                if (marker) params.marker = marker;
                const data = await maxApi.getChatMembers(chatId, params);
                sendJson(res, 200, { ok: true, source: "api", data });
            } catch (err) {
                sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
            }
            return;
        }

        const snap = await getLatestMembersSnapshot(db, { chatId });
        sendJson(res, 200, { ok: true, source: "snapshot", snapshot: snap });
        return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/tracked-chats/") && url.pathname.endsWith("/admins")) {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const base = url.pathname.slice(0, -"/admins".length);
        const chatId = decodeURIComponent(base.slice("/api/tracked-chats/".length));
        if (!chatId) {
            sendJson(res, 400, { ok: false, error: "chatId is required" });
            return;
        }
        if (!(await trackedChatExists(db, { chatId }))) {
            sendJson(res, 404, { ok: false, error: "chatId is not tracked" });
            return;
        }
        const count = url.searchParams.get("count");
        const marker = url.searchParams.get("marker");
        try {
            const params = {};
            if (count) params.count = Number(count);
            if (marker) params.marker = marker;
            const data = await maxApi.getChatAdmins(chatId, params);
            sendJson(res, 200, { ok: true, source: "api", data });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
        }
        return;
    }

    if (req.method === "POST" && url.pathname === "/api/refresh-all") {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        // Runs in the background; poll GET /api/refresh-status for progress.
        const body = await readJson(req).catch(() => null);
        const r = snapshotJob().start(ctx, { trigger: "manual", force: Boolean(body?.force) });
        sendJson(res, 202, { ok: true, started: r.started, job: { running: r.running, current: r.current, last: r.last }, results: [] });
        return;
    }

    if (req.method === "GET" && url.pathname === "/api/refresh-status") {
        sendJson(res, 200, { ok: true, job: snapshotJob().state() });
        return;
    }

    if (req.method === "POST" && url.pathname === "/api/notify") {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const body = await readJson(req);
        const text = String(body?.text || "").trim();
        const all = Boolean(body?.all);
        const chatIds = Array.isArray(body?.chatIds) ? body.chatIds.map((v) => String(v).trim()).filter(Boolean) : [];
        const attachments = normalizeAttachments(body?.attachments);
        if (!text) {
            sendJson(res, 400, { ok: false, error: "text is required" });
            return;
        }

        const tracked = await listTrackedChatsWithLatestSnapshot(db);
        const allowed = new Set(tracked.map((c) => c.chatId));
        const targets = all ? tracked.map((c) => c.chatId) : chatIds.filter((id) => allowed.has(id));
        if (!targets.length) {
            sendJson(res, 400, { ok: false, error: "no target chats selected" });
            return;
        }

        const results = [];
        for (const chatId of targets) {
            try {
                const data = await maxApi.sendMessage(chatId, { text, ...(attachments.length ? { attachments } : {}) });
                results.push({ chatId, ok: true, data });
            } catch (err) {
                results.push({ chatId, ok: false, details: safeApiError(err) });
            }
        }

        sendJson(res, 200, { ok: true, count: results.length, results });
        return;
    }

    if (req.method === "POST" && url.pathname === "/api/notify-user") {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const body = await readJson(req);
        const text = String(body?.text || "").trim();
        const userIdRaw = body?.userId ?? body?.user_id;
        const userId = String(userIdRaw || "").trim();
        const attachments = normalizeAttachments(body?.attachments);
        if (!userId) {
            sendJson(res, 400, { ok: false, error: "userId is required" });
            return;
        }
        if (!text) {
            sendJson(res, 400, { ok: false, error: "text is required" });
            return;
        }
        try {
            const data = await maxApi.sendMessageToUser(userId, { text, ...(attachments.length ? { attachments } : {}) });
            sendJson(res, 200, { ok: true, data });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
        }
        return;
    }

    if (req.method === "POST" && url.pathname === "/api/uploads") {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const type = String(url.searchParams.get("type") || "file").trim();
        try {
            const file = await readMultipartFile(req);
            if (!file?.buffer?.length) {
                sendJson(res, 400, { ok: false, error: "file is required" });
                return;
            }

            const created = await maxApi.createUpload(type);
            const uploadUrl = String(created?.url || "").trim();
            const tokenFromCreate = String(created?.token || "").trim() || null;
            if (!uploadUrl) {
                sendJson(res, 502, { ok: false, error: "max api upload url missing", details: { created } });
                return;
            }

            const fd = new FormData();
            fd.append("data", file.buffer, { filename: file.filename, contentType: file.mimeType });

            const uploadRes = await axios.post(uploadUrl, fd, {
                headers: {
                    ...fd.getHeaders(),
                    // docs show Authorization header for upload URL too
                    Authorization: String(process.env.MAX_API_TOKEN || "").trim() || undefined,
                },
                maxBodyLength: Infinity,
                maxContentLength: Infinity,
                timeout: 60_000,
                validateStatus: () => true,
            });

            const raw = uploadRes?.data;
            let parsed = null;
            if (typeof raw === "string") {
                try {
                    parsed = JSON.parse(raw);
                } catch {
                    parsed = null;
                }
            } else if (raw && typeof raw === "object") {
                parsed = raw;
            }

            // docs: for image/file payload comes from upload response; for video/audio token can come from createUpload
            const payload =
                parsed && typeof parsed === "object"
                    ? parsed
                    : tokenFromCreate
                      ? { token: tokenFromCreate }
                      : null;

            if (!payload) {
                sendJson(res, 502, {
                    ok: false,
                    error: "upload payload missing",
                    details: { created, uploadStatus: uploadRes?.status, data: raw },
                });
                return;
            }

            sendJson(res, 200, { ok: true, type, payload });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "upload failed", details: safeApiError(err) });
        }
        return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/tracked-chats/") && url.pathname.endsWith("/messages")) {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const base = url.pathname.slice(0, -"/messages".length);
        const chatId = decodeURIComponent(base.slice("/api/tracked-chats/".length));
        if (!chatId) {
            sendJson(res, 400, { ok: false, error: "chatId is required" });
            return;
        }
        if (!(await trackedChatExists(db, { chatId }))) {
            sendJson(res, 404, { ok: false, error: "chatId is not tracked" });
            return;
        }

        const count = Math.max(1, Math.min(100, Number(url.searchParams.get("count") || 50) || 50));
        const from = url.searchParams.get("from") || "";
        const to = url.searchParams.get("to") || "";

        try {
            const data = await maxApi.getMessages({ chat_id: chatId, count, ...(from ? { from } : {}), ...(to ? { to } : {}) });
            sendJson(res, 200, { ok: true, data });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
        }
        return;
    }

    if (req.method === "POST" && url.pathname.startsWith("/api/tracked-chats/") && url.pathname.endsWith("/messages")) {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const base = url.pathname.slice(0, -"/messages".length);
        const chatId = decodeURIComponent(base.slice("/api/tracked-chats/".length));
        if (!chatId) {
            sendJson(res, 400, { ok: false, error: "chatId is required" });
            return;
        }
        if (!(await trackedChatExists(db, { chatId }))) {
            sendJson(res, 404, { ok: false, error: "chatId is not tracked" });
            return;
        }
        const body = await readJson(req);
        const text = String(body?.text || "").trim();
        const attachments = normalizeAttachments(body?.attachments);
        if (!text && !attachments.length) {
            sendJson(res, 400, { ok: false, error: "text or attachments is required" });
            return;
        }
        const notify = body?.notify;
        const format = body?.format;

        const msgBody = {
            ...(text ? { text } : {}),
            ...(attachments.length ? { attachments } : {}),
            ...(typeof notify === "boolean" ? { notify } : {}),
            ...(format ? { format } : {}),
        };

        try {
            const data = await maxApi.sendMessage(chatId, msgBody);
            sendJson(res, 200, { ok: true, data });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
        }
        return;
    }

    if (req.method === "PUT" && url.pathname.startsWith("/api/messages/")) {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const messageId = decodeURIComponent(url.pathname.slice("/api/messages/".length));
        const body = await readJson(req);
        try {
            const data = await maxApi.updateMessage(messageId, body || {});
            sendJson(res, 200, { ok: true, data });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
        }
        return;
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/messages/")) {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        const messageId = decodeURIComponent(url.pathname.slice("/api/messages/".length));
        try {
            const data = await maxApi.deleteMessage(messageId);
            sendJson(res, 200, { ok: true, data });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
        }
        return;
    }

    if (req.method === "GET" && url.pathname === "/api/members-all") {
        const query = String(url.searchParams.get("query") || "").trim();
        const limit = Math.max(1, Math.min(500, Math.trunc(Number(url.searchParams.get("limit")) || 200)));
        const requestedPage = Math.max(1, Math.trunc(Number(url.searchParams.get("page")) || 1));
        const tracked = await all(db, "SELECT chat_id FROM tracked_chats");
        const chatIds = tracked.map((c) => c.chat_id);

        // We use the latest saved snapshots (DB) for fast global search.
        // Freshness depends on you pressing "Обновить (MAX API)" / refresh snapshot.
        const snaps = await listLatestMembersSnapshots(db, { chatIds });

        const q = query.toLowerCase().replace(/^@(?=.)/, "");
        const byUserId = new Map();

        function takeMembers(payload) {
            if (!payload) return [];
            if (Array.isArray(payload)) return payload;
            if (Array.isArray(payload.members)) return payload.members;
            if (Array.isArray(payload.data)) return payload.data;
            return [];
        }

        function mkName(m) {
            const fn = String(m?.first_name || "").trim();
            const ln = String(m?.last_name || "").trim();
            const full = `${fn} ${ln}`.trim();
            return full || String(m?.name || m?.username || m?.user_id || "").trim();
        }

        function matches(m, userIdStr) {
            if (!q) return true;
            const name = mkName(m).toLowerCase();
            const username = String(m?.username || "").toLowerCase();
            return name.includes(q) || username.includes(q) || userIdStr.includes(q);
        }

        for (const s of snaps) {
            const members = takeMembers(s.membersPayload);
            for (const m of members) {
                const uid = m?.user_id ?? m?.id;
                const userIdStr = String(uid ?? "").trim();
                if (!userIdStr) continue;
                if (!matches(m, userIdStr)) continue;

                if (!byUserId.has(userIdStr)) {
                    byUserId.set(userIdStr, {
                        userId: userIdStr,
                        name: mkName(m),
                        username: m?.username || "",
                        avatarUrl: m?.avatar_url || "",
                        fullAvatarUrl: m?.full_avatar_url || "",
                        chats: [],
                    });
                }
                const entry = byUserId.get(userIdStr);
                if (!entry.username && m?.username) entry.username = m.username;
                if (!entry.fullAvatarUrl && m?.full_avatar_url) entry.fullAvatarUrl = m.full_avatar_url;
                if (!entry.avatarUrl && m?.avatar_url) entry.avatarUrl = m.avatar_url;

                entry.chats.push({
                    chatId: s.chatId,
                    isOwner: Boolean(m?.is_owner),
                    isAdmin: Boolean(m?.is_admin),
                    customTitle: m?.custom_title || "",
                    joinTime: m?.join_time ?? null,
                    lastActivityTime: m?.last_activity_time ?? null,
                });
            }
        }

        const users = Array.from(byUserId.values())
            .map((u) => ({ ...u, chatsCount: u.chats.length }))
            .sort((a, b) => b.chatsCount - a.chatsCount || a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));

        const total = users.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const page = Math.min(requestedPage, totalPages);
        const start = (page - 1) * limit;
        sendJson(res, 200, { ok: true, query, page, total, totalPages, users: users.slice(start, start + limit) });
        return;
    }

    if (req.method === "GET" && url.pathname === "/api/max/chats") {
        if (!maxApi) {
            sendJson(res, 400, { ok: false, error: "MAX_API_TOKEN is not configured" });
            return;
        }
        try {
            const data = await maxApi.listChats(Object.fromEntries(url.searchParams.entries()));
            sendJson(res, 200, { ok: true, data });
        } catch (err) {
            sendJson(res, 502, { ok: false, error: "max api request failed", details: safeApiError(err) });
        }
        return;
    }

    sendJson(res, 404, { ok: false, error: "not found" });
}
