import bcrypt from "bcryptjs";
import { get } from "../db/connection.js";

export async function getUserByUsername(db, username) {
    const u = String(username || "").trim();
    if (!u) return null;
    return await get(
        db,
        `
        SELECT id, username, password_hash, display_name, requires_max, disabled_at
        FROM users
        WHERE username = ?
        LIMIT 1
        `,
        [u]
    );
}

export async function verifyUserPassword(userRow, password) {
    const hash = String(userRow?.password_hash || "");
    if (!hash) return false;
    return await bcrypt.compare(String(password || ""), hash);
}
