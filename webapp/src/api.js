async function request(method, url, body) {
    const res = await fetch(url, {
        method,
        credentials: "include",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
        const top = data?.error || `HTTP ${res.status}`;
        const details = data?.details || data;
        const deepMsg = details?.message ? String(details.message) : "";
        const deepStatus = details?.status != null ? `status=${details.status}` : "";
        const deep = [deepMsg, deepStatus].filter(Boolean).join(", ");
        const err = new Error(deep ? `${top} (${deep})` : top);
        err.details = details;
        err.status = res.status;
        throw err;
    }
    return data;
}

async function uploadFile(type, file) {
    const qs = new URLSearchParams();
    qs.set("type", type);
    const fd = new FormData();
    // MAX docs use field name "data"; keep same
    fd.append("data", file);
    const res = await fetch(`/api/uploads?${qs.toString()}`, { method: "POST", body: fd, credentials: "include" });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
        const top = data?.error || `HTTP ${res.status}`;
        const details = data?.details || data;
        const deepMsg = details?.message ? String(details.message) : "";
        const deepStatus = details?.status != null ? `status=${details.status}` : "";
        const deep = [deepMsg, deepStatus].filter(Boolean).join(", ");
        const err = new Error(deep ? `${top} (${deep})` : top);
        err.details = details;
        err.status = res.status;
        throw err;
    }
    return data;
}

export const api = {
    health: () => request("GET", "/api/health"),
    authMe: () => request("GET", "/api/auth/me"),
    authLogin: (username, password) => request("POST", "/api/auth/login", { username, password }),
    authSetup: (token,password) => request("POST", "/api/auth/setup", {token,password}),
    authEnroll: () => request("POST", "/api/auth/enroll", {}),
    authResend: () => request("POST", "/api/auth/resend", {}),
    authVerify: (code, remember) => request("POST", "/api/auth/verify", { code, remember }),
    authLogout: () => request("POST", "/api/auth/logout"),
    scheduleStats: () => request("GET", "/api/schedule-stats"),
    overview: () => request("GET", "/api/overview"),
    listTrackedChats: () => request("GET", "/api/tracked-chats"),
    addTrackedChat: (chatId, label) => request("POST", "/api/tracked-chats", { chatId, label }),
    deleteTrackedChat: (chatId) => request("DELETE", `/api/tracked-chats/${encodeURIComponent(chatId)}`),
    refreshChat: (chatId) => request("POST", `/api/tracked-chats/${encodeURIComponent(chatId)}/refresh`),
    refreshAll: ({ force = false } = {}) => request("POST", "/api/refresh-all", force ? { force: true } : undefined),
    refreshStatus: () => request("GET", "/api/refresh-status"),
    listSnapshots: (chatId, limit = 20) =>
        request("GET", `/api/snapshots/${encodeURIComponent(chatId)}?limit=${encodeURIComponent(String(limit))}`),
    getMembers: (chatId, { source = "auto", count, marker } = {}) => {
        const qs = new URLSearchParams();
        if (source) qs.set("source", source);
        if (count != null) qs.set("count", String(count));
        if (marker) qs.set("marker", String(marker));
        const suffix = qs.toString() ? `?${qs.toString()}` : "";
        return request("GET", `/api/tracked-chats/${encodeURIComponent(chatId)}/members${suffix}`);
    },
    getAdmins: (chatId, { count, marker } = {}) => {
        const qs = new URLSearchParams();
        if (count != null) qs.set("count", String(count));
        if (marker) qs.set("marker", String(marker));
        const suffix = qs.toString() ? `?${qs.toString()}` : "";
        return request("GET", `/api/tracked-chats/${encodeURIComponent(chatId)}/admins${suffix}`);
    },
    getMessages: (chatId, { count = 50, from, to } = {}) => {
        const qs = new URLSearchParams();
        if (count != null) qs.set("count", String(count));
        if (from) qs.set("from", String(from));
        if (to) qs.set("to", String(to));
        const suffix = qs.toString() ? `?${qs.toString()}` : "";
        return request("GET", `/api/tracked-chats/${encodeURIComponent(chatId)}/messages${suffix}`);
    },
    sendChatMessage: (chatId, { text, attachments, notify, format } = {}) =>
        request("POST", `/api/tracked-chats/${encodeURIComponent(chatId)}/messages`, { text, attachments, notify, format }),
    updateMessage: (messageId, body) => request("PUT", `/api/messages/${encodeURIComponent(messageId)}`, body || {}),
    deleteMessage: (messageId) => request("DELETE", `/api/messages/${encodeURIComponent(messageId)}`),
    notify: ({ text, all, chatIds, attachments }) => request("POST", "/api/notify", { text, all, chatIds, attachments }),
    notifyUser: ({ userId, text, attachments }) => request("POST", "/api/notify-user", { userId, text, attachments }),
    membersAll: ({ query = "", limit = 200, page } = {}) => {
        const params = new URLSearchParams({ query, limit: String(limit) });
        if (page != null) params.set("page", String(page));
        return request("GET", `/api/members-all?${params}`);
    },
    importMaxChats: ({ count = 100 } = {}) => request("POST", "/api/tracked-chats/import-max", { count }),
    uploadFile,
};
