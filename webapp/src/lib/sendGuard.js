// Remembers recent sends (per browser) to warn before sending the same text
// to the same recipients again. Window: 30 minutes.
const LS_KEY = "maxChatAdmin:recentSends:v1";
const WINDOW_MS = 30 * 60 * 1000;

function hash(str) {
    let h = 5381;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(36);
}

function load() {
    try {
        const list = JSON.parse(window.localStorage.getItem(LS_KEY) || "[]");
        const now = Date.now();
        return Array.isArray(list) ? list.filter((r) => r && now - Number(r.at) < WINDOW_MS) : [];
    } catch {
        return [];
    }
}

function contentKey(kind, text, attachmentName) {
    return hash(`${kind}\n${String(text || "").trim()}\n${attachmentName || ""}`);
}

// Returns { at, count } — how many of `targets` already got this content recently.
export function findRecentSend(kind, text, attachmentName, targets) {
    const key = contentKey(kind, text, attachmentName);
    const want = new Set((targets || []).map(String));
    let at = 0;
    const hit = new Set();
    for (const r of load()) {
        if (r.key !== key) continue;
        for (const id of r.targets || []) {
            if (want.has(String(id))) {
                hit.add(String(id));
                at = Math.max(at, Number(r.at) || 0);
            }
        }
    }
    return hit.size ? { at, count: hit.size } : null;
}

export function rememberSend(kind, text, attachmentName, targets) {
    try {
        const list = load();
        list.push({ key: contentKey(kind, text, attachmentName), at: Date.now(), targets: (targets || []).map(String) });
        window.localStorage.setItem(LS_KEY, JSON.stringify(list.slice(-20)));
    } catch {
        // ignore
    }
}

export function agoText(at) {
    const min = Math.max(0, Math.round((Date.now() - Number(at)) / 60000));
    const time = new Date(Number(at)).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    return min < 1 ? `только что (${time})` : `${min} мин назад (${time})`;
}

export function confirmRepeat(found, what) {
    if (!found) return true;
    return window.confirm(`Это сообщение уже отправлено ${what} ${agoText(found.at)}.\n\nОтправить ещё раз?`);
}
