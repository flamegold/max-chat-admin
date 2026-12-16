import React, { useEffect, useState } from "react";
import { Icon } from "./ui.jsx";

// Minimal global toasts: toast({ kind: "ok" | "error" | "info", title, text }).
const listeners = new Set();
let seq = 0;

export function toast(t) {
    const item = { id: ++seq, kind: "info", ttl: 7000, ...t };
    for (const l of listeners) l(item);
}

export function Toaster() {
    const [items, setItems] = useState([]);

    useEffect(() => {
        const onToast = (item) => {
            setItems((list) => [...list.slice(-3), item]);
            setTimeout(() => setItems((list) => list.filter((x) => x.id !== item.id)), item.ttl);
        };
        listeners.add(onToast);
        return () => listeners.delete(onToast);
    }, []);

    return (
        <div className="toaster" aria-live="polite" aria-atomic="false">
            {items.map((t) => (
                <div key={t.id} className={`toast ${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
                    <span className="toastIcon">
                        <Icon name={t.kind === "ok" ? "check" : t.kind === "error" ? "alert" : "send"} size={16} />
                    </span>
                    <span className="toastBody">
                        <span className="toastTitle">{t.title}</span>
                        {t.text ? <span className="toastText">{t.text}</span> : null}
                    </span>
                    <button
                        type="button"
                        className="toastClose"
                        onClick={() => setItems((list) => list.filter((x) => x.id !== t.id))}
                        aria-label="Закрыть уведомление"
                    >
                        <Icon name="x" size={14} />
                    </button>
                </div>
            ))}
        </div>
    );
}
