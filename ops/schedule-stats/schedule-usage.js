import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Yekaterinburg", year: "numeric", month: "2-digit", day: "2-digit" });
const defaultDir = "/var/lib/botinfo-schedule";
export function createUsageRecorder(dir = defaultDir) {
    let key, day = "", seen = new Set(), lastError = 0;
    return function record(userId, at = new Date()) {
        const id = String(userId ?? "");
        if (!/^[1-9]\d{0,19}$/.test(id)) return;
        try {
            key ||= readFileSync(join(dir, "usage.key"));
            if (key.length !== 32) return;
            const today = dayFormat.format(at);
            if (day !== today) { day = today; seen = new Set(); }
            const hash = createHmac("sha256", key).update("schedule:max:" + id).digest("hex").slice(0, 32);
            const current = seen;
            if (current.has(hash)) return;
            current.add(hash);
            void appendFile(join(dir, "usage", today + ".log"), hash + "\n", { mode: 0o600 }).catch(() => {
                current.delete(hash);
                if (Date.now() - lastError > 60000) {
                    lastError = Date.now();
                    console.warn("[schedule usage] unable to save activity");
                }
            });
        } catch {
            if (Date.now() - lastError > 60000) {
                lastError = Date.now();
                console.warn("[schedule usage] recorder unavailable");
            }
        }
    };
}
export const recordScheduleOpen = createUsageRecorder();
