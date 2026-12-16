import { num } from "./format.js";

export function chatTitle(chatId, snapshot) {
    const c = snapshot?.chat;
    const title = c?.title || c?.name || c?.chatTitle || c?.displayName;
    return title ? String(title) : "Чат";
}

export function chatAvatarUrl(snapshot) {
    const c = snapshot?.chat;
    if (!c) return null;
    return (
        c?.full_avatar_url ||
        c?.avatar_url ||
        c?.photo_url ||
        c?.picture_url ||
        c?.image_url ||
        c?.icon_url ||
        c?.icon?.url ||
        c?.chat_photo?.url ||
        c?.chat_photo?.small ||
        c?.chat_photo?.medium ||
        c?.chat_photo?.large ||
        null
    );
}

export function chatMessagesCount(snapshot) {
    const c = snapshot?.chat;
    const n =
        num(c?.messages_count) ??
        num(c?.messagesCount) ??
        num(c?.message_count) ??
        num(c?.messageCount) ??
        num(c?.stats?.messages_count) ??
        null;
    return n;
}
