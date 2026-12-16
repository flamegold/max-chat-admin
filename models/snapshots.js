import { all, run } from "../db/connection.js";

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

export async function insertSnapshot(db, { chatId, chat, members, membersCount }) {
    const chatJson = JSON.stringify(chat ?? null);
    const membersJson = JSON.stringify(members ?? null);
    const res = await run(
        db,
        `
        INSERT INTO chat_snapshots(chat_id, chat_json, members_count, members_json)
        VALUES (?, ?, ?, ?)
        `,
        [chatId, chatJson, Number.isFinite(membersCount) ? membersCount : null, membersJson]
    );
    await run(db, "UPDATE tracked_chats SET updated_at = CURRENT_TIMESTAMP(3) WHERE chat_id = ?", [chatId]);
    return res.insertId;
}

export async function listSnapshots(db, { chatId, limit = 20 }) {
    const rows = await all(
        db,
        `
        SELECT id, taken_at, members_count, chat_json
        FROM chat_snapshots
        WHERE chat_id = ?
        ORDER BY taken_at DESC, id DESC
        LIMIT ?
        `,
        [chatId, Math.max(1, Math.min(200, Number(limit) || 20))]
    );

    return rows.map((r) => {
        const chat = normalizeJson(r.chat_json);
        return {
            id: r.id,
            takenAt: r.taken_at,
            membersCount: r.members_count,
            chat,
        };
    });
}
