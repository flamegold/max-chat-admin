import React from "react";

// Stroke icons (paths from Lucide, ISC licence).
const PATHS = {
    chart: '<path d="M3 3v18h18M8 16v-4m5 4V8m5 8V5"/>',
    chats: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    send: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    paperclip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    up: '<path d="m18 15-6-6-6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    upDown: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
    video: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
};

export function Icon({ name, size = 18, className = "", ...rest }) {
    return (
        <svg
            className={`icon ${className}`.trim()}
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            dangerouslySetInnerHTML={{ __html: PATHS[name] || "" }}
            {...rest}
        />
    );
}

export function BrandMark({ size = "md" }) {
    return (
        <span className={`brandMark brandMark-${size}`} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
                <path d="M8 12h.01M12 12h.01M16 12h.01" strokeWidth="3" />
            </svg>
        </span>
    );
}

// Messenger-style fallback colours (no violet).
const AV_HUES = [212, 196, 174, 150, 32, 12, 344];
function hueFor(name) {
    const s = String(name || "");
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return AV_HUES[h % AV_HUES.length];
}

export function Avatar({ src, name, size = "md" }) {
    const ch = String(name || "").match(/[\p{L}\p{N}]/u);
    const initial = ch ? ch[0].toUpperCase() : "?";
    return (
        <span className={`av av-${size}`} style={{ "--av-h": hueFor(name) }} aria-hidden="true">
            {src ? <img src={src} alt="" loading="lazy" /> : initial}
        </span>
    );
}

export function PageHeader({ title, sub, actions, lead }) {
    return (
        <header className="pageHead">
            <div className="pageHeadMain">
                {lead}
                <div className="pageHeadText">
                    <h1>{title}</h1>
                    {sub ? <div className="pageSub">{sub}</div> : null}
                </div>
            </div>
            {actions ? <div className="pageActions">{actions}</div> : null}
        </header>
    );
}

export function Alert({ children }) {
    return (
        <div className="alert" role="alert">
            <Icon name="alert" />
            <div>Ошибка: {children}</div>
        </div>
    );
}

export function Empty({ icon = "inbox", children }) {
    return (
        <div className="empty">
            <span className="emptyIcon">
                <Icon name={icon} size={22} />
            </span>
            <div>{children}</div>
        </div>
    );
}

export function Stat({ icon, label, value, small }) {
    return (
        <div className="stat">
            <span className="statIcon">
                <Icon name={icon} size={18} />
            </span>
            <div className="statBody">
                <div className={`statValue ${small ? "small" : ""}`}>{value}</div>
                <div className="statLabel">{label}</div>
            </div>
        </div>
    );
}

export function fmtNum(v) {
    if (v == null || v === "") return "—";
    const n = Number(v);
    return Number.isFinite(n) ? n.toLocaleString("ru-RU") : String(v);
}

// Cycle: first click -> firstDir, second -> opposite, third -> off (same as before the redesign).
export function SortTh({ label, k, firstDir = "desc", sort, setSort }) {
    const active = sort?.key === k;
    const dir = active ? sort?.dir : "";
    const next = () =>
        setSort((s) => {
            const curKey = String(s?.key || "");
            const curDir = s?.dir === "asc" ? "asc" : s?.dir === "desc" ? "desc" : "";
            if (curKey !== k) return { key: k, dir: firstDir };
            if (curDir === firstDir) return { key: k, dir: firstDir === "asc" ? "desc" : "asc" };
            return { key: "", dir: "" };
        });
    return (
        <button
            type="button"
            className={`sortBtn ${active ? "active" : ""}`}
            onClick={next}
            aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
            title="Сортировка"
        >
            {label}
            <Icon name={active ? (dir === "asc" ? "up" : "down") : "upDown"} size={14} />
        </button>
    );
}

export function Pagination({ items, page, onPage, disabled }) {
    return (
        <nav className="pager" aria-label="Страницы">
            {items.map((p, idx) =>
                p == null ? (
                    <span className="pagerDots" key={`dots-${idx}`}>
                        …
                    </span>
                ) : (
                    <button
                        key={String(p)}
                        type="button"
                        className={`pagerBtn ${p === page ? "active" : ""}`}
                        onClick={() => onPage(p)}
                        disabled={disabled || p === page}
                        aria-current={p === page ? "page" : undefined}
                        title={`Страница ${p}`}
                    >
                        {p}
                    </button>
                ),
            )}
        </nav>
    );
}

