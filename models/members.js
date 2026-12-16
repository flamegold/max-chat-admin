import { all, get } from "../db/connection.js";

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

export async function getLatestMembersSnapshot(db, { chatId }) {
    const row = await get(
        db,
        `
        SELECT members_json, members_count, taken_at
        FROM chat_snapshots
        WHERE chat_id = ?
        ORDER BY taken_at DESC, id DESC
        LIMIT 1
        `,
        [chatId]
    );

    const payload = normalizeJson(row?.members_json);
    const members =
        Array.isArray(payload) ? payload : Array.isArray(payload?.members) ? payload.members : Array.isArray(payload?.data) ? payload.data : [];
    const marker = payload?.marker ?? null;

    return {
        takenAt: row?.taken_at || null,
        membersCount: row?.members_count ?? (Array.isArray(members) ? members.length : null),
        marker,
        members,
        raw: payload,
    };
}

export async function listLatestMembersSnapshots(db, { chatIds }) {
    const ids = (Array.isArray(chatIds) ? chatIds : []).map((v) => String(v).trim()).filter(Boolean);
    if (!ids.length) return [];

    const placeholders = ids.map(() => "?").join(", ");
    const rows = await all(
        db,
        `
        SELECT cs.chat_id, cs.members_json, cs.members_count, cs.taken_at
        FROM chat_snapshots cs
        JOIN (
            SELECT chat_id, MAX(id) AS max_id
            FROM chat_snapshots
            WHERE chat_id IN (${placeholders})
            GROUP BY chat_id
        ) m ON m.max_id = cs.id
        `,
        ids
    );

    return rows.map((r) => ({
        chatId: r.chat_id,
        takenAt: r.taken_at,
        membersCount: r.members_count,
        membersPayload: normalizeJson(r.members_json),
    }));
}
