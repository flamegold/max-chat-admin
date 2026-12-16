// Разработано Нижневартовским государственным университетом (НВГУ).

import dotenv from "dotenv";
import http from "http";
import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

import { initDb } from "./db/connection.js";
import { handleApi, scheduleSnapshots } from "./controllers/api.js";
import { createMaxApiClient } from "./controllers/max-api.js";
import { createTwofaClient } from "./controllers/twofa.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, ".env") });
dotenv.config();

const HOST = String(process.env.HOST || "127.0.0.1").trim();
const PORT = Number(process.env.PORT || 3100);
const ADMIN_TOKEN = String(process.env.ADMIN_TOKEN || "").trim();
const MAX_API_TOKEN = String(process.env.MAX_API_TOKEN || "").trim();
const MAX_API_BASE_URL = String(process.env.MAX_API_BASE_URL || "https://platform-api2.max.ru").trim();

if (String(process.env.AUTH_SECRET || "").trim().length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters");

const MIGRATIONS_DIR = path.join(__dirname, "db", "migrations");
const DIST_DIR = path.join(__dirname, "dist");

const mysqlConfig = {
    socketPath: process.env.MYSQL_SOCKET || undefined,
    host: String(process.env.MYSQL_HOST || "127.0.0.1").trim(),
    port: Number(process.env.MYSQL_PORT || 3306),
    user: String(process.env.MYSQL_USER || "botinfo").trim(),
    password: String(process.env.MYSQL_PASSWORD || ""),
    database: String(process.env.MYSQL_DATABASE || "max_chat_admin").trim(),
};

function contentType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    switch (ext) {
        case ".html":
            return "text/html; charset=utf-8";
        case ".css":
            return "text/css; charset=utf-8";
        case ".js":
            return "text/javascript; charset=utf-8";
        case ".json":
            return "application/json; charset=utf-8";
        case ".svg":
            return "image/svg+xml";
        case ".png":
            return "image/png";
        case ".ico":
            return "image/x-icon";
        default:
            return "application/octet-stream";
    }
}

function sendText(res, status, body) {
    res.writeHead(status, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
    });
    res.end(body);
}

async function serveStatic(req, res, urlPath) {
    try {
        const clean = urlPath.split("?")[0];
        const rel = clean === "/" ? "/index.html" : clean;
        const filePath = path.join(DIST_DIR, rel);
        const resolved = path.resolve(filePath);
        if (!resolved.startsWith(path.resolve(DIST_DIR) + path.sep)) {
            sendText(res, 400, "bad request");
            return true;
        }
        const stat = await fs.stat(resolved).catch(() => null);
        if (stat?.isFile()) {
            const buf = await fs.readFile(resolved);
            res.writeHead(200, { "Content-Type": contentType(resolved), "Cache-Control": "no-store" });
            res.end(buf);
            return true;
        }
        const indexPath = path.join(DIST_DIR, "index.html");
        const indexStat = await fs.stat(indexPath).catch(() => null);
        if (indexStat?.isFile()) {
            const buf = await fs.readFile(indexPath);
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
            res.end(buf);
            return true;
        }
        return false;
    } catch {
        return false;
    }
}

const db = await initDb({ mysqlConfig, migrationsDir: MIGRATIONS_DIR });
let maxApi = null;
try {
    maxApi = createMaxApiClient({ token: MAX_API_TOKEN, baseUrl: MAX_API_BASE_URL });
} catch {
    maxApi = null;
}

const twofaRequired = process.env.BOTINFO_TWOFA_REQUIRED === "1";
const hubSecret = String(process.env.BOTINFO_TWOFA_SECRET || "");
if (twofaRequired && !String(process.env.AUTH_SECRET || "").trim()) throw new Error("AUTH_SECRET is required with MAX 2FA");
const enrollmentHub = hubSecret ? createTwofaClient({base:process.env.BOTINFO_TWOFA_URL, secret:hubSecret}) : null;
if (twofaRequired && !enrollmentHub) throw new Error("Missing required MAX configuration");
const twofa = twofaRequired ? enrollmentHub : null;
const ctx = { db, adminToken: ADMIN_TOKEN, maxApi, twofa, enrollmentHub };
const throttleCleanup = setInterval(() => {
    db.execute("DELETE FROM login_throttle WHERE GREATEST(window_until, blocked_until) < ? LIMIT 1000", [Date.now() - 86400000])
        .catch(() => console.warn("[auth] throttle cleanup failed"));
}, 3600000);
throttleCleanup.unref();

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
        if (url.pathname.startsWith("/api/")) {
            await handleApi(req, res, url, ctx);
            return;
        }

        const served = await serveStatic(req, res, url.pathname);
        if (!served) sendText(res, 404, "not found");
    } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ ok: false, error: "server error" }));
    }
});

server.listen(PORT, HOST, () => {
    // eslint-disable-next-line no-console
    console.log(`[max-chat-admin] listening on http://localhost:${PORT}`);
    const sched = scheduleSnapshots(ctx);
    // eslint-disable-next-line no-console
    console.log(sched ? `[snapshots] scheduled every ${sched.intervalMin} min` : "[snapshots] schedule disabled");
});
