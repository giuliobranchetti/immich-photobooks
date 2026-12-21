const paths = {
  left: '<path d="M4 5h16M4 10h10M4 15h16M4 20h10"/>',
  center: '<path d="M4 5h16M7 10h10M4 15h16M7 20h10"/>',
  right: '<path d="M4 5h16M10 10h10M4 15h16M10 20h10"/>',
  font: '<path d="M4 19 10 5l6 14M6 14h8m2-4h6m-3 0v9"/>',
  minus: '<path d="M5 12h14"/>',
  ratio:
    '<rect x="3" y="6" width="18" height="12" rx="1"/><path d="m8 15 8-6m-4 0h4v4"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  unlock:
    '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0"/>',
  width: '<path d="M3 4v16M21 4v16M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3"/>',
  height: '<path d="M4 3h16M4 21h16M12 6v12m-3-9 3-3 3 3m-6 6 3 3 3-3"/>',
  layer: '<path d="m3 13 9 5 9-5M3 17l9 5 9-5M3 8l9-5 9 5-9 5z"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="m9 3-.8 2.4-2.4 1L3.4 6 2 9l2 1.8v2.5L2 15l1.5 3 2.4-.4 2.3 1L9 21h5l.8-2.4 2.4-1 2.4.4 1.4-3-2-1.8v-2.5L21 9l-1.5-3-2.4.4-2.3-1L14 3Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  book: '<path d="M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1zM12 6v14"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back: '<path d="m14 5-7 7 7 7"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  desk: '<path d="m4 6 9-3 4 11-9 3zM14 8l6 1-2 12-10-2"/>',
  photo:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 3-3 5 5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  undo: '<path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12"/>',
  redo: '<path d="m16 4 5 5-5 5m5-5H10a6 6 0 0 0 0 12"/>',
  edit: '<path d="m4 16 12-12 4 4L8 20H4z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>',
  print: '<path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6z"/>',
};
export function icon(name) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
    paths[name] +
    "</svg>"
  );
}
export const $ = (s) => document.querySelector(s);
export const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export async function api(path, method = "GET", body) {
  const res = await fetch("/api/" + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "Operazione non riuscita (" + res.status + ").",
    );
  }
  return res.json();
}
export function notice(message) {
  const n = $("#notice");
  n.textContent = message;
  n.hidden = false;
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => (n.hidden = true), 5500);
}
export function dialog(title, content) {
  $("#modalContent").innerHTML =
    '<div class="dialoghead"><h2>' +
    esc(title) +
    '</h2><button class="icon" aria-label="Chiudi" id="dismiss">' +
    icon("close") +
    "</button></div>" +
    content;
  if (!$("#modal").open) $("#modal").showModal();
  $("#dismiss").onclick = () => $("#modal").close();
}
export const formats = {
  verticale: [210, 297],
  orizzontale: [297, 210],
  quadrato: [210, 210],
};
export const formatNames = {
  verticale: "A4 verticale",
  orizzontale: "A4 orizzontale",
  quadrato: "Quadrato 21 × 21",
};
export const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
    /[xy]/g,
    (c) =>
      (c === "x" ? Math.random() * 16 : (Math.random() * 4 + 8) | 0).toString(
        16,
      )[0],
  );
export const clamp = (n, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
export const img = (id, size = "thumb") => "/api/photo/" + id + "/" + size;
