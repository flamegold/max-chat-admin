import React, { useEffect, useMemo, useRef } from "react";
import { Alert, Avatar, Empty, FileField, Icon, PageHeader, SearchField } from "../components/ui.jsx";
import { toast } from "../components/toast.jsx";
import { confirmRepeat, findRecentSend, rememberSend } from "../lib/sendGuard.js";

export function MessagesPage({ api, err, setErr, dmState, setDmState, fmtWhen, setHashRoute }) {
    const dmSearchWrapRef = useRef(null);

    const users = dmState.users || [];
    const open = dmState.open || [];
    const activeUserId = String(dmState.activeUserId || "").trim();
    const active = useMemo(() => open.find((t) => String(t.userId) === activeUserId) || null, [open, activeUserId]);
    const history = (activeUserId && dmState.history?.[activeUserId]) || [];
    const draft = (activeUserId && dmState.drafts?.[activeUserId]) || { text: "", fileType: "file", file: null };
    const threads = open;

    useEffect(() => {
        if (!dmState.searchOpen) return;
        const onKey = (e) => {
            if (e.key === "Escape") setDmState((s) => ({ ...s, searchOpen: false }));
        };
        const onClick = (e) => {
            const el = e.target;
            if (!(el instanceof Element)) return;
            const wrap = dmSearchWrapRef.current;
            if (wrap instanceof Element && wrap.contains(el)) return;
            setDmState((s) => ({ ...s, searchOpen: false }));
        };
        window.addEventListener("keydown", onKey);
        window.addEventListener("click", onClick);
        return () => {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("click", onClick);
        };
    }, [dmState.searchOpen, setDmState]);

    function openThread(u) {
        const userId = String(u?.userId || "").trim();
        if (!userId) return;
        const thread = {
            userId,
            name: String(u?.name || "").trim() || userId,
            username: String(u?.username || "").trim(),
            avatarUrl: String(u?.fullAvatarUrl || u?.avatarUrl || "").trim(),
        };
        setDmState((s) => {
            const prev = s.open || [];
            const exists = prev.some((t) => String(t.userId) === userId);
            const nextOpen = exists ? prev : [thread, ...prev].slice(0, 20);
            return { ...s, open: nextOpen, activeUserId: userId, query: "", users: [], searchOpen: false };
        });
    }

    function closeThread(userId) {
        const id = String(userId || "").trim();
        if (!id) return;
        setDmState((s) => {
            const nextOpen = (s.open || []).filter((t) => String(t.userId) !== id);
            const nextActive = String(s.activeUserId) === id ? (nextOpen[0]?.userId || "") : s.activeUserId;
            return { ...s, open: nextOpen, activeUserId: nextActive };
        });
    }

    const sendingRef = useRef(false);

    async function sendDm() {
        if (sendingRef.current) return;
        setErr("");
        if (!activeUserId) return;
        const text = String(draft?.text || "").trim();
        const file = draft?.file || null;
        if (!text) {
            setErr("Введите текст сообщения");
            return;
        }
        if (!confirmRepeat(findRecentSend("dm", text, file?.name || "", [activeUserId]), "этому пользователю")) return;
        sendingRef.current = true;

        const localId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const ts = Date.now();

        setDmState((s) => {
            const h = s.history?.[activeUserId] || [];
            const next = [...h, { id: localId, ts, text, atts: [], status: "sending", error: "" }].slice(-500);
            return {
                ...s,
                history: { ...(s.history || {}), [activeUserId]: next },
                drafts: { ...(s.drafts || {}), [activeUserId]: { ...draft, text: "", file: null } },
            };
        });

        try {
            let attachments = [];
            if (file) {
                const type = String(draft?.fileType || "file");
                const up = await api.uploadFile(type, file);
                attachments = [{ type, payload: up.payload }];
            }
            const res = await api.notifyUser({ userId: activeUserId, text, attachments });
            rememberSend("dm", text, file?.name || "", [activeUserId]);
            setDmState((s) => {
                const h = s.history?.[activeUserId] || [];
                const next = h.map((m) => (m.id === localId ? { ...m, status: "ok", atts: attachments, res } : m));
                return { ...s, history: { ...(s.history || {}), [activeUserId]: next } };
            });
        } catch (e) {
            setDmState((s) => {
                const h = s.history?.[activeUserId] || [];
                const next = h.map((m) => (m.id === localId ? { ...m, status: "error", error: e?.message || String(e) } : m));
                return { ...s, history: { ...(s.history || {}), [activeUserId]: next } };
            });
            setErr(e?.message || String(e));
            toast({ kind: "error", title: "Сообщение не отправлено", text: e?.message || String(e) });
        } finally {
            sendingRef.current = false;
        }
    }

    return (
        <div className="page">
            <PageHeader title="Сообщения" sub="Личные сообщения от бота." />

            {err ? <Alert>{err}</Alert> : null}

            <div className={`messenger ${active ? "hasActive" : ""}`}>
                <section className="card flush messengerSide">
                    <div className="dmSearchBar" ref={dmSearchWrapRef}>
                        <SearchField
                            value={dmState.query}
                            onFocus={() => setDmState((s) => ({ ...s, searchOpen: true }))}
                            onChange={(v) => setDmState((s) => ({ ...s, query: v, searchOpen: true }))}
                            placeholder="Имя, @ник или ID"
                            label="Поиск участника"
                        />
                        {dmState.searchOpen && dmState.query.trim() ? (
                            <div className="searchDrop" role="menu" aria-label="Результаты поиска">
                                <div className="searchDropTop">
                                    <span role="status">{dmState.loading ? "Загрузка…" : `Найдено: ${users.length}`}</span>
                                    <button
                                        className="btn icon ghost"
                                        type="button"
                                        onClick={() => setDmState((s) => ({ ...s, query: "", users: [], searchOpen: false }))}
                                        aria-label="Закрыть"
                                        title="Закрыть"
                                    >
                                        <Icon name="x" size={16} />
                                    </button>
                                </div>
                                <div className="searchDropList">
                                    {(users || []).slice(0, 30).map((u) => (
                                        <button
                                            type="button"
                                            key={u.userId}
                                            className="searchDropItem"
                                            role="menuitem"
                                            onMouseDown={(e) => (e.preventDefault(), openThread(u))}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter" || e.key === " ") {
                                                    e.preventDefault();
                                                    openThread(u);
                                                }
                                            }}
                                            title="Открыть чат"
                                        >
                                            <Avatar src={u.fullAvatarUrl || u.avatarUrl} name={u.name || u.userId} size="sm" />
                                            <span className="searchDropBody">
                                                <span className="searchDropName">{u.name || u.userId}</span>
                                                <span className="personMeta">
                                                    {u.username ? `@${u.username} · ` : ""}user_id: {u.userId}
                                                </span>
                                            </span>
                                            <span className="tag">{u.chatsCount} чат(ов)</span>
                                        </button>
                                    ))}
                                    {!dmState.loading && !(users || []).length ? <div className="muted dropEmpty">Ничего не найдено.</div> : null}
                                </div>
                            </div>
                        ) : null}
                    </div>

                    <div className="sideHead">История</div>
                    {threads.length ? (
                        <ul className="dmThreads">
                            {threads.map((t) => {
                                const uid = String(t.userId);
                                const h = dmState.history?.[uid];
                                const last = Array.isArray(h) && h.length ? h[h.length - 1] : null;
                                const preview = last?.text ? String(last.text).slice(0, 80) : "";
                                const when = last?.ts ? fmtWhen(last.ts) : "";
                                const isActive = uid === activeUserId;
                                return (
                                    <li key={t.userId} className={`dmThread ${isActive ? "active" : ""}`}>
                                        <button
                                            type="button"
                                            className="dmThreadBtn"
                                            aria-current={isActive ? "true" : undefined}
                                            onClick={() => setDmState((s) => ({ ...s, activeUserId: t.userId }))}
                                        >
                                            <Avatar src={t.avatarUrl || null} name={t.name} />
                                            <span className="dmThreadBody">
                                                <span className="dmThreadTop">
                                                    <span className="dmThreadTitle">{t.name}</span>
                                                    {when ? <span className="dmThreadWhen">{when}</span> : null}
                                                </span>
                                                <span className="dmThreadPreview">{preview || (t.username ? `@${t.username}` : `user_id: ${t.userId}`)}</span>
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            className="btn icon ghost dmClose"
                                            onClick={() => closeThread(t.userId)}
                                            aria-label={`Удалить ${t.name} из истории`}
                                            title="Удалить из истории"
                                        >
                                            <Icon name="x" size={16} />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <Empty icon="send">Пока нет истории. Найдите пользователя через поиск.</Empty>
                    )}
                </section>

                <section className="card flush messengerMain">
                    {active ? (
                        <>
                            <div className="convHead">
                                <button
                                    type="button"
                                    className="btn icon ghost convBack"
                                    onClick={() => setDmState((s) => ({ ...s, activeUserId: "" }))}
                                    aria-label="К списку"
                                    title="К списку"
                                >
                                    <Icon name="arrowLeft" />
                                </button>
                                <Avatar src={active.avatarUrl || null} name={active.name} />
                                <div className="convHeadText">
                                    <div className="convName">{active.name}</div>
                                    <div className="personMeta">
                                        {active.username ? `@${active.username} · ` : ""}
                                        user_id: {active.userId}
                                    </div>
                                </div>
                            </div>

                            <div className="thread convThread">
                                {history.length ? (
                                    history.map((m) => (
                                        <div className="msg out" key={m.id}>
                                            <div className={`bubble ${m.status === "error" ? "failed" : ""}`}>
                                                <div className="bubbleTop">
                                                    <span className="bubbleAuthor">Вы</span>
                                                </div>
                                                {m.text ? <div className="bubbleText">{m.text}</div> : <div className="muted">—</div>}
                                                {m.atts?.length ? (
                                                    <div className="chips">
                                                        {m.atts.map((a, idx) => (
                                                            <span className="chip" key={`${m.id}-att-${idx}`}>
                                                                <Icon name="paperclip" size={12} />
                                                                {String(a?.type || "file")}
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : null}
                                                {m.status === "error" && m.error ? <div className="bubbleError">{m.error}</div> : null}
                                                <div className="bubbleMeta">
                                                    {fmtWhen(m.ts)}
                                                    {m.status === "sending" ? <span> · отправка…</span> : null}
                                                    {m.status === "error" ? <span> · ошибка</span> : null}
                                                    {m.status === "ok" ? <Icon name="check" size={12} className="sent" /> : null}
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                ) : (
                                    <Empty icon="chats">История здесь хранит только сообщения, отправленные из этой страницы.</Empty>
                                )}
                            </div>

                            <div className="composer docked">
                                <textarea
                                    className="textarea"
                                    rows={3}
                                    placeholder="Текст…"
                                    aria-label="Текст сообщения"
                                    value={draft.text || ""}
                                    onChange={(e) =>
                                        setDmState((s) => ({
                                            ...s,
                                            drafts: { ...(s.drafts || {}), [activeUserId]: { ...draft, text: e.target.value } },
                                        }))
                                    }
                                />
                                <div className="composerRow">
                                    <FileField
                                        fileType={draft.fileType || "file"}
                                        onFileType={(v) =>
                                            setDmState((s) => ({
                                                ...s,
                                                drafts: { ...(s.drafts || {}), [activeUserId]: { ...draft, fileType: v } },
                                            }))
                                        }
                                        file={draft.file || null}
                                        onFile={(f) =>
                                            setDmState((s) => ({
                                                ...s,
                                                drafts: { ...(s.drafts || {}), [activeUserId]: { ...draft, file: f } },
                                            }))
                                        }
                                    />
                                    <button className="btn primary" onClick={sendDm} disabled={!String(draft.text || "").trim()}>
                                        <Icon name="send" size={16} />
                                        Отправить
                                    </button>
                                </div>
                            </div>
                        </>
                    ) : (
                        <Empty icon="send">Выберите пользователя через поиск или откройте чат из истории.</Empty>
                    )}
                </section>
            </div>
        </div>
    );
}
