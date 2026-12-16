import { all, run, get } from "../db/connection.js";

function normalizeJson(v) {
    if (v == null) return null;
    if (typeof v === "string") {
        try {
            return JSON.parse(v);
        } catch {
            return null;
        }
    }
    return v;
}

function takeMembers(payload) {
    if (!payload) return [];
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.members)) return payload.members;
    if (Array.isArray(payload?.data)) return payload.data;
    return [];
}

function maxLastActivityMs(membersPayload) {
    const members = takeMembers(membersPayload);
    let max = 0;
    for (const m of members) {
        const t = Number(m?.last_activity_time);
        if (!Number.isFinite(t) || t <= 0) continue;
        const ms = t > 1e12 ? t : t * 1000;
        if (ms > max) max = ms;
    }
    return max > 0 ? max : null;
}

function countAdmins(membersPayload) {
    const members = takeMembers(membersPayload);
    let c = 0;
    for (const m of members) if (m?.is_admin) c++;
    return c;
}

export async function listTrackedChatsWithLatestSnapshot(db) {
    const rows = await all(
        db,
        `
        SELECT
            tc.chat_id,
            tc.label,
            tc.enabled,
            tc.created_at,
            tc.updated_at,
            cs.id AS snapshot_id,
            cs.taken_at AS snapshot_taken_at,
            cs.members_count AS snapshot_members_count,
            cs.chat_json AS snapshot_chat_json,
            cs.members_json AS snapshot_members_json
        FROM tracked_chats tc
        LEFT JOIN chat_snapshots cs
            ON cs.id = (
                SELECT id FROM chat_snapshots
                WHERE chat_id = tc.chat_id
                ORDER BY taken_at DESC, id DESC
                LIMIT 1
            )
        ORDER BY tc.created_at DESC
        `
    );

    return rows.map((r) => {
        const chat = normalizeJson(r.snapshot_chat_json);
        const membersPayload = normalizeJson(r.snapshot_members_json);
        const lastActivityAtMs = maxLastActivityMs(membersPayload);
        return {
            chatId: r.chat_id,
            label: r.label || "",
            enabled: Boolean(r.enabled),
            createdAt: r.created_at,
            updatedAt: r.updated_at,
            latestSnapshot: r.snapshot_id
                ? {
                      id: r.snapshot_id,
                      takenAt: r.snapshot_taken_at,
                      membersCount: r.snapshot_members_count,
                      chat,
                      lastActivityAt: lastActivityAtMs ? new Date(lastActivityAtMs).toISOString() : null,
                      adminsCount: countAdmins(membersPayload),
                  }
                : null,
        };
    });
}

export async function upsertTrackedChat(db, { chatId, label }) {
    await run(
        db,
        `
        INSERT INTO tracked_chats(chat_id, label, enabled)
        VALUES (?, ?, 1)
        ON DUPLICATE KEY UPDATE
            label = COALESCE(VALUES(label), tracked_chats.label),
            updated_at = CURRENT_TIMESTAMP(3)
        `,
        [chatId, label || null]
    );
}

export async function removeTrackedChat(db, { chatId }) {
    const res = await run(db, "DELETE FROM tracked_chats WHERE chat_id = ?", [chatId]);
    return res.changes > 0;
}

export async function trackedChatExists(db, { chatId }) {
    const row = await get(db, "SELECT 1 AS ok FROM tracked_chats WHERE chat_id = ?", [chatId]);
    return Boolean(row?.ok);
}
