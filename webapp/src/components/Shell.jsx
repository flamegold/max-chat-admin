import React from "react";
import { Avatar, BrandMark, Icon } from "./ui.jsx";
import { Toaster } from "./toast.jsx";

const NAV = [
    { name: "list", label: "Чаты", icon: "chats", href: "#/" },
    { name: "notify", label: "Уведомления", icon: "megaphone", href: "#/notify" },
    { name: "schedule-stats", label: "Расписание", icon: "chart", href: "#/schedule-stats" },
    { name: "members", label: "Участники", icon: "users", href: "#/members" },
    { name: "messages", label: "Сообщения", icon: "send", href: "#/messages" },
];

function activeNav(route) {
    if (route?.name === "chat") return "list";
    return route?.name || "list";
}

export function Shell({ route, authUser, onLogout, setHashRoute, children }) {
    const current = activeNav(route);
    const userName = authUser ? authUser.displayName || authUser.username : "";

    function go(e, name) {
        e.preventDefault();
        setHashRoute({ name });
    }

    return (
        <div className="app">
            <aside className="sidebar">
                <a className="brand" href="#/" onClick={(e) => go(e, "list")}>
                    <BrandMark />
                    <span className="brandText">
                        <span className="brandName">Админка MAX</span>
                        <span className="brandSub">чаты и рассылки MAX</span>
                    </span>
                </a>
                <nav className="sideNav" aria-label="Разделы">
                    {NAV.map((n) => (
                        <a
                            key={n.name}
                            href={n.href}
                            className={`sideLink ${current === n.name ? "active" : ""}`}
                            aria-current={current === n.name ? "page" : undefined}
                            onClick={(e) => go(e, n.name)}
                        >
                            <Icon name={n.icon} />
                            <span>{n.label}</span>
                        </a>
                    ))}
                </nav>
                {authUser ? (
                    <div className="sideUser">
                        <Avatar name={userName} size="sm" />
                        <div className="sideUserName" title={userName}>
                            {userName}
                        </div>
                        <button type="button" className="btn icon ghost" onClick={onLogout} aria-label="Выйти" title="Выйти">
                            <Icon name="logout" />
                        </button>
                    </div>
                ) : null}
            </aside>

            <div className="topbar">
                <a className="brand" href="#/" onClick={(e) => go(e, "list")}>
                    <BrandMark size="sm" />
                    <span className="brandName">Админка MAX</span>
                </a>
                {authUser ? (
                    <button type="button" className="btn icon ghost" onClick={onLogout} aria-label={`Выйти (${userName})`} title={`Выйти (${userName})`}>
                        <Icon name="logout" />
                    </button>
                ) : null}
            </div>

            <main className="main">{children}</main>

            <Toaster />

            <nav className="tabbar" aria-label="Разделы">
                {NAV.map((n) => (
                    <a
                        key={n.name}
                        href={n.href}
                        className={`tabbarLink ${current === n.name ? "active" : ""}`}
                        aria-current={current === n.name ? "page" : undefined}
                        onClick={(e) => go(e, n.name)}
                    >
                        <Icon name={n.icon} size={22} />
                        <span>{n.label}</span>
                    </a>
                ))}
            </nav>
        </div>
    );
}
