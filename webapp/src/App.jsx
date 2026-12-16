import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api } from "./api.js";
import { fmtDtShiftHours, fmtDtShort, fmtWhen, num } from "./lib/format.js";
import { chatAvatarUrl, chatMessagesCount, chatTitle } from "./lib/max-chat.js";
import { mergeMembers, normalizeMembersPayload, usersFromAdminsPayload, memberTitle, avatarUrl, isAdmin, isOwner } from "./lib/members.js";
import { attachmentsOf, messageAuthor, messageId, messageKey, messageText, messageTs, normalizeMessagesPayload } from "./lib/messages.js";
import { buildPageItems } from "./lib/pagination.js";
import { parseHashRoute, setHashRoute } from "./routes.js";
import { LoginPage } from "./pages/LoginPage.jsx";
import { MessagesPage } from "./pages/MessagesPage.jsx";
import { ScheduleStatsPage } from "./pages/ScheduleStatsPage.jsx";
import { MembersAllPage } from "./pages/MembersAllPage.jsx";
import { ChatPage } from "./pages/ChatPage.jsx";
import { NotifyPage } from "./pages/NotifyPage.jsx";
import { Shell } from "./components/Shell.jsx";
import { toast } from "./components/toast.jsx";
import { Alert, Avatar, BrandMark, Empty, Icon, PageHeader, Pagination, SearchField, SortTh, fmtNum } from "./components/ui.jsx";

const LS_DM_STATE_V1 = "maxChatAdmin:dmState:v1";
// MAX API: count max is 100 (members endpoint).
const DEFAULT_MEMBERS_PAGE_SIZE = 100;
const MAX_MEMBERS_ACCUMULATE = 5000;

