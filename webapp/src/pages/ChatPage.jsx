import React, { useMemo, useRef } from "react";
import { fmtUnix, fmtWhen, num } from "../lib/format.js";
import { avatarUrl, isAdmin, isOwner, memberTitle } from "../lib/members.js";
import { attachmentsOf, messageAuthor, messageId, messageKey, messageText, messageTs } from "../lib/messages.js";
import { chatAvatarUrl, chatTitle } from "../lib/max-chat.js";
import { Alert, Avatar, Empty, FileField, Icon, PageHeader } from "../components/ui.jsx";
import { toast } from "../components/toast.jsx";
import { confirmRepeat, findRecentSend, rememberSend } from "../lib/sendGuard.js";

export function ChatPage({
    api,
    err,
    setErr,
    gotoLogin,
    route,
    activeChat,
    membersState,
    adminsState,
    messagesState,
    setMessagesState,
    loadMembers,
    loadAllMembers,
    loadMessages,
    setHashRoute,
    defaultMembersPageSize,
}) {
    const chatId = route.chatId;
    const tab = route.tab || "members";
    const title = activeChat ? chatTitle(chatId, activeChat.latestSnapshot) : "Чат";

    const members = useMemo(() => {
        return (membersState.members || []).map((m) => {
            const uid = String(m?.user_id ?? m?.id ?? "").trim();
            if (uid && adminsState.chatId === chatId && adminsState.userIds?.has(uid)) return { ...m, is_admin: true };
            return m;
        });
    }, [membersState.members, adminsState.chatId, adminsState.userIds, chatId]);

    const owners = members.filter((m) => isOwner(m));
    const admins = members.filter((m) => !isOwner(m) && isAdmin(m));
    const regular = members.filter((m) => !isOwner(m) && !isAdmin(m));

    const totalMembers = membersState.membersCount != null ? Number(membersState.membersCount) : null;
    const shownMembers = members.length;
    const canLoadMoreMembers = membersState.source === "api" && Boolean(membersState.marker) && !membersState.loading;

    async function onDeleteMessage(mid) {
        setErr("");
        if (!mid) return;
        if (!confirm(`Удалить сообщение ${mid}?`)) return;
        setMessagesState((s) => ({ ...s, deleting: true }));
        try {
            await api.deleteMessage(mid);
            setMessagesState((s) => ({ ...s, deleting: false }));
            await loadMessages(chatId, { count: messagesState.count });
        } catch (e2) {
            if (e2?.status === 401) gotoLogin();
            setMessagesState((s) => ({ ...s, deleting: false }));
            setErr(e2?.message || String(e2));
        }
    }

    const sendingRef = useRef(false);

    async function onSend() {
        if (sendingRef.current || messagesState.sending) return;
        setErr("");
        const text = messagesState.sendText.trim();
        const file = messagesState.sendFile;
        if (!text) {
            setErr("Введите текст сообщения");
            return;
        }
        if (!confirmRepeat(findRecentSend("chat", text, file?.name || "", [chatId]), "в этот чат")) return;
        sendingRef.current = true;
        setMessagesState((s) => ({ ...s, sending: true }));
        try {
            let attachments = [];
            if (file) {
                const up = await api.uploadFile(messagesState.sendFileType, file);
                attachments = [{ type: messagesState.sendFileType, payload: up.payload }];
            }
            await api.sendChatMessage(chatId, { text, notify: messagesState.sendNotify, attachments });
            rememberSend("chat", text, file?.name || "", [chatId]);
            setMessagesState((s) => ({ ...s, sending: false, sendText: "", sendFile: null, sendFileType: "file", messages: [] }));
            toast({ kind: "ok", title: "Сообщение отправлено", text: `В чат «${title}»` });
            setHashRoute({ name: "chat", chatId, tab: "messages" });
        } catch (e2) {
            setMessagesState((s) => ({ ...s, sending: false }));
            setErr(e2?.message || String(e2));
            toast({ kind: "error", title: "Сообщение не отправлено", text: e2?.message || String(e2) });
        } finally {
            sendingRef.current = false;
        }
    }

    const membersLabel =
        totalMembers != null && totalMembers > 0 ? (shownMembers === totalMembers ? totalMembers : `${shownMembers} из ${totalMembers}`) : shownMembers;

    const TABS = [
        { id: "members", label: "Участники", icon: "users", count: shownMembers || null },
        { id: "messages", label: "Сообщения", icon: "chats", count: messagesState.chatId === chatId && messagesState.messages.length ? messagesState.messages.length : null },
        { id: "send", label: "Отправить", icon: "send", count: null },
    ];

    return (
        <div className="page">
            <a
                className="backLink"
                href="#/"
                onClick={(e) => {
                    e.preventDefault();
                    setHashRoute({ name: "list" });
                }}
            >
                <Icon name="arrowLeft" size={16} />
                Все чаты
            </a>

            <PageHeader
                lead={<Avatar src={activeChat ? chatAvatarUrl(activeChat.latestSnapshot) : null} name={title} size="xl" />}
                title={title}
                sub={
                    <>
                        участников: <b>{membersLabel}</b> · источник: <b>{membersState.source || "—"}</b>
                    </>
                }
            />

            {err ? <Alert>{err}</Alert> : null}

            <div className="tabs" role="tablist" aria-label="Разделы чата">
                {TABS.map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={tab === t.id}
                        className={`tab ${tab === t.id ? "active" : ""}`}
                        onClick={() => setHashRoute({ name: "chat", chatId, tab: t.id })}
                    >
                        <Icon name={t.icon} size={16} />
                        <span>{t.label}</span>
                        {t.count != null ? <span className="tabCount">{t.count}</span> : null}
                    </button>
                ))}
            </div>

            {tab === "members" ? (
                <section className="card" role="tabpanel" aria-label="Участники">
                    <div className="cardHead">
                        <h2>Участники</h2>
                        {members.length ? (
                            <div className="legend">
                                <span className="tag owner">
                                    <Icon name="star" size={12} />
                                    владельцев: {owners.length}
                                </span>
                                <span className="tag ok">
                                    <Icon name="shield" size={12} />
                                    админов: {admins.length}
                                </span>
                            </div>
                        ) : null}
                    </div>
                    {membersState.loading && !members.length ? (
                        <div className="skeleton grid" aria-busy="true" aria-label="Загрузка">
                            {Array.from({ length: 6 }, (_, i) => (
                                <div className="skeletonCard" key={i} />
                            ))}
                        </div>
                    ) : members.length ? (
                        <>
                            <ul className="memberGrid">
                                {[...owners, ...admins, ...regular].map((m) => {
                                    const owner = isOwner(m);
                                    const admin = !owner && isAdmin(m);
                                    return (
                                        <li className={`member ${owner ? "owner" : admin ? "admin" : ""}`} key={String(m?.user_id || m?.id || memberTitle(m))}>
                                            <Avatar src={avatarUrl(m)} name={memberTitle(m)} />
                                            <div className="memberBody">
                                                <div className="memberTop">
                                                    <span className="memberName">{memberTitle(m)}</span>
                                                    {owner ? (
                                                        <span className="tag owner">
                                                            <Icon name="star" size={12} />
                                                            Владелец
                                                        </span>
                                                    ) : null}
                                                    {admin ? (
                                                        <span className="tag ok">
                                                            <Icon name="shield" size={12} />
                                                            Админ
                                                        </span>
                                                    ) : null}
                                                </div>
                                                <div className="memberMeta">
                                                    user_id: {m?.user_id ?? "—"}
                                                    {m?.username ? ` · @${m.username}` : ""}
                                                    {m?.custom_title ? ` · ${m.custom_title}` : ""}
                                                </div>
                                                <div className="memberMeta">вступил: {fmtUnix(m?.join_time)}</div>
                                                <div className="memberMeta">активность: {fmtUnix(m?.last_activity_time)}</div>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                            {canLoadMoreMembers ? (
                                <div className="cardActions">
                                    <button
                                        className="btn"
                                        onClick={() =>
                                            loadMembers(chatId, {
                                                source: "api",
                                                count: defaultMembersPageSize,
                                                marker: membersState.marker,
                                                append: true,
                                                silent: true,
                                            })
                                        }
                                    >
                                        Загрузить ещё
                                    </button>
                                    <button className="btn" onClick={() => loadAllMembers(chatId)}>
                                        Загрузить всех
                                    </button>
                                </div>
                            ) : null}
                        </>
                    ) : (
                        <Empty icon="users">
                            <div>{totalMembers != null && totalMembers > 0 ? "Список участников не загружен (есть только количество)." : "Пусто."}</div>
                            <button className="btn" onClick={() => loadAllMembers(chatId)}>
                                Загрузить через API
                            </button>
                        </Empty>
                    )}
                </section>
            ) : null}

            {tab === "messages" ? (
                <section className="card" role="tabpanel" aria-label="Сообщения">
                    <div className="cardHead">
                        <div>
                            <h2>Сообщения</h2>
                            <div className="muted" role="status">
                                {messagesState.loading ? "Загрузка…" : `Показано: ${messagesState.messages.length}`}
                            </div>
                        </div>
                        <div className="cardHeadTools">
                            <label className="inlineField">
                                <span>Сколько загрузить</span>
                                <input
                                    className="input sm"
                                    inputMode="numeric"
                                    value={String(messagesState.count)}
                                    onChange={(e) => setMessagesState((s) => ({ ...s, count: Number(e.target.value) || 50 }))}
                                />
                            </label>
                            <label className="check">
                                <input
                                    className="cb"
                                    type="checkbox"
                                    checked={messagesState.showRaw}
                                    onChange={(e) => setMessagesState((s) => ({ ...s, showRaw: e.target.checked }))}
                                />
                                <span>Ответ API</span>
                            </label>
                        </div>
                    </div>

                    {messagesState.messages.length ? (
                        <div className="thread">
                            {messagesState.messages
                                .slice()
                                .sort((a, b) => (messageTs(a) ?? 0) - (messageTs(b) ?? 0))
                                .map((m, i) => {
                                    const mid = messageId(m);
                                    const txt = messageText(m);
                                    const at = messageTs(m);
                                    const author = messageAuthor(m);
                                    const atts = attachmentsOf(m);
                                    return (
                                        <div className={`msg ${author.outgoing ? "out" : "in"}`} key={messageKey(m, i)}>
                                            <span title={author.userId || ""}>
                                                <Avatar src={author.avatar || null} name={author.name} size="sm" />
                                            </span>
                                            <div className="bubble">
                                                <div className="bubbleTop">
                                                    <span className="bubbleAuthor">
                                                        {author.name}
                                                        {author.username ? <span className="muted"> · @{author.username}</span> : null}
                                                    </span>
                                                    {mid ? (
                                                        <button
                                                            type="button"
                                                            className="bubbleDel"
                                                            onClick={() => onDeleteMessage(mid)}
                                                            disabled={messagesState.deleting}
                                                            aria-label={`Удалить сообщение ${mid}`}
                                                            title="Удалить"
                                                        >
                                                            <Icon name="trash" size={14} />
                                                        </button>
                                                    ) : null}
                                                </div>

                                                {txt ? <div className="bubbleText">{txt}</div> : <div className="muted">—</div>}

                                                {atts.length ? (
                                                    <div className="chips">
                                                        {atts.map((a, idx) => (
                                                            <span className="chip" key={`${mid || i}-att-${idx}`}>
                                                                <Icon name="paperclip" size={12} />
                                                                {String(a?.type || "file")}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : null}

                                                <div className="bubbleMeta">
                                                    {fmtWhen(at)}
                                                    {mid ? <span> · id {mid}</span> : null}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                        </div>
                    ) : (
                        <Empty icon="chats">{messagesState.loading ? "Загрузка…" : "Пусто."}</Empty>
                    )}

                    {messagesState.showRaw && messagesState.raw ? <pre className="pre">{JSON.stringify(messagesState.raw, null, 2)}</pre> : null}
                </section>
            ) : null}

            {tab === "send" ? (
                <section className="card narrow" role="tabpanel" aria-label="Отправить">
                    <div className="cardHead">
                        <h2>Отправить сообщение</h2>
                    </div>
                    <div className="composer">
                        <textarea
                            className="textarea"
                            rows={5}
                            placeholder="Текст…"
                            aria-label="Текст сообщения"
                            value={messagesState.sendText}
                            onChange={(e) => setMessagesState((s) => ({ ...s, sendText: e.target.value }))}
                            disabled={messagesState.sending}
                        />
                        <div className="composerRow">
                            <label className="check">
                                <input
                                    className="cb"
                                    type="checkbox"
                                    checked={messagesState.sendNotify}
                                    onChange={(e) => setMessagesState((s) => ({ ...s, sendNotify: e.target.checked }))}
                                    disabled={messagesState.sending}
                                />
                                <span>Уведомление</span>
                            </label>
                            <FileField
                                fileType={messagesState.sendFileType}
                                onFileType={(v) => setMessagesState((s) => ({ ...s, sendFileType: v }))}
                                file={messagesState.sendFile}
                                onFile={(f) => setMessagesState((s) => ({ ...s, sendFile: f }))}
                                disabled={messagesState.sending}
                            />
                            <button className="btn primary" onClick={onSend} disabled={messagesState.sending || !String(messagesState.sendText || "").trim()}>
                                <Icon name="send" size={16} />
                                {messagesState.sending ? "Отправка…" : "Отправить"}
                            </button>
                        </div>
                    </div>
                </section>
            ) : null}
        </div>
    );
}
