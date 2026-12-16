// Background refresh of chat snapshots (MAX API -> chat_snapshots).
//
// - One job at a time; callers get the running job's state instead of starting a second one.
// - Light mode (default): fetch the chat first and re-fetch members only when the chat changed
//   (last_event_time / participants_count) or the last snapshot is older than FULL_REFRESH_MAX_AGE_MS.
//   Unchanged chats get no new snapshot row; only tracked_chats.updated_at is touched ("checked").
// - Requests to MAX are rate limited (SNAPSHOT_RPS) and spread over a few workers; 429/5xx are retried.

import { run } from "../db/connection.js";
import { insertSnapshot } from "../models/snapshots.js";
import { listTrackedChatsWithLatestSnapshot, removeTrackedChat } from "../models/trackedChats.js";

const FULL_REFRESH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

function envNum(name, def) {
    const n = Number(process.env[name]);
    return Number.isFinite(n) && n > 0 ? n : def;
}

function createLimiter(rps) {
    const gap = 1000 / rps;
    let next = 0;
    return async function limited(fn) {
        const now = Date.now();
        const wait = Math.max(0, next - now);
        next = Math.max(now, next) + gap;
        if (wait) await sleep(wait);
        return fn();
    };
}

function isRetryable(err) {
    const status = Number(err?.response?.status);
    if (status === 429 || status >= 500) return true;
    const code = String(err?.code || "");
    return code === "ECONNRESET" || code === "ETIMEDOUT" || code === "ECONNABORTED" || code === "EAI_AGAIN";
}

async function withRetry(fn, tries = 3) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await fn();
        } catch (err) {
            if (attempt >= tries || !isRetryable(err)) throw err;
            const status = Number(err?.response?.status);
            await sleep(status === 429 ? 2000 * attempt : 800 * attempt);
        }
    }
}

function tsMs(v) {
    if (v == null) return 0;
    const d = v instanceof Date ? v : new Date(String(v));
    const t = d.getTime();
    return Number.isFinite(t) ? t : 0;
}

function chatUnchanged(chat, prev) {
    if (!prev || !prev.chat) return false;
    const a = chat?.last_event_time;
    const b = prev.chat?.last_event_time;
    if (a == null || b == null || String(a) !== String(b)) return false;
    const pa = chat?.participants_count;
    const pb = prev.chat?.participants_count;
    if (pa != null && pb != null && Number(pa) !== Number(pb)) return false;
    return true;
}

export function createSnapshotJob({ fetchAllChatMembers, isChatDenied, safeApiError }) {
    let current = null; // running job state
    let last = null; // last finished job state

    function publicState() {
        return { running: Boolean(current), current: current ? { ...current } : null, last: last ? { ...last } : null };
    }

    async function refreshOne(ctx, c, { force, limited }) {
        const { db, maxApi } = ctx;
        const prev = c.latestSnapshot;
        const chat = await withRetry(() => limited(() => maxApi.getChat(c.chatId)));

        const prevAge = prev ? Date.now() - tsMs(prev.takenAt) : Infinity;
        if (!force && prevAge < FULL_REFRESH_MAX_AGE_MS && chatUnchanged(chat, prev)) {
            await run(db, "UPDATE tracked_chats SET updated_at = CURRENT_TIMESTAMP(3) WHERE chat_id = ?", [c.chatId]);
            return "skipped";
        }

        const limitedApi = { getChatMembers: (id, params) => withRetry(() => limited(() => maxApi.getChatMembers(id, params))) };
        const { members, membersCount } = await fetchAllChatMembers(limitedApi, c.chatId);
        await insertSnapshot(db, { chatId: c.chatId, chat, members, membersCount });
        return "refreshed";
    }

    async function runJob(ctx, job, { force }) {
        const { db } = ctx;
        const limited = createLimiter(envNum("SNAPSHOT_RPS", 20));
        const workers = Math.max(1, Math.min(8, envNum("SNAPSHOT_CONCURRENCY", 4)));
        try {
            const chats = await listTrackedChatsWithLatestSnapshot(db);
            job.total = chats.length;
            let idx = 0;
            const worker = async () => {
                while (idx < chats.length) {
                    const c = chats[idx++];
                    try {
                        const r = await refreshOne(ctx, c, { force, limited });
                        if (r === "skipped") job.skipped++;
                        else job.refreshed++;
                    } catch (err) {
                        if (isChatDenied(err)) {
                            await removeTrackedChat(db, { chatId: c.chatId }).catch(() => {});
                            job.deleted++;
                        } else {
                            job.failed++;
                            if (job.errors.length < 20) job.errors.push({ chatId: c.chatId, details: safeApiError(err) });
                        }
                    } finally {
                        job.done++;
                    }
                }
            };
            await Promise.all(Array.from({ length: workers }, worker));
        } catch (err) {
            job.error = String(err?.message || err);
        } finally {
            job.finishedAt = new Date().toISOString();
            job.durationMs = Date.now() - tsMs(job.startedAt);
            last = job;
            current = null;
            // eslint-disable-next-line no-console
            console.log(
                `[snapshots] ${job.trigger}${job.force ? " (full)" : ""}: ${job.done}/${job.total} in ${Math.round(job.durationMs / 1000)}s,` +
                    ` refreshed ${job.refreshed}, unchanged ${job.skipped}, failed ${job.failed}, removed ${job.deleted}${job.error ? `, error: ${job.error}` : ""}`,
            );
        }
    }

    function start(ctx, { trigger = "manual", force = false } = {}) {
        if (current) return { started: false, ...publicState() };
        if (!ctx?.maxApi) throw new Error("MAX_API_TOKEN is not configured");
        current = {
            id: Date.now(),
            trigger,
            force: Boolean(force),
            startedAt: new Date().toISOString(),
            finishedAt: null,
            durationMs: null,
            total: 0,
            done: 0,
            refreshed: 0,
            skipped: 0,
            failed: 0,
            deleted: 0,
            errors: [],
            error: null,
        };
        runJob(ctx, current, { force: Boolean(force) });
        return { started: true, ...publicState() };
    }

    function schedule(ctx) {
        const intervalMin = Number(process.env.SNAPSHOT_INTERVAL_MIN ?? 30);
        if (!ctx?.maxApi || !Number.isFinite(intervalMin) || intervalMin <= 0) return null;
        const tick = () => {
            try {
                start(ctx, { trigger: "schedule" });
            } catch {
                // ignore
            }
        };
        const first = setTimeout(tick, 3 * 60 * 1000);
        const every = setInterval(tick, intervalMin * 60 * 1000);
        first.unref?.();
        every.unref?.();
        return { intervalMin };
    }

    return { start, state: publicState, schedule };
}
