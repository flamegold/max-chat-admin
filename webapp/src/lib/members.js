import { num } from "./format.js";

export function normalizeMembersPayload(payload) {
    if (!payload) return { members: [], marker: null, membersCount: null, raw: payload };
    if (Array.isArray(payload)) return { members: payload, marker: null, membersCount: payload.length, raw: payload };
    const members = Array.isArray(payload?.members) ? payload.members : Array.isArray(payload?.data) ? payload.data : [];
    const marker = payload?.marker ?? payload?.next_marker ?? payload?.nextMarker ?? null;
    const membersCount =
        num(payload?.membersCount) ??
        num(payload?.members_count) ??
        num(payload?.count) ??
        num(payload?.total) ??
        num(payload?.total_count) ??
        null;
    return { members, marker, membersCount, raw: payload };
}

export function usersFromAdminsPayload(payload) {
    const parsed = normalizeMembersPayload(payload);
    return parsed.members || [];
}

export function memberTitle(m) {
    const fn = String(m?.first_name || "").trim();
    const ln = String(m?.last_name || "").trim();
    const full = `${fn} ${ln}`.trim();
    return full || String(m?.username || m?.name || m?.user_id || "Без имени");
}

export function memberId(m) {
    return String(m?.user_id ?? m?.id ?? "").trim();
}

export function mergeMembers(existing, incoming) {
    const out = [];
    const seen = new Set();
    for (const m of existing || []) {
        const id = memberId(m) || memberTitle(m);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(m);
    }
    for (const m of incoming || []) {
        const id = memberId(m) || memberTitle(m);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(m);
    }
    return out;
}

export function avatarUrl(m) {
    return m?.full_avatar_url || m?.avatar_url || null;
}

export function isOwner(m) {
    return Boolean(m?.is_owner);
}

export function isAdmin(m) {
    return Boolean(m?.is_admin);
}
