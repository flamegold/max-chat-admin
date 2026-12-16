export function parseHashRoute(h) {
    const hash = String(h || "");
    if (hash === "#/login") return { name: "login" };
    const m = hash.match(/^#\/chat\/([^/]+)(?:\/(members|messages|send))?$/);
    if (m) return { name: "chat", chatId: decodeURIComponent(m[1]), tab: m[2] || "members" };
    if (hash === "#/notify") return { name: "notify" };
    if (hash === "#/schedule-stats") return { name: "schedule-stats" };
    if (hash === "#/members") return { name: "members" };
    if (hash === "#/messages") return { name: "messages" };
    return { name: "list" };
}

export function setHashRoute(route) {
    if (route?.name === "login") window.location.hash = "#/login";
    if (route?.name === "chat") {
        const tab = route?.tab || "members";
        window.location.hash = `#/chat/${encodeURIComponent(route.chatId)}/${encodeURIComponent(tab)}`;
    } else if (route?.name === "notify") window.location.hash = "#/notify";
    else if (route?.name === "schedule-stats") window.location.hash = "#/schedule-stats";
    else if (route?.name === "members") window.location.hash = "#/members";
    else if (route?.name === "messages") window.location.hash = "#/messages";
    else window.location.hash = "#/";
}
