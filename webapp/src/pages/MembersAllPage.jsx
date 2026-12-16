import React, { useState } from "react";
import { chatTitle } from "../lib/max-chat.js";
import { Alert, Avatar, Empty, PageHeader, Pagination, SearchField, fmtNum } from "../components/ui.jsx";

import { buildPageItems } from "../lib/pagination.js";
const CHAT_BATCH = 12;

function Memberships({ user, chatsById, setHashRoute, id }) {
    const [query, setQuery] = useState("");
    const [size, setSize] = useState(CHAT_BATCH);
    const chats = (user.chats || []).map((chat) => {
        const tracked = chatsById.get(chat.chatId) || chatsById.get(String(chat.chatId));
        const snapshotTitle = chatTitle(chat.chatId, tracked?.latestSnapshot);
        const title = snapshotTitle === "Чат" ? tracked?.label || `Чат ${chat.chatId}` : snapshotTitle;
        return { ...chat, title };
    });
    const q = query.trim().toLocaleLowerCase("ru");
    const matches = chats.filter((chat) => !q || `${chat.title} ${chat.chatId}`.toLocaleLowerCase("ru").includes(q));
    return (
        <div className="registryDetails" id={id}>
            <div className="registryDetailsHead">
                <div><h2>Чаты участника</h2><span>ID {user.userId}</span></div>
                {chats.length > CHAT_BATCH && (
                    <SearchField value={query} onChange={(v) => { setQuery(v); setSize(CHAT_BATCH); }}
                        placeholder="Название или ID чата" label="Поиск по чатам участника" />
                )}
            </div>
            {matches.length ? (
                <ul className="registryChatList">
                    {matches.slice(0, size).map((chat) => (
                        <li key={chat.chatId}>
                            <a href={`#/chat/${encodeURIComponent(chat.chatId)}/members`} onClick={(event) => {
                                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                                event.preventDefault();
                                setHashRoute({ name: "chat", chatId: String(chat.chatId), tab: "members" });
                            }}>{chat.title}</a>
                            {chat.isOwner || chat.isAdmin ? <span>{chat.isOwner ? "Владелец" : "Администратор"}</span> : null}
                        </li>
                    ))}
                </ul>
            ) : <p className="registryEmpty">{chats.length ? "Чаты не найдены." : "Нет сохранённых чатов."}</p>}
            {matches.length > size ? (
                <button className="btn ghost registryMore" type="button" onClick={() => setSize((n) => n + CHAT_BATCH)}>
                    Показать ещё {Math.min(CHAT_BATCH, matches.length - size)}
                </button>
            ) : null}
        </div>
    );
}

export function MembersAllPage({ err, membersAllState, setMembersAllState, chatsById, setHashRoute }) {
    const users = membersAllState.users || [];
    const query = membersAllState.query || "";
    const { loading, total, totalPages, shownPage } = membersAllState;

    function goToPage(page) {
        setMembersAllState((s) => ({ ...s, page, loading: true, selectedUserId: "" }));
        window.scrollTo(0, 0);
    }

    return (
        <div className="page membersRegistry">
            <PageHeader title="Участники" />
            {err ? <Alert>{err}</Alert> : null}
            <section className="card flush" aria-label="Список участников">
                <div className="toolbar">
                    <SearchField value={query} onChange={(v) => setMembersAllState((s) => ({ ...s, query: v, page: 1, loading: true, selectedUserId: "" }))}
                        placeholder="Имя, @ник или ID" label="Поиск участников" />
                    <div className="toolbarMeta" role="status">
                        {loading ? "Загрузка…" : <>Найдено: <b>{fmtNum(total)}</b></>}
                    </div>
                </div>
                {users.length ? <>
                    <div className="registryHeader" aria-hidden="true"><span>Участник</span><span>Чаты</span></div>
                    <ul className="registryPeople" aria-busy={loading}>
                        {users.map((u) => {
                            const active = String(u.userId) === String(membersAllState.selectedUserId);
                            const id = `member-details-${u.userId}`;
                            const name = u.name || (u.username ? `@${u.username}` : "Участник");
                            return (
                                <li key={u.userId}>
                                    <button type="button" className="registryPerson" aria-expanded={active} aria-controls={active ? id : undefined}
                                        onClick={() => setMembersAllState((s) => ({ ...s, selectedUserId: active ? "" : String(u.userId), dmResult: null }))}>
                                        <Avatar src={u.fullAvatarUrl || u.avatarUrl} name={name} size="sm" />
                                        <span className="registryPersonBody">
                                            <span className="registryName" title={name}>{name}</span>
                                            {u.username && u.name ? <span className="registryHandle">@{u.username}</span> : null}
                                        </span>
                                        <span className="registryChatCount" aria-label={`Чатов: ${u.chatsCount ?? (u.chats || []).length}`}>{fmtNum(u.chatsCount ?? (u.chats || []).length)}</span>
                                        <svg className="registryChevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
                                            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    </button>
                                    {active ? <Memberships user={u} chatsById={chatsById} setHashRoute={setHashRoute} id={id} /> : null}
                                </li>
                            );
                        })}
                    </ul>
                    {totalPages > 1 ? (
                        <div className="cardFoot">
                            <Pagination items={buildPageItems(totalPages, shownPage, 5)}
                                page={shownPage} onPage={goToPage} disabled={loading} />
                        </div>
                    ) : null}
                </> : (
                    <Empty icon="users">{membersAllState.loading ? "Загрузка…" : query.trim() ? "Участники не найдены." : "Пока нет участников. Обновите данные чатов."}</Empty>
                )}
            </section>
        </div>
    );
}
