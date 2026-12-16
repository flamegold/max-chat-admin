export function normalizeMessagesPayload(payload) {
    if (!payload) return [];
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload.messages)) return payload.messages;
    if (Array.isArray(payload.items)) return payload.items;
    if (Array.isArray(payload.data)) return payload.data;
    return [];
}

export function messageKey(m, i) {
    return String(m?.body?.mid ?? m?.body?.seq ?? m?.message_id ?? m?.id ?? m?.mid ?? m?.stat?.message_id ?? m?.stat?.id ?? i);
}

export function messageId(m) {
    return String(m?.body?.mid ?? m?.message_id ?? m?.messageId ?? m?.id ?? m?.mid ?? m?.stat?.message_id ?? m?.stat?.id ?? "").trim();
}

export function messageText(m) {
    return String(m?.text ?? m?.body?.text ?? m?.content?.text ?? "").trim();
}

export function messageTs(m) {
    const v = m?.date ?? m?.created_at ?? m?.createdAt ?? m?.timestamp ?? m?.time;
    if (v == null) return null;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
    const d = new Date(String(v));
    if (!Number.isNaN(d.getTime())) return d.getTime();
    return null;
}

export function attachmentsOf(m) {
    return Array.isArray(m?.attachments) ? m.attachments : Array.isArray(m?.body?.attachments) ? m.body.attachments : [];
}

export function messageAuthor(m) {
    const a = m?.author || m?.from || m?.sender || m?.user || m?.user_from || m?.userFrom;
    const userId = String(a?.user_id ?? a?.id ?? m?.author_id ?? m?.user_id ?? m?.from_id ?? "").trim();
    const username = String(a?.username ?? m?.username ?? "").trim();
    const name =
        String(a?.name ?? "").trim() ||
        `${String(a?.first_name ?? "").trim()} ${String(a?.last_name ?? "").trim()}`.trim() ||
        username ||
        (userId ? `user_id ${userId}` : "");
    const avatar = String(a?.full_avatar_url ?? a?.avatar_url ?? "").trim();
    const outgoing = Boolean(m?.is_outgoing ?? m?.outgoing ?? m?.my ?? m?.isMy);
    return { userId, username, name: name || "Пользователь", avatar, outgoing };
}
