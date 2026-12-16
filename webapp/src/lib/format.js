export function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

export function fmtDt(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString();
}

export function fmtDtShiftHours(iso, hours) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const h = Number(hours) || 0;
    return new Date(d.getTime() + h * 60 * 60 * 1000).toLocaleString();
}

export function fmtUnix(ts) {
    if (ts == null) return "—";
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return "—";
    const ms = n > 1e12 ? n : n * 1000;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString();
}

export function fmtWhen(ms) {
    if (!ms) return "—";
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString();
}


// Short date for tables: "13.11.2026, 11:09".
export function fmtDtShort(v) {
    if (v == null || v === "") return "—";
    const n = Number(v);
    const d = Number.isFinite(n) && n > 0 ? new Date(n > 1e12 ? n : n * 1000) : new Date(String(v));
    if (Number.isNaN(d.getTime())) return String(v);
    return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
