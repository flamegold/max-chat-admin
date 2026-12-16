import { get } from "../db/connection.js";

export async function getOverview(db) {
    const tracked = await get(db, "SELECT COUNT(*) AS c FROM tracked_chats");
    const snaps = await get(db, "SELECT COUNT(*) AS c FROM chat_snapshots");
    const last = await get(db, "SELECT MAX(taken_at) AS last_taken_at FROM chat_snapshots");
    const checked = await get(db, "SELECT MAX(updated_at) AS last_checked_at FROM tracked_chats");
    return {
        trackedChats: Number(tracked?.c || 0),
        snapshots: Number(snaps?.c || 0),
        lastSnapshotAt: last?.last_taken_at || null,
        lastCheckedAt: checked?.last_checked_at || null,
    };
}
