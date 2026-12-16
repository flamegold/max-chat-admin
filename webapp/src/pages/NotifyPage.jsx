import React, { useEffect, useMemo, useRef, useState } from "react";
import { fmtDtShort } from "../lib/format.js";
import { chatAvatarUrl, chatMessagesCount, chatTitle } from "../lib/max-chat.js";
import { buildPageItems } from "../lib/pagination.js";
import { Alert, Avatar, Empty, FileField, Icon, PageHeader, Pagination, SearchField, SortTh, fmtNum } from "../components/ui.jsx";
import { toast } from "../components/toast.jsx";
import { confirmRepeat, findRecentSend, rememberSend } from "../lib/sendGuard.js";

export function NotifyPage({ api, err, setErr, chats, chatsById, notifyState, setNotifyState, chatDisplayName, setHashRoute }) {
    const [chatQuery, setChatQuery] = useState("");
    const [listPage, setListPage] = useState(1);
    const [listPageSize, setListPageSize] = useState(50);
    const [listSort, setListSort] = useState({ key: "activity", dir: "desc" }); // chat|activity|members|messages

    const rows = useMemo(
        () =>
            (chats || []).map((c) => ({
                chatId: c.chatId,
                title: chatTitle(c.chatId, c.latestSnapshot),
                members: c.latestSnapshot?.membersCount ?? null,
            })),
        [chats],
    );

    const filteredChats = useMemo(() => {
        const q = String(chatQuery || "").trim().toLowerCase();
        if (!q) return chats || [];
        return (chats || []).filter((c) => {
            const snap = c?.latestSnapshot || null;
            const title = chatTitle(c?.chatId, snap);
            const label = String(c?.label || "");
            const chatId = String(c?.chatId || "");
            const hay = `${title}\n${label}\n${chatId}`.toLowerCase();
            return hay.includes(q);
        });
    }, [chats, chatQuery]);

    const filteredChatIds = useMemo(() => new Set((filteredChats || []).map((c) => String(c.chatId))), [filteredChats]);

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

    const listPageItems = useMemo(() => buildPageItems(totalPages, listPage, 9), [totalPages, listPage]);

    const pagedChats = useMemo(() => {
        const size = Math.max(1, Number(listPageSize) || 1);
        const page = Math.max(1, Math.min(totalPages, Number(listPage) || 1));
        const start = (page - 1) * size;
        return (sortedChats || []).slice(start, start + size);
    }, [sortedChats, listPage, listPageSize, totalPages]);

    useEffect(() => {
        // Keep current page valid when filters/page size change.
        if (listPage < 1) setListPage(1);
        else if (listPage > totalPages) setListPage(totalPages);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [totalPages, listPage]);

    useEffect(() => {
        setListPage(1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chatQuery, listPageSize, listSort?.key, listSort?.dir]);

    const selectedChatIds = useMemo(
        () =>
            Object.entries(notifyState.selected)
                .filter(([, v]) => Boolean(v))
                .map(([k]) => k),
        [notifyState.selected],
    );

    const selectedVisibleCount = useMemo(() => selectedChatIds.filter((id) => filteredChatIds.has(id)).length, [selectedChatIds, filteredChatIds]);
    const visibleCount = useMemo(() => filteredChatIds.size, [filteredChatIds]);

    // Guards against double clicks before React re-renders the disabled button.
    const sendingRef = useRef(false);
    const [startedAt, setStartedAt] = useState(0);
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        if (!notifyState.sending) return undefined;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [notifyState.sending]);

    async function onSend(e) {
        e.preventDefault();
        if (sendingRef.current || notifyState.sending) return;
        setErr("");
        const text = notifyState.text.trim();
        // Send exactly the checked chats (also when a search filter was used for "select all").
        const targets = selectedChatIds;
        if (!text || !targets.length) return;
        const fileName = notifyState.file?.name || "";
        const repeat = findRecentSend("notify", text, fileName, targets);
        if (!confirmRepeat(repeat, repeat && repeat.count === targets.length ? `во все выбранные чаты (${targets.length})` : `в ${repeat?.count} из ${targets.length} выбранных чатов`))
            return;

        sendingRef.current = true;
        setStartedAt(Date.now());
        setNow(Date.now());
        setNotifyState((s) => ({ ...s, sending: true, results: null, sendingCount: targets.length }));
        try {
            let attachments = [];
            if (notifyState.file) {
                const up = await api.uploadFile(notifyState.fileType || "file", notifyState.file);
                attachments = [{ type: notifyState.fileType || "file", payload: up.payload }];
            }
            const res = await api.notify({ text, all: false, chatIds: targets, attachments });
            const okIds = (res?.results || []).filter((r) => r.ok).map((r) => String(r.chatId));
            rememberSend("notify", text, fileName, okIds);
            const okCount = okIds.length;
            const total = (res?.results || []).length;
            setNotifyState((s) => ({ ...s, sending: false, results: res, sentAt: Date.now(), text: "", file: null, fileType: "file" }));
            toast({
                kind: okCount === total ? "ok" : okCount ? "info" : "error",
                title: okCount === total ? "Уведомление отправлено" : okCount ? "Отправлено частично" : "Не отправлено",
                text: `Доставлено в ${okCount} из ${total} чатов`,
            });
        } catch (e2) {
            setNotifyState((s) => ({ ...s, sending: false }));
            setErr(e2?.message || String(e2));
            toast({
                kind: "error",
                title: "Ошибка отправки",
                text: "Часть сообщений могла уйти. Проверьте чаты, прежде чем отправлять повторно.",
                ttl: 12000,
            });
        } finally {
            sendingRef.current = false;
        }
    }

    const resList = notifyState.results?.results || [];
    const resOk = resList.filter((r) => r.ok).length;
    const resBad = resList.length - resOk;
    const elapsed = Math.max(0, Math.round((now - startedAt) / 1000));
    const elapsedText = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;

    function setSelection(ids, value) {
        setNotifyState((s) => {
            const selected = { ...s.selected };
            for (const id of ids) {
                if (value) selected[id] = true;
                else delete selected[id];
            }
            return { ...s, selected };
        });
    }

    const allFiltered = visibleCount > 0 && selectedVisibleCount === visibleCount;
    const mixedFiltered = selectedVisibleCount > 0 && !allFiltered;
    const selectionLabel = chatQuery.trim() ? "Все найденные" : "Все чаты";
    const outsideFilter = selectedChatIds.length - selectedVisibleCount;
    const canSend = Boolean(notifyState.text.trim() && selectedChatIds.length);

    return (
        <div className="page">
            <PageHeader title="Уведомления" />

            {err ? <Alert>{err}</Alert> : null}

            <div className="split">
                <section className="card">
                    <div className="cardHead">
                        <h2>Сообщение</h2>
                    </div>
                    {notifyState.sending ? (
                        <div className="sendStatus busy" role="status">
                            <Icon name="refresh" size={18} className="spin" />
                            <div>
                                <div className="sendStatusTitle">
                                    Отправляем в {notifyState.sendingCount || selectedChatIds.length} чатов… {elapsedText}
                                </div>
                                <div className="sendStatusText">Не закрывайте страницу и не нажимайте «Отправить» повторно.</div>
                            </div>
                        </div>
                    ) : resList.length ? (
                        <div className={`sendStatus ${resBad ? (resOk ? "warn" : "bad") : "ok"}`} role="status">
                            <Icon name={resOk ? "check" : "alert"} size={18} />
                            <div>
                                <div className="sendStatusTitle">
                                    {resOk ? "Отправлено" : "Не отправлено"}: {resOk} из {resList.length} чатов
                                    {notifyState.sentAt
                                        ? ` · ${new Date(notifyState.sentAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`
                                        : ""}
                                </div>
                                <div className="sendStatusText">
                                    {resBad ? `Ошибок: ${resBad}. ` : ""}
                                    <a href="#notify-results" onClick={(e) => (e.preventDefault(), document.getElementById("notify-results")?.scrollIntoView({ behavior: "smooth" }))}>
                                        Подробнее по чатам
                                    </a>
                                </div>
                            </div>
                        </div>
                    ) : null}
                    <form className="composer" id="notify-composer" onSubmit={onSend}>
                        <textarea
                            className="textarea notifyText"
                            rows={4}
                            placeholder="Текст уведомления…"
                            aria-label="Текст уведомления"
                            value={notifyState.text}
                            onChange={(e) => setNotifyState((s) => ({ ...s, text: e.target.value }))}
                            disabled={notifyState.sending}
                        />
                        <FileField
                            fileType={notifyState.fileType || "file"}
                            onFileType={(v) => setNotifyState((s) => ({ ...s, fileType: v }))}
                            file={notifyState.file}
                            onFile={(f) => setNotifyState((s) => ({ ...s, file: f }))}
                            disabled={notifyState.sending}
                        />
                    </form>
                </section>

                {notifyState.results?.results?.length ? (
                    <section className="card" id="notify-results">
                        <div className="cardHead">
                            <h2>Результат</h2>
                            <div className="muted">
                                Отправлено попыток: <b>{notifyState.results.count}</b>
                            </div>
                        </div>
                        <ul className="results">
                            {notifyState.results.results.map((r) => (
                                <li className={`result ${r.ok ? "ok" : "bad"}`} key={`${r.chatId}-${r.ok ? "ok" : "bad"}`}>
                                    <span className="resultIcon">
                                        <Icon name={r.ok ? "check" : "alert"} size={16} />
                                    </span>
                                    <span className="resultBody">
                                        <span className="title">{chatDisplayName(r.chatId, chatsById.get(r.chatId)?.latestSnapshot || null)}</span>
                                        <span className="resultText">{r.ok ? "OK" : `Ошибка: ${r.details?.message || "failed"}`}</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </section>
                ) : null}

                <div className="notifyRecipientGroup">
                <div className="notifyDock">
                    <div className="notifyDockText">
                        <h2>Получатели</h2>
                        <div className="notifyCount" aria-live="polite">
                            Выбрано: <strong>{selectedChatIds.length}</strong>
                            {outsideFilter > 0 ? <span> · вне поиска: {outsideFilter}</span> : null}
                        </div>
                    </div>
                    <button className="btn primary" type="submit" form="notify-composer" disabled={notifyState.sending || !canSend}>
                        <Icon name={notifyState.sending ? "refresh" : "send"} size={16} className={notifyState.sending ? "spin" : ""} />
                        {notifyState.sending ? "Отправка…" : "Отправить"}
                    </button>
                </div>
                <section className="card flush">
                    <div className="toolbar">
                        <SearchField value={chatQuery} onChange={setChatQuery} placeholder="Название или ID чата" label="Поиск чатов" disabled={notifyState.sending} />
                        <div className="toolbarMeta">
                            Найдено: <b>{filteredChats.length}</b> из <b>{rows.length}</b>
                        </div>
                        <label className="pageSize">
                            <span>На странице</span>
                            <select
                                className="input sm"
                                value={String(listPageSize)}
                                onChange={(e) => setListPageSize(Number(e.target.value) || 50)}
                                disabled={notifyState.sending}
                            >
                                <option value="25">25</option>
                                <option value="50">50</option>
                                <option value="100">100</option>
                                <option value="200">200</option>
                            </select>
                        </label>
                        {selectedChatIds.length > 0 ? (
                            <button type="button" className="btn ghost" disabled={notifyState.sending}
                                onClick={() => setSelection(selectedChatIds, false)}>Сбросить выбор</button>
                        ) : null}
                    </div>

                    {visibleCount ? (
                        <div className="table chatTable chatTableSelect" role="table" aria-label="Чаты для уведомления">
                            <div className="thead" role="row">
                                <div className="cell c-cb" role="columnheader">
                                    <label className="check">
                                        <input
                                            className="cb"
                                            type="checkbox"
                                            id="notify-select-matching"
                                            aria-label={`${selectionLabel} (${visibleCount})`}
                                            checked={allFiltered}
                                            ref={(el) => {
                                                if (!el) return;
                                                el.indeterminate = mixedFiltered;
                                            }}
                                            onChange={(e) => setSelection(filteredChatIds, e.target.checked)}
                                            disabled={notifyState.sending || !visibleCount}
                                        />
                                    </label>
                                </div>
                                <div className="cell c-chat" role="columnheader">
                                    <label className="notifyAllLabel" htmlFor="notify-select-matching">{selectionLabel} ({visibleCount})</label>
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
                            </div>
                            {(pagedChats || []).map((c) => {
                                const snap = c.latestSnapshot || null;
                                const msgCount = snap ? chatMessagesCount(snap) : null;
                                const aurl = chatAvatarUrl(snap);
                                const title = chatTitle(c.chatId, snap);
                                const checked = Boolean(notifyState.selected[c.chatId]);
                                return (
                                    <label className={`trow selectable ${checked ? "selected" : ""}`} role="row" key={c.chatId}>
                                        <div className="cell c-cb" role="cell">
                                            <input
                                                className="cb"
                                                type="checkbox"
                                                aria-label={`Выбрать чат «${chatDisplayName(c.chatId, snap)}»`}
                                                checked={checked}
                                                onChange={(e) => setSelection([String(c.chatId)], e.target.checked)}
                                                disabled={notifyState.sending}
                                            />
                                        </div>
                                        <div className="cell c-chat" role="cell">
                                            <div className="chatCell">
                                                <Avatar src={aurl} name={title} />
                                                <div className="chatCellBody">
                                                    <div className="title">{title}</div>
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
                                    </label>
                                );
                            })}
                        </div>
                    ) : (
                        <Empty>{rows.length ? "Чаты не найдены." : "Сначала добавьте чат в разделе «Чаты»."}</Empty>
                    )}

                    {totalPages > 1 ? (
                        <div className="cardFoot">
                            <Pagination items={listPageItems} page={listPage} onPage={setListPage} disabled={notifyState.sending} />
                        </div>
                    ) : null}
                </section>
                </div>
            </div>

        </div>
    );
}
