import axios from "axios";

function normalizeBaseUrl(v) {
    const s = String(v || "").trim();
    if (!s) return "https://platform-api2.max.ru";
    return s.replace(/\/+$/, "");
}

export function createMaxApiClient({ token, baseUrl }) {
    const auth = String(token || "").trim();
    if (!auth) throw new Error("MAX_API_TOKEN is required");

    const client = axios.create({
        baseURL: normalizeBaseUrl(baseUrl),
        headers: { Authorization: auth },
        timeout: 20_000,
    });

    async function getChat(chatId) {
        const res = await client.get(`/chats/${encodeURIComponent(chatId)}`);
        return res.data;
    }

    async function getChatMembers(chatId, params = {}) {
        const res = await client.get(`/chats/${encodeURIComponent(chatId)}/members`, { params });
        return res.data;
    }

    async function getChatAdmins(chatId, params = {}) {
        const res = await client.get(`/chats/${encodeURIComponent(chatId)}/members/admins`, { params });
        return res.data;
    }

    async function listChats(params = {}) {
        const res = await client.get("/chats", { params });
        return res.data;
    }

    async function getMessages(params = {}) {
        const res = await client.get("/messages", { params });
        return res.data;
    }

    async function sendMessage(chatId, body) {
        const res = await client.post("/messages", body, { params: { chat_id: chatId } });
        return res.data;
    }

    async function updateMessage(messageId, body) {
        const res = await client.put("/messages", body, { params: { message_id: messageId } });
        return res.data;
    }

    async function deleteMessage(messageId) {
        const res = await client.delete("/messages", { params: { message_id: messageId } });
        return res.data;
    }

    async function createUpload(type) {
        const res = await client.post("/uploads", null, { params: { type } });
        return res.data;
    }

    async function sendMessageToUser(userId, body) {
        const res = await client.post("/messages", body, { params: { user_id: userId } });
        return res.data;
    }

    return { getChat, getChatMembers, getChatAdmins, listChats, getMessages, sendMessage, updateMessage, deleteMessage, createUpload, sendMessageToUser };
}