export default function App() {
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const [authUser, setAuthUser] = useState(null);
    const [loginUsername, setLoginUsername] = useState("");
    const [loginPassword, setLoginPassword] = useState("");
    const [maxPending, setMaxPending] = useState(false);
    const [maxEnroll, setMaxEnroll] = useState("");
    const [maxRetryAt,setMaxRetryAt]=useState(0);
    const [maxNow,setMaxNow]=useState(Date.now);
    const [noMaxCode,setNoMaxCode]=useState(false);
    const [maxDeliveryError,setMaxDeliveryError]=useState(false);
    useEffect(()=>{
        if(!maxRetryAt)return;
        const id=setInterval(()=>setMaxNow(Date.now()),1000);
        return ()=>clearInterval(id);
    },[maxRetryAt]);
    function applyMaxPending(response){
        setMaxPending(Boolean(response?.pending));
        setNoMaxCode(Boolean(response?.noCode));
        setMaxDeliveryError(Boolean(response?.deliveryError));
        const now=Date.now();
        setMaxNow(now);
        setMaxRetryAt(response?.retry_after ? now+response.retry_after*1000 : 0);
    }
    const [setupKey, setSetupKey] = useState(() => /^#\/setup\/([a-f0-9]{64})$/.exec(window.location.hash)?.[1] || "");
    const [maxCode, setMaxCode] = useState("");
    const [rememberMax, setRememberMax] = useState(false);
    const [authBusy, setAuthBusy] = useState(false);
    const [authEnabled, setAuthEnabled] = useState(true);
    const [authChecked, setAuthChecked] = useState(false);
    const [overview, setOverview] = useState(null);
    const [chats, setChats] = useState([]);

    const [addChatOpen, setAddChatOpen] = useState(false);
    const [newChatId, setNewChatId] = useState("");
    const [newLabel, setNewLabel] = useState("");

    const hash = useSyncExternalStore(
        (cb) => {
            window.addEventListener("hashchange", cb);
            return () => window.removeEventListener("hashchange", cb);
        },
        () => window.location.hash || "#/",
        () => "#/"
    );
    const route = useMemo(() => parseHashRoute(hash), [hash]);
    const [membersState, setMembersState] = useState({
        loading: false,
        chatId: "",
        members: [],
        membersCount: null,
        marker: null,
        source: "",
        raw: null,
    });
    const [adminsState, setAdminsState] = useState({ loading: false, chatId: "", userIds: new Set(), raw: null });
    const [notifyState, setNotifyState] = useState({
        text: "",
        selectAll: false,
        selected: {},
        sending: false,
        results: null,
        file: null,
        fileType: "file",
    });

    const [membersAllState, setMembersAllState] = useState({
        query: "",
        page: 1,
        shownPage: 1,
        total: 0,
        totalPages: 1,
        loading: true,
        users: [],
        selectedUserId: "",
    });

    const [dmState, setDmState] = useState({
        query: "",
        loading: false,
        users: [],
        searchOpen: false,
        open: [], // [{ userId, name, username, avatarUrl }]
        activeUserId: "",
        drafts: {}, // userId -> { text, fileType, file }
        history: {}, // userId -> [{ id, ts, text, atts, status, error }]
    });

    const [importState, setImportState] = useState({ importing: false, result: null });

    const [messagesState, setMessagesState] = useState({
        loading: false,
        chatId: "",
        messages: [],
        raw: null,
        count: 50,
        from: "",
        to: "",
        showRaw: false,
        sendText: "",
        sendNotify: false,
        sendFile: null,
        sendFileType: "file",
        sending: false,
        editing: false,
        deleting: false,
    });

    const chatsById = useMemo(() => {
        const m = new Map();
        for (const c of chats || []) m.set(c.chatId, c);
        return m;
    }, [chats]);

    function chatDisplayName(chatId, snapshot) {
        const base = chatTitle(chatId, snapshot);
        const c = chatsById.get(chatId);
        return c?.label ? `${base} · ${c.label}` : base;
    }

    const totals = useMemo(() => {
        const totalMembers = chats.reduce((acc, c) => acc + (Number(c?.latestSnapshot?.membersCount) || 0), 0);
        return { totalMembers };
    }, [chats]);

    const [autoRefreshMain, setAutoRefreshMain] = useState(true);
    const [lastChatAutoRefreshAt, setLastChatAutoRefreshAt] = useState(0);
    // Snapshot refresh runs on the server in the background (and on a server schedule).
    const [refreshJob, setRefreshJob] = useState(null); // { running, current, last }
    const refreshWasRunningRef = useRef(false);

    const [listQuery, setListQuery] = useState("");
    const [listPage, setListPage] = useState(1);
    const [listPageSize, setListPageSize] = useState(50);
    const [listSort, setListSort] = useState({ key: "activity", dir: "desc" }); // key: chat|activity|members|messages, dir: asc|desc

    const [menuOpen, setMenuOpen] = useState(false);
    const [rowMenuChatId, setRowMenuChatId] = useState("");
    useEffect(() => {
        if (!menuOpen && !rowMenuChatId) return;
        const onKey = (e) => {
            if (e.key === "Escape") setMenuOpen(false);
            if (e.key === "Escape") setRowMenuChatId("");
        };
        const onClick = (e) => {
            const el = e.target;
            if (!(el instanceof Element)) return;
            if (el.closest(".menuWrap")) return;
            setMenuOpen(false);
            setRowMenuChatId("");
        };
        window.addEventListener("keydown", onKey);
        window.addEventListener("click", onClick);
        return () => {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("click", onClick);
        };
    }, [menuOpen, rowMenuChatId]);

    function gotoLogin() {
        try {
            const cur = window.location.hash || "#/";
            if (cur !== "#/login") window.sessionStorage.setItem("postLoginHash", cur);
        } catch {
            // ignore
        }
        setErr("");
        setHashRoute({ name: "login" });
    }

    async function load() {
        setErr("");
        setLoading(true);
        try {
            const [o, c] = await Promise.all([api.overview(), api.listTrackedChats()]);
            setOverview(o.overview);
            setChats(c.chats || []);
        } catch (e) {
            if (e?.status === 401) {
                setAuthUser(null);
                gotoLogin();
                return;
            }
            setErr(e?.message || String(e));
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        (async () => {
            try {
                const me = await api.authMe();
                const authDisabled = me.auth === "disabled";
                const user = me.user || null;
                setAuthUser(user);
                applyMaxPending(me);
                setMaxEnroll(me.enrollUrl || "");
                setAuthEnabled(!authDisabled);
                setAuthChecked(true);
                if (!user && !authDisabled) {
                    if (!setupKey) gotoLogin();
                    return;
                }
                await load();
            } catch {
                setAuthUser(null);
                setAuthChecked(true);
                setAuthEnabled(true);
                gotoLogin();
                return;
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (!authChecked) return;
        if (!authEnabled) return;
        if (authUser) return;
        if (route?.name === "login") return;
        gotoLogin();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [authChecked, authEnabled, authUser, route?.name]);

    useEffect(() => {
        // Restore DM history from localStorage (best-effort).
        try {
            const raw = window.localStorage.getItem(LS_DM_STATE_V1);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            const open = Array.isArray(parsed?.open) ? parsed.open : [];
            const activeUserId = String(parsed?.activeUserId || "").trim();
            const history = parsed?.history && typeof parsed.history === "object" ? parsed.history : {};
            setDmState((s) => ({
                ...s,
                open: open
                    .map((t) => ({
                        userId: String(t?.userId || "").trim(),
                        name: String(t?.name || "").trim(),
                        username: String(t?.username || "").trim(),
                        avatarUrl: String(t?.avatarUrl || "").trim(),
                    }))
                    .filter((t) => t.userId)
                    .slice(0, 50),
                activeUserId,
                history,
            }));
        } catch {
            // ignore
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        // Persist DM history (best-effort, capped).
        try {
            const open = (dmState.open || []).slice(0, 50);
            const history = dmState.history && typeof dmState.history === "object" ? dmState.history : {};
            const cappedHistory = {};
            for (const [userId, msgs] of Object.entries(history)) {
                if (!userId) continue;
                if (!Array.isArray(msgs)) continue;
                cappedHistory[userId] = msgs.slice(-200).map((m) => ({
                    id: String(m?.id || ""),
                    ts: Number(m?.ts) || 0,
                    text: String(m?.text || ""),
                    atts: Array.isArray(m?.atts) ? m.atts.map((a) => ({ type: String(a?.type || "file"), payload: a?.payload })) : [],
                    status: String(m?.status || ""),
                    error: String(m?.error || ""),
                }));
            }
            window.localStorage.setItem(
                LS_DM_STATE_V1,
                JSON.stringify({
                    open,
                    activeUserId: String(dmState.activeUserId || "").trim(),
                    history: cappedHistory,
                })
            );
        } catch {
            // ignore
        }
    }, [dmState.open, dmState.activeUserId, dmState.history]);

    async function loadMembers(chatId, { source = "auto", count, marker, append = false, silent = false } = {}) {
        if (!silent) setErr("");
        const pageSize = count ?? DEFAULT_MEMBERS_PAGE_SIZE;
        setMembersState((s) => ({ ...s, loading: true, chatId, source, marker: marker ?? null }));
        try {
            const res = await api.getMembers(chatId, { source, count: pageSize, marker });
            if (res.source === "api") {
                const parsed = normalizeMembersPayload(res.data);
                setMembersState((s) => {
                    const base = append && s.chatId === chatId ? s.members : [];
                    const merged = mergeMembers(base, parsed.members);
                    const prevCount = append && s.chatId === chatId ? s.membersCount : null;
                    const membersCount = parsed.membersCount ?? prevCount ?? null;
                    return { loading: false, chatId, source: "api", members: merged, membersCount, marker: parsed.marker, raw: parsed.raw };
                });
            } else {
                const snap = res.snapshot || {};
                const parsed = normalizeMembersPayload(snap.raw || snap.members || snap);
                setMembersState({
                    loading: false,
                    chatId,
                    source: "snapshot",
                    members: Array.isArray(snap.members) ? snap.members : parsed.members,
                    membersCount: num(snap.membersCount) ?? parsed.membersCount ?? null,
                    marker: snap.marker ?? parsed.marker,
                    raw: snap,
                });
            }
        } catch (e) {
            setMembersState((s) => ({ ...s, loading: false }));
            if (!silent) setErr(e?.message || String(e));
        }
    }

    async function loadAllMembers(chatId) {
        setErr("");
        setMembersState((s) => ({ ...s, loading: true, chatId, source: "api" }));
        try {
            const acc = [];
            let marker = null;
            let membersCount = null;
            const seenMarkers = new Set();
            for (let page = 0; page < 200; page++) {
                const res = await api.getMembers(chatId, { source: "api", count: DEFAULT_MEMBERS_PAGE_SIZE, ...(marker ? { marker } : {}) });
                const parsed = normalizeMembersPayload(res.data);
                if (membersCount == null) membersCount = parsed.membersCount ?? null;
                const merged = mergeMembers(acc, parsed.members);
                acc.length = 0;
                acc.push(...merged);

                if (acc.length >= MAX_MEMBERS_ACCUMULATE) break;

                const next = parsed.marker;
                if (!next) {
                    marker = null;
                    break;
                }
                if (seenMarkers.has(next)) {
                    marker = null;
                    break;
                }
                seenMarkers.add(next);
                marker = next;
                if (membersCount != null && acc.length >= membersCount) break;
            }
            setMembersState({ loading: false, chatId, source: "api", members: acc, membersCount: membersCount ?? acc.length, marker, raw: null });
        } catch (e) {
            setMembersState((s) => ({ ...s, loading: false }));
            setErr(e?.message || String(e));
        }
    }

    async function loadAdmins(chatId) {
        // admins endpoint is used mostly for roles; keep it silent by default in auto refresh
        setAdminsState({ loading: true, chatId, userIds: new Set(), raw: null });
        try {
            const res = await api.getAdmins(chatId);
            const users = usersFromAdminsPayload(res.data);
            const ids = new Set(
                users
                    .map((u) => String(u?.user_id ?? u?.id ?? "").trim())
                    .filter(Boolean)
            );
            setAdminsState({ loading: false, chatId, userIds: ids, raw: res.data });
        } catch (e) {
            setAdminsState((s) => ({ ...s, loading: false }));
            // ignore errors here unless explicitly needed
        }
    }

    async function loadMessages(chatId, { count, from, to, silent = false } = {}) {
        if (!silent) setErr("");
        setMessagesState((s) => ({ ...s, loading: true, chatId }));
        try {
            const res = await api.getMessages(chatId, {
                count: count ?? messagesState.count,
                ...(from ? { from } : {}),
                ...(to ? { to } : {}),
            });
            const list = normalizeMessagesPayload(res.data);
            // API returns newest first; show oldest -> newest
            const ordered = [...list].reverse();
            setMessagesState((s) => ({ ...s, loading: false, chatId, messages: ordered, raw: res.data }));
        } catch (e) {
            setMessagesState((s) => ({ ...s, loading: false }));
            if (!silent) setErr(e?.message || String(e));
        }
    }

    async function onAdd(e) {
        e.preventDefault();
        setErr("");
        const chatId = newChatId.trim();
        const label = newLabel.trim();
        if (!chatId) return;
        setBusy(true);
        try {
            await api.addTrackedChat(chatId, label || "");
            setNewChatId("");
            setNewLabel("");
            await load();
        } catch (e2) {
            if (e2?.status === 401) gotoLogin();
            setErr(e2?.message || String(e2));
        } finally {
            setBusy(false);
        }
    }

    async function onImportFromMax() {
        setErr("");
        setBusy(true);
        try {
            setImportState({ importing: true, result: null });
            const res = await api.importMaxChats({ count: 100 });
            await load();
            setImportState({ importing: false, result: res });
        } catch (e) {
            if (e?.status === 401) gotoLogin();
            setErr(e?.message || String(e));
            setImportState((s) => ({ ...s, importing: false }));
        } finally {
            setBusy(false);
        }
    }

    async function onDelete(chatId) {
        const c = chatsById.get(chatId);
        const snap = c?.latestSnapshot || null;
        if (!confirm(`Удалить чат «${chatDisplayName(chatId, snap)}»?`)) return;
        setErr("");
        setBusy(true);
        try {
            await api.deleteTrackedChat(chatId);
            await load();
            if (route?.name === "chat" && route.chatId === chatId) setHashRoute({ name: "list" });
        } catch (e) {
            if (e?.status === 401) gotoLogin();
            setErr(e?.message || String(e));
        } finally {
            setBusy(false);
        }
    }

    async function onRefresh(chatId) {
        setErr("");
        setBusy(true);
        try {
            await api.refreshChat(chatId);
            await load();
        } catch (e) {
            if (e?.status === 401) gotoLogin();
            if (e?.details?.deleted) {
                await load();
                if (route?.name === "chat" && route.chatId === chatId) setHashRoute({ name: "list" });
            }
            setErr(e?.message || String(e));
        } finally {
            setBusy(false);
        }
    }

    async function onRefreshAll({ force = false } = {}) {
        setErr("");
        try {
            const res = await api.refreshAll({ force });
            setRefreshJob(res.job || null);
            if (res.started === false) toast({ kind: "info", title: "Обновление уже идёт", text: "Показываем его прогресс" });
        } catch (e) {
            if (e?.status === 401) gotoLogin();
            setErr(e?.message || String(e));
        }
    }

    async function pollRefreshStatus() {
        try {
            const res = await api.refreshStatus();
            setRefreshJob(res.job || null);
        } catch {
            // ignore
        }
    }

    useEffect(() => {
        if (route?.name !== "chat") return;
        if (!route.chatId) return;
        // Load members by default (needed for tabs). Messages are loaded on demand.
        loadMembers(route.chatId, { source: "auto", silent: true });
        setAdminsState({ loading: false, chatId: route.chatId, userIds: new Set(), raw: null });
        setMessagesState((s) => ({ ...s, chatId: route.chatId, messages: [], raw: null }));
    }, [route?.name, route?.chatId]);

    // Auto refresh data when entering a chat (MAX API): members + admins + messages.
    useEffect(() => {
        if (route?.name !== "chat") return;
        const chatId = route.chatId;
        if (!chatId) return;
        const now = Date.now();
        if (now - lastChatAutoRefreshAt < 10_000) return; // throttle
        setLastChatAutoRefreshAt(now);
        // best-effort; errors should not blank the UI
        loadMembers(chatId, { source: "api", silent: true });
        loadAdmins(chatId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [route?.name, route?.chatId]);

    useEffect(() => {
        if (route?.name !== "chat") return;
        if (route?.tab !== "messages") return;
        const chatId = route.chatId;
        if (!chatId) return;
        if (messagesState.loading) return;
        if (messagesState.chatId !== chatId) return;
        if (messagesState.messages.length) return;
        loadMessages(chatId, { count: messagesState.count, from: messagesState.from.trim(), to: messagesState.to.trim(), silent: false });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [route?.name, route?.tab, route?.chatId, messagesState.chatId, messagesState.loading, messagesState.messages.length]);

    // Reload messages when params change (no manual refresh button in chat).
    useEffect(() => {
        if (route?.name !== "chat") return;
        if (route?.tab !== "messages") return;
        const chatId = route.chatId;
        if (!chatId) return;
        if (messagesState.loading) return;
        if (messagesState.chatId !== chatId) return;
        if (!messagesState.messages.length) return;
        const t = setTimeout(() => {
            loadMessages(chatId, { count: messagesState.count, from: messagesState.from.trim(), to: messagesState.to.trim(), silent: true });
        }, 300);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [route?.name, route?.tab, route?.chatId, messagesState.chatId, messagesState.count, messagesState.from, messagesState.to]);

    useEffect(() => {
        if (route?.name !== "members") return;
        let alive = true;
        const q = membersAllState.query;
        const page = membersAllState.page;
        const t = setTimeout(async () => {
            setErr("");
            setMembersAllState((s) => ({ ...s, loading: true }));
            try {
                const res = await api.membersAll({ query: q, limit: 25, page });
                if (!alive) return;
                setMembersAllState((s) => ({ ...s, loading: false, users: res.users || [], shownPage: res.page ?? 1, total: res.total ?? (res.users || []).length, totalPages: res.totalPages ?? 1 }));
            } catch (e) {
                if (!alive) return;
                setMembersAllState((s) => ({ ...s, loading: false, users: [], total: 0, totalPages: 1 }));
                setErr(e?.message || String(e));
            }
        }, 250);
        return () => {
            alive = false;
            clearTimeout(t);
        };
    }, [route?.name, membersAllState.query, membersAllState.page]);

    useEffect(() => {
        if (route?.name !== "messages") return;
        let alive = true;
        const q = dmState.query;
        if (!q.trim()) {
            setDmState((s) => ({ ...s, users: [], loading: false }));
            return;
        }
        const t = setTimeout(async () => {
            setErr("");
            setDmState((s) => ({ ...s, loading: true }));
            try {
                const res = await api.membersAll({ query: q, limit: 200 });
                if (!alive) return;
                setDmState((s) => ({ ...s, loading: false, users: res.users || [] }));
            } catch (e) {
                if (!alive) return;
                setDmState((s) => ({ ...s, loading: false }));
                setErr(e?.message || String(e));
            }
        }, 250);
        return () => {
            alive = false;
            clearTimeout(t);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [route?.name, dmState.query]);

    // Auto refresh main list every 5 minutes.
    useEffect(() => {
        if (!authUser) return;
        if (!autoRefreshMain) return;
        if (route?.name !== "list") return;
        const t = setInterval(() => {
            load();
        }, 5 * 60 * 1000);
        return () => clearInterval(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [route?.name, authUser, autoRefreshMain]);

    // Check the server job when the list opens; poll while it runs.
    useEffect(() => {
        if (route?.name !== "list" || !authChecked || (authEnabled && !authUser)) return;
        pollRefreshStatus();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [route?.name, authUser, authChecked, authEnabled]);

    useEffect(() => {
        if (!refreshJob?.running) return undefined;
        const t = setInterval(pollRefreshStatus, 1500);
        return () => clearInterval(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refreshJob?.running]);

    useEffect(() => {
        const running = Boolean(refreshJob?.running);
        if (refreshWasRunningRef.current && !running) {
            const l = refreshJob?.last;
            load();
            if (l) {
                const sec = Math.round((Number(l.durationMs) || 0) / 1000);
                toast({
                    kind: l.error || l.failed ? "info" : "ok",
                    title: l.error ? "Обновление прервано" : "Снимки обновлены",
                    text: l.error
                        ? l.error
                        : `Обновлено ${l.refreshed}, без изменений ${l.skipped}${l.failed ? `, ошибок ${l.failed}` : ""}${l.deleted ? `, удалено ${l.deleted}` : ""} · ${sec} с`,
                });
            }
        }
        refreshWasRunningRef.current = running;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refreshJob?.running]);

    const filteredChats = useMemo(() => {
        const q = String(listQuery || "").trim().toLowerCase();
        if (!q) return chats;
        return (chats || []).filter((c) => {
            const snap = c?.latestSnapshot || null;
            const title = chatTitle(c?.chatId, snap);
            const label = String(c?.label || "");
            const chatId = String(c?.chatId || "");
            const hay = `${title}\n${label}\n${chatId}`.toLowerCase();
            return hay.includes(q);
        });
    }, [chats, listQuery]);

    const sortedChats = useMemo(() => {
        const key = String(listSort?.key || "");
        const dir = listSort?.dir === "asc" ? "asc" : listSort?.dir === "desc" ? "desc" : "";
        if (!key || !dir) return filteredChats || [];

        function ts(v) {
            if (v == null) return null;
            const n = Number(v);
            if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
            const d = new Date(String(v));
            const t = d.getTime();
            return Number.isFinite(t) ? t : null;
        }

        function sortVal(c) {
            const snap = c?.latestSnapshot || null;
            if (key === "chat") return String(chatTitle(c?.chatId, snap) || "").toLowerCase();
            if (key === "activity") return ts(snap?.lastActivityAt);
            if (key === "members") {
                const n = Number(snap?.membersCount);
                return Number.isFinite(n) ? n : null;
            }
            if (key === "messages") {
                const n = chatMessagesCount(snap);
                return Number.isFinite(n) ? n : null;
            }
            return null;
        }

        const list = (filteredChats || []).map((c, idx) => ({ c, idx, v: sortVal(c) }));
        list.sort((a, b) => {
            const av = a.v;
            const bv = b.v;
            if (av == null && bv == null) return a.idx - b.idx;
            if (av == null) return 1;
            if (bv == null) return -1;
            if (typeof av === "string" || typeof bv === "string") {
                const as = String(av);
                const bs = String(bv);
                const cmp = as.localeCompare(bs);
                if (cmp !== 0) return dir === "asc" ? cmp : -cmp;
                return a.idx - b.idx;
            }
            const cmp = Number(av) - Number(bv);
            if (cmp !== 0) return dir === "asc" ? cmp : -cmp;
            return a.idx - b.idx;
        });
        return list.map((x) => x.c);
    }, [filteredChats, listSort]);

    const totalPages = useMemo(() => {
        const size = Math.max(1, Number(listPageSize) || 1);
        return Math.max(1, Math.ceil((sortedChats?.length || 0) / size));
    }, [sortedChats, listPageSize]);

    useEffect(() => {
        setRowMenuChatId("");
        setListPage(1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [listQuery, listPageSize, listSort?.key, listSort?.dir]);

    useEffect(() => {
        if (listPage < 1) setListPage(1);
        else if (listPage > totalPages) setListPage(totalPages);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [totalPages, listPage]);

    const pagedChats = useMemo(() => {
        const size = Math.max(1, Number(listPageSize) || 1);
        const page = Math.max(1, Math.min(totalPages, Number(listPage) || 1));
        const start = (page - 1) * size;
        return (sortedChats || []).slice(start, start + size);
    }, [sortedChats, listPage, listPageSize, totalPages]);

    const listPageItems = useMemo(() => buildPageItems(totalPages, listPage, 9), [totalPages, listPage]);

    const activeChat = useMemo(() => {
        if (route?.name !== "chat") return null;
        return chats.find((c) => c.chatId === route.chatId) || null;
    }, [route, chats]);

    function loginErrText(e2) {
        const msg = String(e2?.message || "").trim();
        const lower = msg.toLowerCase();
        if (e2?.status === 401 && lower.includes("invalid credentials")) return "Неправильный логин или пароль";
        const texts = {max_code_needed:"Запросите новый код из MAX.",setup_invalid:"Ссылка уже использована или истекла.",password_policy:"Пароль: от 16 символов, максимум 72 байта. Нужны заглавная и строчная буквы, цифра и спецсимвол.",max_not_confirmed:"Привязка ещё не подтверждена. Откройте ссылку в MAX и нажмите «Запустить».",password_locked:"Слишком много попыток. Попробуйте через несколько минут.", not_linked:"MAX ещё не привязан. Обратитесь к администратору.", max_unavailable:"Сервис кодов MAX недоступен. Попробуйте позже.", max_session_expired:"Время входа истекло. Начните заново.", invalid_code:"Неверный код.", invalid_code_format:"Введите шесть цифр или резервный код.", locked:"Слишком много неверных кодов. Начните вход заново.", expired:"Код истёк. Начните вход заново.", rate_limited:"Новый код можно запросить позже."};
        const remaining = e2?.details?.attempts_left;
        if (msg === "password_locked" && e2?.details?.retry_after) return `Вход заблокирован. Попробуйте через ${Math.ceil(e2.details.retry_after / 60)} мин.`;
        if (msg === "invalid_code" && Number.isInteger(remaining)) return `Неверный код. Осталось попыток: ${remaining}.`;
        return texts[msg] || msg || "Ошибка входа";
    }

    async function onLogin() {
        if (authBusy) return;
        if (setupKey ? !loginPassword : maxEnroll ? false : maxPending ? !maxCode.trim() : (!String(loginUsername || "").trim() || !loginPassword)) return;
        setErr("");
        setAuthBusy(true);
        try {
            if (setupKey) {
                const setup=await api.authSetup(setupKey,loginPassword);
                setSetupKey("");
                setLoginUsername(setup.username);
                setLoginPassword("");
                window.history.replaceState(null, "", "#/login");
                window.sessionStorage.removeItem("postLoginHash");
                gotoLogin();
                return;
            }
            const res = maxEnroll ? await api.authEnroll() : maxPending ? await api.authVerify(maxCode, rememberMax) : await api.authLogin(loginUsername, loginPassword);
            if (res.enrollUrl) {setMaxEnroll(res.enrollUrl);setLoginPassword("");return;}
            setMaxEnroll("");
            setLoginPassword("");
            if (res.pending) { applyMaxPending(res); return; }
            setMaxPending(false);
            setMaxCode("");
            setRememberMax(false);
            setAuthUser(res.user || null);
            setAuthChecked(true);
            setLoginPassword("");
            let back = "#/";
            try {
                back = window.sessionStorage.getItem("postLoginHash") || "#/";
                window.sessionStorage.removeItem("postLoginHash");
            } catch {
                back = "#/";
            }
            if (!back || back === "#/login") back = "#/";
            window.location.hash = back;
            await load();
        } catch (e2) {
            setErr(loginErrText(e2));
        } finally {
            setAuthBusy(false);
        }
    }


    async function onLogout() {
        setMenuOpen(false);
        setErr("");
        try {
            await api.authLogout();
        } finally {
            setAuthUser(null);
            gotoLogin();
        }
    }

    // Auth gating must be after all hooks are called (avoid hook order errors).
    if (authEnabled && !authChecked) {
        return (
            <div className="loginPage">
                <div className="loginCard" aria-busy="true">
                    <BrandMark size="lg" />
                    <div className="loginTitle">Админка чатов MAX</div>
                    <div className="loginSubtitle">Проверяем авторизацию…</div>
                </div>
            </div>
        );
    }

    if (setupKey || (authEnabled && authChecked && !authUser) || route?.name === "login") {
        return (
            <LoginPage
                err={err}
                authEnabled={authEnabled}
                authBusy={authBusy}
                loginUsername={loginUsername}
                loginPassword={loginPassword}
                setLoginUsername={setLoginUsername}
                setLoginPassword={setLoginPassword}
                onSubmit={onLogin}
                setupMode={Boolean(setupKey)}
                maxEnroll={maxEnroll}
                maxPending={maxPending}
                maxWait={Math.max(0,Math.ceil((maxRetryAt-maxNow)/1000))}
                noMaxCode={noMaxCode}
                maxDeliveryError={maxDeliveryError}
                onResend={async()=>{
                    setErr("");
                    setAuthBusy(true);
                    try {applyMaxPending(await api.authResend());setMaxCode("");}
                    catch(e2){setErr(loginErrText(e2));}
                    finally{setAuthBusy(false);}
                }}
                maxCode={maxCode}
                rememberMax={rememberMax}
                setRememberMax={setRememberMax}
                setMaxCode={setMaxCode}
                onRestart={async () => {
                    setAuthBusy(true);
                    try { await api.authLogout(); setMaxPending(false); setMaxEnroll(""); setMaxCode(""); setRememberMax(false); setErr(""); }
                    catch (e2) { setErr(loginErrText(e2)); }
                    finally { setAuthBusy(false); }
                }}
            />
        );
    }

    const shellProps = { route, authUser, onLogout, setHashRoute };

    if (route?.name === "chat") {
        return (
            <Shell {...shellProps}>
                <ChatPage
                    api={api}
                    err={err}
                    setErr={setErr}
                    gotoLogin={gotoLogin}
                    route={route}
                    activeChat={activeChat}
                    membersState={membersState}
                    adminsState={adminsState}
                    messagesState={messagesState}
                    setMessagesState={setMessagesState}
                    loadMembers={loadMembers}
                    loadAllMembers={loadAllMembers}
                    loadMessages={loadMessages}
                    setHashRoute={setHashRoute}
                    defaultMembersPageSize={DEFAULT_MEMBERS_PAGE_SIZE}
                />
            </Shell>
        );
    }

    if (route?.name === "notify") {
        return (
            <Shell {...shellProps}>
                <NotifyPage
                    api={api}
                    err={err}
                    setErr={setErr}
                    chats={chats}
                    chatsById={chatsById}
                    notifyState={notifyState}
                    setNotifyState={setNotifyState}
                    chatDisplayName={chatDisplayName}
                    setHashRoute={setHashRoute}
                />
            </Shell>
        );
    }

    if (route?.name === "schedule-stats") {
        return <Shell {...shellProps}><ScheduleStatsPage /></Shell>;
    }

    if (route?.name === "members") {
        return (
            <Shell {...shellProps}>
                <MembersAllPage
                    api={api}
                    err={err}
                    setErr={setErr}
                    membersAllState={membersAllState}
                    setMembersAllState={setMembersAllState}
                    chatsById={chatsById}
                    setHashRoute={setHashRoute}
                />
            </Shell>
        );
    }

    if (route?.name === "messages") {
        return (
            <Shell {...shellProps}>
                <MessagesPage api={api} err={err} setErr={setErr} dmState={dmState} setDmState={setDmState} fmtWhen={fmtWhen} setHashRoute={setHashRoute} />
            </Shell>
        );
    }

    // login route is handled above

    return (
        <Shell {...shellProps}>
            <div className="page">
                <PageHeader
                    title="Чаты"
                    actions={
                        <>
                            <button className="btn" onClick={load} disabled={busy || loading}>
                                <Icon name="refresh" className={loading ? "spin" : ""} />
                                <span>Обновить список</span>
                            </button>
                            <button className="btn" type="button" onClick={() => setAddChatOpen((v) => !v)} aria-expanded={addChatOpen}>Добавить чат по ID</button>
                            <div className="menuWrap">
                                <button
                                    className="btn icon"
                                    onClick={() => setMenuOpen((v) => !v)}
                                    aria-haspopup="menu"
                                    aria-expanded={menuOpen ? "true" : "false"}
                                    aria-label="Ещё действия"
                                    title="Ещё действия"
                                    disabled={busy || loading}
                                >
                                    <Icon name="more" />
                                </button>
                                {menuOpen ? (
                                    <div className="menu" role="menu">
                                        <button
                                            className="menuItem"
                                            role="menuitem"
                                            onClick={async () => {
                                                setMenuOpen(false);
                                                await onRefreshAll();
                                            }}
                                            disabled={busy || loading || !chats.length || refreshJob?.running}
                                        >
                                            <Icon name="refresh" size={16} />
                                            Обновить снимки (изменившиеся чаты)
                                        </button>
                                        <button
                                            className="menuItem"
                                            role="menuitem"
                                            onClick={async () => {
                                                setMenuOpen(false);
                                                await onRefreshAll({ force: true });
                                            }}
                                            disabled={busy || loading || !chats.length || refreshJob?.running}
                                        >
                                            <Icon name="database" size={16} />
                                            Полное обновление (все чаты)
                                        </button>
                                        <button
                                            className="menuItem"
                                            role="menuitem"
                                            onClick={async () => {
                                                setMenuOpen(false);
                                                await onImportFromMax();
                                            }}
                                            disabled={busy}
                                        >
                                            <Icon name="download" size={16} />
                                            Импортировать чаты из MAX
                                        </button>
                                    </div>
                                ) : null}
                            </div>
                        </>
                    }
                />

                {err ? <Alert>{err}</Alert> : null}

                {addChatOpen ? (
                    <form onSubmit={onAdd} style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: 12, margin: "12px 0" }}>
                        <label>ID чата в MAX<br/><input required inputMode="text" value={newChatId} onChange={(e) => setNewChatId(e.target.value)} placeholder="chat_id" /></label>
                        <label>Название (необязательно)<br/><input maxLength={255} value={newLabel} onChange={(e) => setNewLabel(e.target.value)} /></label>
                        <button className="btn primary" type="submit" disabled={busy}>Добавить</button>
                    </form>
                ) : null}

                {refreshJob?.running && refreshJob.current ? (
                    <div className="jobBar" role="status">
                        <Icon name="refresh" size={16} className="spin" />
                        <div className="jobBarBody">
                            <div className="jobBarTop">
                                <span>
                                    {refreshJob.current.trigger === "schedule" ? "Плановое обновление снимков" : "Обновляем снимки"}
                                    {refreshJob.current.force ? " (полное)" : ""}: <b>{refreshJob.current.done}</b> из <b>{refreshJob.current.total || "…"}</b>
                                </span>
                                <span className="jobBarMeta">
                                    обновлено {refreshJob.current.refreshed} · без изменений {refreshJob.current.skipped}
                                    {refreshJob.current.failed ? ` · ошибок ${refreshJob.current.failed}` : ""}
                                </span>
                            </div>
                            <div className="jobBarTrack">
                                <div
                                    className="jobBarFill"
                                    style={{ width: `${refreshJob.current.total ? Math.round((refreshJob.current.done / refreshJob.current.total) * 100) : 2}%` }}
                                />
                            </div>
                        </div>
                    </div>
                ) : null}

                {importState.importing || importState.result ? (
                    <div className="notice" role="status">
                        <Icon name="download" size={16} />
                        <span>
                            Импорт из MAX:{" "}
                            {importState.importing
                                ? "загрузка…"
                                : importState.result?.importedCount != null
                                  ? `импортировано ${importState.result.importedCount} (страниц: ${importState.result.pages ?? "—"})`
                                  : "—"}
                        </span>
                    </div>
                ) : null}

                <dl className="workMetrics" aria-label="Сводка по чатам">
                    <div><dt>Чаты</dt><dd>{fmtNum(overview?.trackedChats)}</dd></div>
                    <div><dt>Участники</dt><dd>{fmtNum(totals.totalMembers)}</dd></div>
                    <div><dt>Снимки</dt><dd>{fmtNum(overview?.snapshots)}</dd></div>
                    <div><dt>Проверено</dt><dd>{refreshJob?.last?.finishedAt
                        ? new Date(refreshJob.last.finishedAt).toLocaleString("ru-RU")
                        : fmtDtShiftHours(overview?.lastCheckedAt || overview?.lastSnapshotAt, -3)}</dd></div>
                </dl>

                <section className="card flush">
                    <div className="toolbar">
                        <SearchField
                            value={listQuery}
                            onChange={setListQuery}
                            placeholder="Название или ID чата"
                            label="Поиск чатов"
                            disabled={loading || busy}
                        />
                        <div className="toolbarMeta">
                            Найдено: <b>{filteredChats.length}</b> из <b>{chats.length}</b>
                        </div>
                        <label className="pageSize">
                            <span>На странице</span>
                            <select
                                className="input sm"
                                value={String(listPageSize)}
                                onChange={(e) => setListPageSize(Number(e.target.value) || 50)}
                                disabled={loading || busy}
                            >
                                <option value="25">25</option>
                                <option value="50">50</option>
                                <option value="100">100</option>
                                <option value="200">200</option>
                            </select>
                        </label>
                    </div>

                    {loading ? (
                        <div className="skeleton" aria-busy="true" aria-label="Загрузка">
                            {Array.from({ length: 6 }, (_, i) => (
                                <div className="skeletonRow" key={i} />
                            ))}
                        </div>
                    ) : filteredChats.length ? (
                        <div className="table chatTable" role="table" aria-label="Чаты">
                            <div className="thead" role="row">
                                <div className="cell c-chat" role="columnheader">
                                    <SortTh label="Чат" k="chat" firstDir="asc" sort={listSort} setSort={setListSort} />
                                </div>
                                <div className="cell c-act" role="columnheader">
                                    <SortTh label="Активность" k="activity" sort={listSort} setSort={setListSort} />
                                </div>
                                <div className="cell c-mem" role="columnheader">
                                    <SortTh label="Участники" k="members" sort={listSort} setSort={setListSort} />
                                </div>
                                <div className="cell c-msg" role="columnheader">
                                    <SortTh label="Сообщения" k="messages" sort={listSort} setSort={setListSort} />
                                </div>
                                <div className="cell c-menu" role="columnheader">
                                    <span className="visuallyHidden">Действия</span>
                                </div>
                            </div>
                            {pagedChats.map((c) => {
                                const snap = c.latestSnapshot || null;
                                const msgCount = snap ? chatMessagesCount(snap) : null;
                                const rowOpen = rowMenuChatId === c.chatId;
                                const aurl = chatAvatarUrl(snap);
                                const title = chatTitle(c.chatId, snap);
                                const href = `#/chat/${encodeURIComponent(c.chatId)}/members`;
                                return (
                                    <div className={`trow ${rowOpen ? "menuOpen" : ""}`} role="row" key={c.chatId}>
                                        <div className="cell c-chat" role="cell">
                                            <div className="chatCell">
                                                <Avatar src={aurl} name={title} />
                                                <div className="chatCellBody">
                                                    <a
                                                        className="title rowLink"
                                                        href={href}
                                                        onClick={(e) => {
                                                            e.preventDefault();
                                                            setHashRoute({ name: "chat", chatId: c.chatId, tab: "members" });
                                                        }}
                                                    >
                                                        {title}
                                                    </a>
                                                    {c.label && c.label.trim() !== title.trim() ? <div className="sub">{c.label}</div> : null}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="cell c-act" role="cell" data-label="Активность">
                                            {fmtDtShort(snap?.lastActivityAt)}
                                        </div>
                                        <div className="cell c-mem" role="cell" data-label="Участники">
                                            <span className="num">{fmtNum(snap?.membersCount)}</span>
                                            <span className="tag ok" title="Администраторов">
                                                <Icon name="shield" size={12} />
                                                {snap?.adminsCount ?? 0}
                                            </span>
                                        </div>
                                        <div className="cell c-msg" role="cell" data-label="Сообщения">
                                            <span className="num">{fmtNum(msgCount)}</span>
                                        </div>
                                        <div className="cell c-menu" role="cell">
                                            <div className="menuWrap">
                                                <button
                                                    className="btn icon ghost"
                                                    type="button"
                                                    aria-label={`Действия с чатом «${title}»`}
                                                    title="Действия"
                                                    aria-haspopup="menu"
                                                    aria-expanded={rowOpen ? "true" : "false"}
                                                    onClick={() => setRowMenuChatId((v) => (v === c.chatId ? "" : c.chatId))}
                                                    disabled={busy}
                                                >
                                                    <Icon name="more" />
                                                </button>
                                                {rowOpen ? (
                                                    <div className="menu" role="menu">
                                                        <button
                                                            className="menuItem"
                                                            role="menuitem"
                                                            onClick={async () => {
                                                                setRowMenuChatId("");
                                                                await onRefresh(c.chatId);
                                                            }}
                                                        >
                                                            <Icon name="refresh" size={16} />
                                                            Обновить данные чата
                                                        </button>
                                                        <button
                                                            className="menuItem"
                                                            role="menuitem"
                                                            onClick={() => {
                                                                setRowMenuChatId("");
                                                                setHashRoute({ name: "chat", chatId: c.chatId, tab: "members" });
                                                            }}
                                                        >
                                                            <Icon name="chats" size={16} />
                                                            Открыть
                                                        </button>
                                                    </div>
                                                ) : null}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <Empty>{chats.length ? "Ничего не найдено." : "Пока нет чатов. Добавьте чат по ID или импортируйте доступные чаты через меню «⋯»."}</Empty>
                    )}

                    {!loading && totalPages > 1 ? (
                        <div className="cardFoot">
                            <Pagination items={listPageItems} page={listPage} onPage={setListPage} disabled={busy} />
                        </div>
                    ) : null}
                </section>
            </div>
        </Shell>
    );
}