export function SearchField({ value, onChange, placeholder, label, disabled, onFocus, autoFocus }) {
    return (
        <div className="searchField">
            <Icon name="search" size={16} />
            <input
                className="input"
                type="search"
                placeholder={placeholder}
                aria-label={label || placeholder}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onFocus={onFocus}
                disabled={disabled}
                autoFocus={autoFocus}
            />
            {String(value || "").trim() ? (
                <button type="button" className="searchClear" onClick={() => onChange("")} disabled={disabled} aria-label="Сбросить поиск" title="Сброс">
                    <Icon name="x" size={14} />
                </button>
            ) : null}
        </div>
    );
}

const ATTACH_TYPES = {
    file: { label: "Файл", icon: "file" },
    image: { label: "Изображение", icon: "image" },
    video: { label: "Видео", icon: "video" },
    audio: { label: "Аудио", icon: "music" },
};

export function detectFileType(file) {
    const t = String(file?.type || "");
    if (t.startsWith("image/")) return "image";
    if (t.startsWith("video/")) return "video";
    if (t.startsWith("audio/")) return "audio";
    return "file";
}

function fmtSize(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return "";
    if (n < 1024) return `${n} Б`;
    if (n < 1024 * 1024) return `${(n / 1024).toLocaleString("ru-RU", { maximumFractionDigits: 0 })} КБ`;
    return `${(n / 1024 / 1024).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`;
}

// Attachment picker: the type follows the file (image/video/audio/file);
// media can still be sent as a plain file. Supports drag & drop.
export function FileField({ fileType, onFileType, file, onFile, disabled }) {
    const [drag, setDrag] = React.useState(false);
    const [preview, setPreview] = React.useState("");
    const detected = file ? detectFileType(file) : "file";
    const current = ATTACH_TYPES[fileType] ? fileType : "file";

    React.useEffect(() => {
        if (!file || (detected !== "image" && detected !== "video")) {
            setPreview("");
            return undefined;
        }
        const url = URL.createObjectURL(file);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [file, detected]);

    function pick(f) {
        onFile(f || null);
        onFileType(f ? detectFileType(f) : "file");
    }

    const input = (
        <input
            type="file"
            className="visuallyHidden"
            onClick={(e) => {
                e.currentTarget.value = "";
            }}
            onChange={(e) => pick(e.target.files?.[0] || null)}
            disabled={disabled}
        />
    );

    const dropProps = disabled
        ? {}
        : {
              onDragOver: (e) => {
                  e.preventDefault();
                  setDrag(true);
              },
              onDragLeave: () => setDrag(false),
              onDrop: (e) => {
                  e.preventDefault();
                  setDrag(false);
                  const f = e.dataTransfer?.files?.[0];
                  if (f) pick(f);
              },
          };

    if (!file) {
        return (
            <label className={`attachDrop ${drag ? "drag" : ""} ${disabled ? "disabled" : ""}`} {...dropProps}>
                <span className="attachDropIcon">
                    <Icon name="paperclip" size={18} />
                </span>
                <span className="attachDropText">
                    <span className="attachDropTitle">Прикрепить файл</span>
                    <span className="attachDropHint">или перетащите сюда · фото, видео, аудио, документ</span>
                </span>
                {input}
            </label>
        );
    }

    const meta = ATTACH_TYPES[current];
    return (
        <div className={`attach ${drag ? "drag" : ""}`} {...dropProps}>
            <span className={`attachThumb t-${current}`}>
                {preview && current === "image" ? <img src={preview} alt="" /> : null}
                {preview && current === "video" ? <video src={preview} muted preload="metadata" /> : null}
                {!preview || current === "file" || current === "audio" ? <Icon name={meta.icon} size={22} /> : null}
            </span>
            <span className="attachBody">
                <span className="attachName" title={file.name}>
                    {file.name}
                </span>
                <span className="attachMeta">
                    {fmtSize(file.size)}
                    {detected !== "file" ? (
                        <span className="seg" role="radiogroup" aria-label="Отправить как">
                            {[detected, "file"].map((t) => (
                                <button
                                    key={t}
                                    type="button"
                                    role="radio"
                                    aria-checked={current === t}
                                    className={`segBtn ${current === t ? "active" : ""}`}
                                    onClick={() => onFileType(t)}
                                    disabled={disabled}
                                >
                                    <Icon name={ATTACH_TYPES[t].icon} size={13} />
                                    {ATTACH_TYPES[t].label}
                                </button>
                            ))}
                        </span>
                    ) : (
                        <span> · {meta.label}</span>
                    )}
                </span>
            </span>
            <span className="attachActions">
                <label className={`btn icon ghost ${disabled ? "disabled" : ""}`} title="Заменить файл" aria-label="Заменить файл">
                    <Icon name="refresh" size={16} />
                    {input}
                </label>
                <button type="button" className="btn icon ghost" onClick={() => pick(null)} disabled={disabled} aria-label="Убрать вложение" title="Убрать вложение">
                    <Icon name="x" size={16} />
                </button>
            </span>
        </div>
    );
}
