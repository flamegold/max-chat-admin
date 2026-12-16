export function buildPageItems(totalPages, currentPage, maxButtons = 9) {
    const total = Math.max(1, Number(totalPages) || 1);
    const cur = Math.max(1, Math.min(total, Number(currentPage) || 1));
    const max = Math.max(5, Number(maxButtons) || 9);

    if (total <= max) return Array.from({ length: total }, (_, i) => i + 1);

    const pages = new Set([1, total]);
    let left = Math.max(2, cur - 2);
    let right = Math.min(total - 1, cur + 2);

    for (let p = left; p <= right; p++) pages.add(p);

    while (pages.size < max && (left > 2 || right < total - 1)) {
        if (left > 2) {
            left -= 1;
            pages.add(left);
            if (pages.size >= max) break;
        }
        if (right < total - 1) {
            right += 1;
            pages.add(right);
        }
    }

    const sorted = Array.from(pages).sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < sorted.length; i++) {
        const p = sorted[i];
        const prev = sorted[i - 1];
        if (i > 0 && p - prev > 1) out.push(null);
        out.push(p);
    }
    return out;
}
