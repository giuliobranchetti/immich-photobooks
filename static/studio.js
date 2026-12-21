import {
  $,
  api,
  esc,
  notice,
  dialog,
  icon,
  formats,
  formatNames,
  clamp,
  uid,
  img,
} from "./ui.js";
import { openPicker } from "./picker.js";

const app = $("#app");
let b = null,
  id = "",
  spreadIndex = -1,
  selectedSide = null,
  selected = null,
  frameId = null,
  preview = false,
  deskZoom = 1;
let undo = [],
  redo = [],
  dirty = false,
  saving = null,
  changed = 0,
  loadToken = 0,
  conflict = false;
const path = () => "books/" + id;
const spread = () => b.spreads[spreadIndex];
const pageStart = (i) =>
  2 + b.spreads.slice(0, i).reduce((a, s) => a + s.pages, 0);
const frame = () =>
  frameId === "cover" && spreadIndex < 0
    ? b.coverCrop
    : spread()?.frames.find((f) => f.id === frameId);
const btn = (action, text, symbol = "", classes = "") =>
  '<button data-act="' +
  action +
  '" class="' +
  classes +
  '">' +
  (symbol ? icon(symbol) : "") +
  text +
  "</button>";
function status(t) {
  const e = $("#saveStatus");
  if (e) e.textContent = t;
}
function history() {
  undo.push(JSON.stringify(b));
  if (undo.length > 45) undo.shift();
  redo = [];
}
function touch() {
  dirty = true;
  changed++;
  status("Salvataggio…");
  clearTimeout(touch.timer);
  touch.timer = setTimeout(() => flush().catch((e) => notice(e.message)), 270);
}
function edit(fn) {
  history();
  fn();
  touch();
  draw();
}
async function flush() {
  clearTimeout(touch.timer);
  if (saving) return saving;
  if (!dirty || !b) return;
  if (conflict)
    throw Error("Conflitto di salvataggio. Ricarica il libro per continuare.");
  saving = (async () => {
    while (dirty) {
      const generation = changed,
        target = b;
      const response = await api(path(), "PUT", target);
      b.revision = response.revision;
      if (generation === changed) dirty = false;
    }
    status("Salvato");
  })();
  try {
    await saving;
  } catch (e) {
    status("Salvataggio fallito");
    if (e.message.includes("altrove")) conflict = true;
    throw e;
  } finally {
    saving = null;
  }
}
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && dirty) flush().catch((e) => notice(e.message));
});
window.addEventListener("unhandledrejection", (e) => {
  notice(e.reason?.message || "Operazione non riuscita");
  e.preventDefault();
});
function showConnection(configured) {
  const status = $("#connection");
  status.hidden = false;
  status.querySelector(".dot").classList.toggle("on", configured);
  status.querySelector("span").textContent = configured
    ? "Immich configurato"
    : "Immich da collegare";
}
api("settings")
  .then((cfg) => showConnection(cfg.configured))
  .catch((e) => notice(e.message));
document.querySelector("[data-icon]").innerHTML = icon("settings");
$("#settings").onclick = async () => {
  const cfg = await api("settings");
  dialog(
    "Collegamento a Immich",
    '<form id="config"><label class="field">URL di Immich<input name="url" type="url" placeholder="http://immich-server:2283" required value="' +
      esc(cfg.url) +
      '"></label><label class="field">Chiave API<input name="key" type="password" autocomplete="off" placeholder="' +
      (cfg.configured ? "Chiave salvata" : "Chiave generata in Immich") +
      '"></label><p class="muted">Permessi richiesti: asset.read, asset.view, asset.download e album.read.</p><p class="error" role="alert"></p><button class="primary">Verifica e salva</button></form>',
  );
  $("#config").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget,
      button = f.querySelector("button");
    button.disabled = true;
    try {
      await api("settings", "PUT", Object.fromEntries(new FormData(f)));
      $("#modal").close();
      notice("Collegamento verificato");
      showConnection(true);
    } catch (err) {
      f.querySelector(".error").textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
};
function newBook() {
  dialog(
    "Nuovo fotolibro",
    '<form id="create"><label class="field">Titolo in copertina<input name="title" maxlength="100" required autofocus placeholder="Il titolo del tuo fotolibro"></label><label class="field">Formato pagina<select name="format">' +
      Object.entries(formatNames)
        .map(([v, n]) => '<option value="' + v + '">' + n + "</option>")
        .join("") +
      '</select></label><div class="actions"><button class="primary">Crea fotolibro ' +
      icon("arrow") +
      "</button></div></form>",
  );
  $("#create select[name=format]").value = "orizzontale";
  $("#create").onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    data.title = data.title.trim();
    if (!data.title) return;
    const button = e.target.querySelector("button");
    button.disabled = true;
    try {
      const r = await api("books", "POST", data);
      $("#modal").close();
      location.hash = "/libro/" + r.id;
    } finally {
      button.disabled = false;
    }
  };
}
async function home() {
  const token = ++loadToken;
  const books = await api("books");
  if (token !== loadToken) return;
  app.className = "home";
  app.innerHTML =
    '<div class="sectionhead"><h1>I miei fotolibri</h1><span class="count">' +
    books.length +
    '</span></div><div class="shelf">' +
    books
      .map(
        (book) =>
          '<a class="button bookcard" href="#/libro/' +
          book.id +
          '"><img loading="lazy" src="/api/books/' +
          book.id +
          "/cover?v=" +
          book.revision +
          '" alt=""><strong>' +
          esc(book.title) +
          "</strong><small>" +
          formatNames[book.format] +
          " · " +
          book.pages +
          " pagine</small></a>",
      )
      .join("") +
    '<button data-act="new" class="newcard"><span class="round">' +
    icon("plus") +
    "</span>Crea un fotolibro</button></div>";
  app.onclick = (e) => {
    const a = e.target.closest("[data-act]")?.dataset.act;
    if (a === "new") newBook();
  };
}
async function route() {
  try {
    await flush();
  } catch (e) {
    notice(e.message);
    if (b) window.history.replaceState(null, "", "#/libro/" + id);
    return;
  }
  const match = location.hash.match(/^#\/libro\/([\da-f-]{36})$/);
  if (!match) {
    b = null;
    id = "";
    await home();
    return;
  }
  const token = ++loadToken,
    data = await api("books/" + match[1]);
  if (token !== loadToken) return;
  id = match[1];
  b = data;
  spreadIndex = -1;
  selectedSide = null;
  selected = null;
  frameId = null;
  preview = false;
  undo = [];
  redo = [];
  conflict = false;
  draw();
  if (localStorage.getItem("folio-import-" + id))
    notice("Importazione in sospeso. Apri “Importa” per riprenderla.");
}
function navLabel(i) {
  return i < 0
    ? "Copertina · Pagina 1"
    : b.spreads[i].pages === 2
      ? "Pagine " + pageStart(i) + "–" + (pageStart(i) + 1)
      : "Pagina " + pageStart(i);
}
function photoUsage() {
  const pages = new Map();
  function record(photo, page) {
    if (!pages.has(photo)) pages.set(photo, new Set());
    pages.get(photo).add(page);
  }
  if (b.cover) record(b.cover, "Cop.");
  let first = 2;
  for (const spread of b.spreads) {
    for (const f of spread.frames) {
      for (let j = 0; j < spread.pages; j++) {
        if (
          (f.x + f.w * f.clip[0]) * spread.pages < j + 1 &&
          (f.x + f.w * f.clip[1]) * spread.pages > j
        )
          record(f.photo, first + j);
      }
    }
    first += spread.pages;
  }
  return pages;
}
function frameArea(format, margins, ratio) {
  const [pw, ph] = formats[format];
  let x = margins.left,
    y = margins.top,
    w = pw - x - margins.right,
    h = ph - y - margins.bottom;
  if (ratio !== "original") {
    const [rw, rh] = ratio.split(":").map(Number);
    const width = Math.min(w, (h * rw) / rh),
      height = (width * rh) / rw;
    x += (w - width) / 2;
    y += (h - height) / 2;
    w = width;
    h = height;
  }
  return { x: x / pw, y: y / ph, w: w / pw, h: h / ph };
}
function pageArea(side, pages) {
  const area = frameArea(b.format, b.margins, b.frameRatio);
  const left = (side + area.x) / pages,
    top = area.y,
    width = area.w / pages,
    height = area.h;
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}
function guide(side, pages) {
  if (
    preview ||
    (b.frameRatio === "original" && !Object.values(b.margins).some(Boolean))
  )
    return "";
  const a = pageArea(side, pages);
  return `<span aria-hidden="true" class="margin-guide" style="left:${a.left * 100}%;top:${a.top * 100}%;width:${a.width * 100}%;height:${a.height * 100}%"></span>`;
}
function sheet() {
  const [w, h] = formats[b.format],
    pages = spreadIndex < 0 ? 2 : spread().pages,
    ratio = (w * pages) / h;
  const width =
    "min(100%, " + Math.round((preview ? 585 : 410) * ratio) + "px)";
  let html =
    '<div class="spread" id="sheet" style="aspect-ratio:' +
    ratio +
    ";width:" +
    width +
    '">';
  if (spreadIndex < 0) {
    const base = "/api/" + path();
    const target =
      !preview && frameId === null && selectedSide !== null
        ? `<span class="page-target" style="left:${selectedSide * 50}%;width:50%"></span>`
        : "";
    const content = preview
      ? `<img class="coverimg" src="${base}/cover?v=${b.revision}" alt="Copertina">`
      : `<button class="page-surface" style="inset:0;width:100%" data-side="0" aria-label="Seleziona copertina"></button>` +
        (b.cover
          ? frameMarkup({
              ...b.coverCrop,
              id: "cover",
              photo: b.cover,
              clip: [0, 1],
            }) + '<span class="cover-shade"></span>'
          : "") +
        `<button class="cover-title" aria-pressed="${frameId === "title"}" data-act="selectTitle" aria-label="Stile del titolo: ${esc(b.title)}"><img alt="" src="${base}/cover-title?v=${b.revision}"></button>`;
    return (
      html +
      '<div class="cover-page">' +
      content +
      guide(0, 1) +
      "</div>" +
      (!preview
        ? '<button class="page-surface" style="left:50%;width:50%" data-side="1" aria-label="Pagina 1 bianca"></button>'
        : "") +
      '<div class="fold"></div>' +
      target +
      "</div>"
    );
  }
  if (!preview) {
    for (let side = 0; side < pages; side++) {
      const active = frameId === null && side === selectedSide;
      html += `<button class="page-surface" data-side="${side}" aria-label="Seleziona pagina ${pageStart(spreadIndex) + side}" aria-pressed="${active}" style="left:${(side * 100) / pages}%;width:${100 / pages}%"></button>`;
    }
  }
  html += spread().frames.map(frameMarkup).join("");
  for (let side = 0; side < pages; side++) html += guide(side, pages);
  if (!preview && !spread().frames.length)
    html +=
      '<div class="emptyspread">' + icon("photo") + "Aggiungi una foto</div>";
  if (pages === 2) html += '<div class="fold"></div>';
  if (!preview && frameId === null && selectedSide !== null) {
    html += `<span aria-hidden="true" class="page-target" style="left:${(selectedSide * 100) / pages}%;width:${100 / pages}%"></span>`;
  }
  return html + "</div>";
}
function frameMarkup(f) {
  const active = !preview && f.id === frameId;
  return (
    '<div data-frame="' +
    f.id +
    '" class="frame ' +
    (active ? "sel" : "") +
    '" style="left:' +
    f.x * 100 +
    "%;top:" +
    f.y * 100 +
    "%;width:" +
    f.w * 100 +
    "%;height:" +
    f.h * 100 +
    "%;clip-path:inset(0 " +
    (1 - f.clip[1]) * 100 +
    "% 0 " +
    f.clip[0] * 100 +
    '%)"><img src="' +
    img(f.photo, "preview") +
    '" alt="" style="object-position:' +
    f.fx * 100 +
    "% " +
    f.fy * 100 +
    '%">' +
    (active
      ? '<span class="handle" aria-label="Ridimensiona" style="right:' +
        Math.max(1 - f.clip[1], (f.x + f.w - 1) / f.w) * 100 +
        "%;bottom:" +
        Math.max(0, (f.y + f.h - 1) / f.h) * 100 +
        '%"></span>'
      : "") +
    "</div>"
  );
}

function tiles(usage) {
  const desk = b.mode === "desk";
  const width = Math.max(950, Math.ceil(Math.sqrt(b.photos.length)) * 155),
    height = Math.max(380, Math.ceil((b.photos.length * 17500) / width));
  const fresh = [],
    usedCards = [];
  for (const p of b.photos) {
    const used = usage.get(p.id);
    if (desk && used) continue;
    const style = desk
      ? `left:${p.x * (width - 115)}px;top:${p.y * (height - 105)}px;transform:rotate(${p.angle}deg)`
      : "";
    const card =
      '<button class="tile ' +
      (selected === p.id ? "chosen" : "") +
      '" data-photo="' +
      p.id +
      '" title="' +
      esc(p.name) +
      '" aria-label="' +
      esc(p.name) +
      '" style="' +
      style +
      '" draggable="false"><img loading="lazy" src="' +
      img(p.id) +
      '" alt=""><small>' +
      esc(used ? "P. " + [...used].join(", ") : p.name) +
      "</small></button>";
    (used ? usedCards : fresh).push(card);
  }
  const cards = fresh.join("");
  return desk
    ? '<div class="deskview"><div style="width:' +
        width * deskZoom +
        "px;height:" +
        height * deskZoom +
        'px"><div class="deskplane" data-width="' +
        width +
        '" data-height="' +
        height +
        '" style="width:' +
        width +
        "px;height:" +
        height +
        "px;transform:scale(" +
        deskZoom +
        ');transform-origin:top left">' +
        (cards ||
          '<small class="desk-empty">Tutte le foto del progetto sono già nel libro.</small>') +
        "</div></div></div>"
    : '<div class="film" data-strip="fresh">' +
        cards +
        "</div>" +
        (usedCards.length
          ? '<h4 class="used-heading">Già usate</h4><div class="film used-film" data-strip="used">' +
            usedCards.join("") +
            "</div>"
          : "");
}
function draw() {
  if (!b) return;
  const usage = photoUsage();
  const scrollDesk = $(".deskview"),
    scrollFilm = $(".film"),
    sc = $(".canvas-area");
  const offsets = [
    scrollDesk?.scrollLeft,
    scrollDesk?.scrollTop,
    scrollFilm?.scrollLeft,
    sc?.scrollLeft,
    sc?.scrollTop,
    $(".used-film")?.scrollLeft,
  ];
  const f = frame(),
    cover = spreadIndex < 0,
    p = b.photos.find((p) => p.id === selected);
  app.className = "editor" + (preview ? " preview" : "");
  app.innerHTML =
    '<div class="editorhead"><a class="button icon" href="#/" aria-label="I miei fotolibri">' +
    icon("back") +
    "</a><h1>" +
    esc(b.title) +
    "</h1><small>" +
    formatNames[b.format] +
    '</small><small class="end" id="saveStatus">' +
    (dirty ? "Salvataggio…" : "Salvato") +
    '</small></div><div class="toolbar">' +
    (!preview
      ? '<div class="row book-tools">' +
        btn("title", "Modifica titolo", "edit") +
        btn("format", "Modifica formato", "book") +
        btn("margins", "Margini foto", "width") +
        btn("undo", '<span class="mobilelabel">Annulla</span>', "undo") +
        btn("redo", '<span class="mobilelabel">Ripristina</span>', "redo") +
        "</div>"
      : "") +
    '<div class="row view-tools">' +
    btn(
      "preview",
      preview ? "Torna al progetto" : "Anteprima",
      preview ? "edit" : "eye",
    ) +
    btn("pdf", "PDF", "down", "primary") +
    '</div></div><div class="canvas-area">' +
    sheet() +
    imageTools(f, cover) +
    '</div><div class="navrow">' +
    btn("prev", "", "back", "icon") +
    "<strong>" +
    navLabel(spreadIndex) +
    "</strong>" +
    btn("next", "", "next", "icon") +
    btn("overview", "Panoramica", "grid") +
    (!preview
      ? btn("append", "Aggiungi pagina", "plus") +
        btn("deletePage", "Rimuovi pagina") +
        btn("pages", "Ordina pagine", "list")
      : "") +
    "</div>";
  if (!preview) {
    app.innerHTML +=
      '<section class="tray"><div class="traytop"><h3>Foto del progetto</h3><span class="count">' +
      b.photos.length +
      '</span><span class="end"></span>' +
      btn("gallery", "Galleria", "grid", b.mode === "gallery" ? "active" : "") +
      btn("desk", "Scrivania", "desk", b.mode === "desk" ? "active" : "") +
      btn("import", "Importa", "plus", "primary") +
      "</div>" +
      (!b.photos.length
        ? '<p class="muted">Importa le foto dalla libreria Immich o da un album per iniziare.</p>'
        : tiles(usage)) +
      (b.mode === "desk" && b.photos.length
        ? '<div class="deskbuttons">' +
          iconButton(
            "deskOut",
            "Riduci zoom scrivania",
            "minus",
            deskZoom <= 0.5,
          ) +
          '<output aria-label="Zoom scrivania">' +
          Math.round(deskZoom * 100) +
          "%</output>" +
          iconButton(
            "deskIn",
            "Aumenta zoom scrivania",
            "plus",
            deskZoom >= 2,
          ) +
          "</div>"
        : "") +
      (p && (b.mode !== "desk" || !usage.has(p.id))
        ? '<div class="tools"><small>' +
          esc(p.name) +
          "</small>" +
          (cover ? "" : btn("add", "Aggiungi alla pagina", "plus")) +
          btn("unselect", "Togli dal progetto") +
          "</div>"
        : "") +
      "</section>";
  }
  for (const [act, label, disabled] of [
    ["prev", "Precedente", spreadIndex < 0],
    ["next", "Successiva", spreadIndex === b.spreads.length - 1],
    ["undo", "Annulla", !undo.length],
    ["redo", "Ripristina", !redo.length],
  ]) {
    const el = app.querySelector('[data-act="' + act + '"]');
    if (el) {
      el.setAttribute("aria-label", label);
      el.disabled = disabled;
    }
  }
  const formatButton = app.querySelector('[data-act="format"]');
  if (formatButton && b.photos.length) {
    formatButton.disabled = true;
    formatButton.title =
      "Il formato è bloccato perché il libro contiene foto importate.";
  }
  const deleteButton = app.querySelector('[data-act="deletePage"]');
  if (deleteButton) {
    deleteButton.disabled =
      cover || frameId !== null || selectedSide === null || pageCount() === 1;
    deleteButton.title = !deleteButton.disabled
      ? "Rimuovi pagina " + (pageStart(spreadIndex) + selectedSide)
      : cover
        ? "La copertina fa parte del libro."
        : pageCount() === 1
          ? "Il libro deve contenere almeno una pagina."
          : "Seleziona la pagina da rimuovere.";
  }
  if ($(".deskview")) $(".deskview").scrollTo(offsets[0] || 0, offsets[1] || 0);
  if ($(".film")) $(".film").scrollLeft = offsets[2] || 0;
  if ($(".used-film")) $(".used-film").scrollLeft = offsets[5] || 0;
  $(".canvas-area").scrollTo(offsets[3] || 0, offsets[4] || 0);
  bind();
}
function iconButton(action, label, symbol, disabled = false, pressed = null) {
  return `<button class="icon" data-act="${action}" title="${label}" aria-label="${label}" ${disabled ? "disabled" : ""} ${pressed === null ? "" : 'aria-pressed="' + pressed + '"'}>${icon(symbol)}</button>`;
}
function imageTools(f, cover) {
  if (preview) return "";
  if (cover && frameId === "title") {
    const style = b.titleStyle;
    return (
      '<div class="photo-palette" role="toolbar" aria-label="Stile del titolo">' +
      ["left", "center", "right"]
        .map((key, i) =>
          iconButton(
            key,
            ["Allinea a sinistra", "Centra il titolo", "Allinea a destra"][i],
            key,
            false,
            style.align === key,
          ),
        )
        .join("") +
      iconButton(
        "biggerTitle",
        "Aumenta carattere",
        "plus",
        style.size >= 0.2,
      ) +
      iconButton(
        "smallerTitle",
        "Riduci carattere",
        "minus",
        style.size <= 0.03,
      ) +
      iconButton("titleFont", "Scegli carattere", "font") +
      "</div>"
    );
  }
  if (!f) return "";
  const commands =
    iconButton("larger", "Ingrandisci", "plus") +
    iconButton("smaller", "Riduci", "minus") +
    iconButton(
      "original",
      "Ripristina proporzioni originali",
      "ratio",
      f.locked,
    ) +
    iconButton("fitWidth", "Adatta alla larghezza di una pagina", "width") +
    iconButton("fitHeight", "Adatta all’altezza di una pagina", "height") +
    iconButton(
      "lock",
      f.locked ? "Sblocca proporzioni" : "Blocca proporzioni",
      f.locked ? "lock" : "unlock",
      false,
      !!f.locked,
    ) +
    (cover
      ? iconButton("clearCover", "Rimuovi foto dalla copertina", "trash")
      : iconButton("front", "Porta davanti", "layer") +
        iconButton("remove", "Rimuovi dalla pagina", "trash"));
  const [pw, ph] = formats[b.format];
  const quality = cover
    ? resolution(b.cover, pw * f.w, ph * f.h)
    : resolution(f.photo, pw * spread().pages * f.w, ph * f.h);
  return (
    '<div class="photo-palette" role="toolbar" aria-label="Strumenti foto">' +
    commands +
    "</div>" +
    quality
  );
}
function resolution(photo, w, h) {
  const p = b.photos.find((p) => p.id === photo);
  if (!p?.width) return "";
  const dpi = Math.floor(Math.min(p.width / w, p.height / h) * 25.4);
  return dpi < 150
    ? '<small class="quality">Risoluzione di stampa bassa · ' +
        dpi +
        " dpi</small>"
    : "";
}
async function add(
  photo,
  x = (spreadIndex >= 0 ? (selectedSide ?? 0) / spread().pages : 0) + 0.06,
  y = 0.1,
) {
  if (!photo) return;
  const cover = spreadIndex < 0,
    project = b,
    sheet = spread();
  if (cover && x >= 0.5) {
    notice("La pagina 1 rimane bianca.");
    return;
  }
  if (
    cover &&
    b.cover &&
    b.cover !== photo &&
    !confirm("Sostituire la foto di copertina?")
  )
    return;
  const p = b.photos.find((p) => p.id === photo);
  let ratio = p.width / p.height;
  if (!Number.isFinite(ratio) || ratio <= 0) {
    const source = new Image();
    source.src = img(photo, "preview");
    await source.decode();
    if (
      b !== project ||
      spread() !== sheet ||
      !b.photos.some((p) => p.id === photo)
    )
      return;
    ratio = source.naturalWidth / source.naturalHeight;
  }
  const [pw, ph] = formats[b.format],
    pages = cover ? 1 : sheet.pages;
  const side = cover ? 0 : clamp(Math.floor(x * pages), 0, pages - 1);
  const a = pageArea(side, pages);
  const width = Math.min(
    0.8,
    a.width * pages,
    (Math.min(0.8, a.height) * ratio * ph) / pw,
  );
  const w = width / pages,
    h = (width * pw) / (ratio * ph);
  const bounds = {
    x:
      b.margins.left || b.margins.right
        ? clamp(cover ? x * 2 : x, a.left, a.right - w)
        : clamp(cover ? x * 2 : x, 0, 1 - w),
    y: clamp(y, a.top, a.bottom - h),
    w,
    h,
    fx: 0.5,
    fy: 0.5,
    locked: false,
  };
  if (b.frameRatio !== "original") {
    Object.assign(bounds, { x: a.left, y: a.top, w: a.width, h: a.height });
  }
  edit(() => {
    selectedSide = side;
    if (cover) {
      frameId = "cover";
      b.cover = photo;
      b.coverCrop = bounds;
    } else {
      frameId = uid();
      sheet.frames.push({ ...bounds, id: frameId, photo, clip: [0, 1] });
    }
  });
}
async function refreshCover() {
  await flush();
  if (spreadIndex < 0 && $(".cover-title img"))
    $(".cover-title img").src =
      "/api/" + path() + "/cover-title?v=" + b.revision;
  if (spreadIndex < 0 && $(".coverimg"))
    $(".coverimg").src = "/api/" + path() + "/cover?v=" + b.revision;
}
function go(i, side = null) {
  selectedSide = side;
  spreadIndex = clamp(i, -1, b.spreads.length - 1);
  frameId = null;
  draw();
  if (spreadIndex < 0) refreshCover();
}
function changeHistory(source, dest) {
  if (!source.length) return;
  const rev = b.revision;
  dest.push(JSON.stringify(b));
  b = JSON.parse(source.pop());
  b.revision = rev;
  selectedSide = null;
  spreadIndex = clamp(spreadIndex, -1, b.spreads.length - 1);
  frameId = null;
  touch();
  draw();
  if (spreadIndex < 0) refreshCover();
}
function changeTitleStyle(key, value) {
  edit(() => {
    b.titleStyle[key] = value;
  });
  refreshCover();
}
function editMargins() {
  const labels = {
    top: "Superiore",
    bottom: "Inferiore",
    left: "Sinistro",
    right: "Destro",
  };
  const draft = { ...b.margins };
  let ratio = b.frameRatio;
  const [pw, ph] = formats[b.format];
  const fields = Object.entries(labels)
    .map(
      ([key, label]) =>
        `<label class="field">${label} (mm)<input type="number" min="0" max="100" step="any" name="${key}" value="${draft[key]}" required></label>`,
    )
    .join("");
  const edges = Object.keys(labels)
    .map((key) => `<span class="margin-edge" data-edge="${key}"></span>`)
    .join("");
  const ratios = ["original", "3:2", "4:3", "1:1", "16:9", "2:3", "3:4", "9:16"]
    .map(
      (key) =>
        `<button type="button" data-ratio="${key}">${key === "original" ? "Originali" : key}</button>`,
    )
    .join("");
  const sample =
    frameId === "cover"
      ? b.cover
      : (frame()?.photo ?? selected ?? b.cover ?? b.photos[0]?.id);
  const image = sample
    ? `<img alt="" draggable="false" src="${img(sample, "preview")}">`
    : "";
  app.onclick = null;
  app.innerHTML = `<h1>Margini foto</h1><form id="marginForm"><div class="margin-layout"><div class="margin-stage"><div id="marginPage" style="aspect-ratio:${pw}/${ph};max-width:${(480 * pw) / ph}px">
    <div id="sampleFrame">${image}</div><div id="marginBounds">${edges}</div></div></div>
    <aside><fieldset><legend>Proporzioni della cornice</legend><div class="ratio-buttons">${ratios}</div></fieldset>
    <fieldset><legend>Margini della pagina</legend><div class="margin-fields">${fields}</div></fieldset>
    <p>Trascina i bordi tratteggiati per regolare i margini. La cornice standard si centra nello spazio disponibile e si applica alle nuove foto.</p>
    <div class="row"><button class="primary">Salva</button><button type="button" id="cancelMargins">Annulla</button></div></aside></div></form>`;
  const form = $("#marginForm"),
    page = $("#marginPage");
  function paint() {
    const a = frameArea(b.format, draft, ratio);
    Object.assign($("#sampleFrame").style, {
      left: a.x * 100 + "%",
      top: a.y * 100 + "%",
      width: a.w * 100 + "%",
      height: a.h * 100 + "%",
    });
    const sampleImage = $("#sampleFrame img");
    if (sampleImage)
      sampleImage.style.objectFit = ratio === "original" ? "contain" : "cover";
    $("#marginBounds").style.inset =
      `${(draft.top / ph) * 100}% ${(draft.right / pw) * 100}% ${(draft.bottom / ph) * 100}% ${(draft.left / pw) * 100}%`;
    form
      .querySelectorAll("[data-ratio]")
      .forEach((el) =>
        el.setAttribute("aria-pressed", el.dataset.ratio === ratio),
      );
  }
  form.oninput = (e) => {
    if (e.target.validity.valid) {
      draft[e.target.name] = e.target.valueAsNumber;
      paint();
    }
  };
  form.querySelectorAll("[data-ratio]").forEach(
    (el) =>
      (el.onclick = () => {
        ratio = el.dataset.ratio;
        paint();
      }),
  );
  form.querySelectorAll("[data-edge]").forEach(
    (el) =>
      (el.onpointerdown = (e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        const key = el.dataset.edge,
          start = draft[key],
          rect = page.getBoundingClientRect();
        pointerGesture(
          e,
          el,
          (dx, dy) => {
            const delta = {
              left: (dx * pw) / rect.width,
              right: (-dx * pw) / rect.width,
              top: (dy * ph) / rect.height,
              bottom: (-dy * ph) / rect.height,
            }[key];
            draft[key] = clamp(Math.round((start + delta) * 10) / 10, 0, 100);
            form.elements[key].value = draft[key];
            paint();
          },
          () => {},
        );
      }),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    edit(() => {
      b.margins = draft;
      b.frameRatio = ratio;
    });
  };
  $("#cancelMargins").onclick = draw;
  paint();
  form.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
}
document.addEventListener("keydown", (event) => {
  if (
    !b ||
    !$("#sheet") ||
    document.querySelector("dialog[open]") ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.target.closest?.("input,textarea,select,[contenteditable=true]")
  )
    return;
  const delta =
    event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!delta) return;
  event.preventDefault();
  const next = spreadIndex + delta;
  if (next >= -1 && next < b.spreads.length) go(next);
});
const actions = {
  margins: editMargins,
  selectTitle: () => {
    frameId = "title";
    selectedSide = null;
    draw();
  },
  left: () => changeTitleStyle("align", "left"),
  center: () => changeTitleStyle("align", "center"),
  right: () => changeTitleStyle("align", "right"),
  biggerTitle: () =>
    changeTitleStyle("size", Math.min(0.2, b.titleStyle.size + 0.01)),
  smallerTitle: () =>
    changeTitleStyle("size", Math.max(0.03, b.titleStyle.size - 0.01)),
  titleFont: () => {
    const options = Object.entries({
      serif: "DejaVu Serif",
      sans: "DejaVu Sans",
      mono: "DejaVu Sans Mono",
    })
      .map(
        ([v, n]) =>
          `<option value="${v}" ${b.titleStyle.font === v ? "selected" : ""}>${n}</option>`,
      )
      .join("");
    dialog(
      "Carattere del titolo",
      `<form id="fontForm"><label class="field">Carattere<select name="font">${options}</select></label><button class="primary">Applica</button></form>`,
    );
    $("#fontForm").onsubmit = (e) => {
      e.preventDefault();
      changeTitleStyle("font", new FormData(e.target).get("font"));
      $("#modal").close();
    };
  },
  gallery: () => edit(() => (b.mode = "gallery")),
  desk: () => edit(() => (b.mode = "desk")),
  prev: () => go(spreadIndex - 1),
  next: () => go(spreadIndex + 1),
  overview: openOverview,
  append: () => appendPages(1),
  deletePage: () => {
    if (spreadIndex >= 0 && frameId === null && selectedSide !== null)
      deleteLeaf(pageStart(spreadIndex) - 2 + selectedSide);
  },
  format: () => {
    if (b.photos.length) return;
    const options = Object.entries(formatNames)
      .map(
        ([v, n]) =>
          '<option value="' +
          v +
          '"' +
          (v === b.format ? " selected" : "") +
          ">" +
          n +
          "</option>",
      )
      .join("");
    dialog(
      "Modifica formato",
      '<form id="formatForm"><label class="field">Formato pagina<select name="format">' +
        options +
        '</select></label><button class="primary">Salva formato</button></form>',
    );
    $("#formatForm").onsubmit = (e) => {
      e.preventDefault();
      edit(() => (b.format = new FormData(e.target).get("format")));
      $("#modal").close();
      if (spreadIndex < 0) refreshCover();
    };
  },
  preview: async () => {
    await flush();
    preview = !preview;
    frameId = null;
    draw();
  },
  pdf: async () => {
    await flush();
    const a = document.createElement("a");
    a.href = "/api/" + path() + "/pdf";
    a.download = b.title + ".pdf";
    a.click();
  },
  pages: pageManager,
  import: async () => {
    await flush();
    const importingId = id;
    openPicker(id, async (photos) => {
      if (id !== importingId)
        throw Error("Riapri il libro per riprendere la copia.");
      const known = new Set(b.photos.map((p) => p.id));
      const fresh = photos.filter((p) => !known.has(p.id));
      if (fresh.length) {
        edit(() =>
          b.photos.push(
            ...fresh.map((p) => ({
              ...p,
              x: Math.random(),
              y: Math.random(),
              angle: Math.random() * 12 - 6,
            })),
          ),
        );
        await flush();
      }
    });
  },
  add: () => add(selected),
  deskIn: () => {
    deskZoom = clamp(deskZoom + 0.25, 0.5, 2);
    draw();
  },
  deskOut: () => {
    deskZoom = clamp(deskZoom - 0.25, 0.5, 2);
    draw();
  },
  unselect: () => {
    if (
      !confirm("Togliere la foto dal progetto e dalle pagine in cui compare?")
    )
      return;
    edit(() => {
      b.photos = b.photos.filter((p) => p.id !== selected);
      for (const s of b.spreads)
        s.frames = s.frames.filter((f) => f.photo !== selected);
      if (b.cover === selected) b.cover = null;
      selected = null;
      frameId = null;
    });
    if (spreadIndex < 0) refreshCover();
  },
  undo: () => changeHistory(undo, redo),
  redo: () => changeHistory(redo, undo),
  title: () => {
    dialog(
      "Titolo in copertina",
      '<form id="rename"><label class="field">Titolo<input name="title" maxlength="100" required value="' +
        esc(b.title) +
        '"></label><button class="primary">Salva titolo</button></form>',
    );
    $("#rename").onsubmit = (e) => {
      e.preventDefault();
      const title = new FormData(e.target).get("title").trim();
      if (!title) return;
      edit(() => (b.title = title));
      $("#modal").close();
      refreshCover();
    };
  },
  clearCover: () => {
    if (!confirm("Rimuovere la foto dalla copertina?")) return;
    edit(() => {
      b.cover = null;
      frameId = null;
    });
    refreshCover();
  },
  front: () =>
    edit(() => {
      const s = spread(),
        f = frame();
      s.frames.splice(s.frames.indexOf(f), 1);
      s.frames.push(f);
    }),
  remove: () => {
    if (
      !frame() ||
      !confirm(
        "Rimuovere la foto dall’impaginazione? La foto resterà nel progetto.",
      )
    )
      return;
    edit(() => {
      spread().frames = spread().frames.filter((f) => f.id !== frameId);
      frameId = null;
    });
  },
  smaller: () => sizeFrame("smaller"),
  larger: () => sizeFrame("larger"),
  original: () => sizeFrame("original"),
  fitWidth: () => sizeFrame("width"),
  fitHeight: () => sizeFrame("height"),
  lock: () =>
    edit(() => {
      const f = frame();
      f.locked = !f.locked;
    }),
};
function fitPosition(value, extent) {
  return clamp(value, Math.min(0, 1 - extent), Math.max(0, 1 - extent));
}
function sizeFrame(mode) {
  const f = frame();
  if (!f || (f.locked && mode === "original")) return;
  const bounds = f.clip ?? [0, 1];
  const pages = spreadIndex < 0 ? 1 : spread().pages,
    visible = bounds[1] - bounds[0];
  const oldWidth = f.w * visible,
    left = f.x + f.w * bounds[0];
  const side = clamp(
    selectedSide ?? Math.floor((left + oldWidth / 2) * pages),
    0,
    pages - 1,
  );
  const a = pageArea(side, pages);
  let w = f.w,
    h = f.h,
    clip = bounds;
  if (mode === "original") {
    const photo = b.photos.find(
      (p) => p.id === (spreadIndex < 0 ? b.cover : f.photo),
    );
    const image = document.querySelector('[data-frame="' + frameId + '"] img');
    const ratio =
      photo.width && photo.height
        ? photo.width / photo.height
        : image.naturalWidth / image.naturalHeight;
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    const [pw, ph] = formats[b.format];
    w = oldWidth;
    h = (w * pw * pages) / (ph * ratio);
    clip = [0, 1];
  } else {
    const scale =
      mode === "width"
        ? a.width / oldWidth
        : mode === "height"
          ? a.height / h
          : mode === "larger"
            ? 1.16
            : 0.86;
    w *= scale;
    h *= scale;
  }
  const visibleWidth = w * (clip[1] - clip[0]);
  edit(() =>
    Object.assign(f, {
      w,
      h,
      clip,
      x:
        (mode === "width"
          ? side === 0
            ? a.left
            : a.right - visibleWidth
          : fitPosition(left, visibleWidth)) -
        w * clip[0],
      y: mode === "width" || mode === "height" ? a.top : fitPosition(f.y, h),
    }),
  );
}
// A drag may suppress the browser's next synthetic click on a touch screen.
let buttonTap = null;
app.addEventListener(
  "touchstart",
  (event) => {
    const button = event.target.closest("button[data-act]");
    const point = event.touches[0];
    buttonTap =
      button && event.touches.length === 1
        ? { button, x: point.clientX, y: point.clientY }
        : null;
  },
  { passive: true },
);
app.addEventListener("touchcancel", () => {
  buttonTap = null;
});
app.addEventListener(
  "touchend",
  (event) => {
    const tap = buttonTap;
    buttonTap = null;
    if (!tap || !event.cancelable || event.touches.length) return;
    const point = event.changedTouches[0];
    if (Math.hypot(point.clientX - tap.x, point.clientY - tap.y) > 8) return;
    if (
      !tap.button.contains(
        document.elementFromPoint(point.clientX, point.clientY),
      )
    )
      return;
    event.preventDefault();
    tap.button.click();
  },
  { passive: false },
);

function bind() {
  app.onclick = (e) => {
    const a = e.target.closest("[data-act]");
    if (a) {
      actions[a.dataset.act]?.();
      return;
    }
    const p = e.target.closest("[data-photo]");
    if (p) {
      selected = p.dataset.photo;
      draw();
      return;
    }
    if (
      !preview &&
      e.target.closest("#sheet") &&
      !e.target.closest("[data-frame]")
    ) {
      frameId = null;
      const surface = e.target.closest("[data-side]");
      selectedSide = surface ? Number(surface.dataset.side) : null;
      draw();
      if (surface && e.detail === 0)
        app
          .querySelector('[data-side="' + selectedSide + '"]')
          .focus({ preventScroll: true });
    }
  };
  const sheetEl = $("#sheet");
  if (preview) return;
  app.querySelectorAll(".tile").forEach((el) => {
    el.onpointerdown = (e) =>
      b.mode === "desk" ? deskDrag(e, el) : galleryDrag(e, el);
  });
  sheetEl
    .querySelectorAll(".frame")
    .forEach((el) => (el.onpointerdown = (e) => frameDrag(e, el)));
}
function galleryDrag(e, tile) {
  if (e.button !== 0) return;
  const source = tile.dataset.photo,
    strip = tile.closest(".film");
  let ghost = null,
    marker = null,
    raf = 0,
    x = e.clientX,
    y = e.clientY;
  function slotAtPointer() {
    const over = document.elementFromPoint(x, y);
    if (!over || !strip.contains(over)) return null;
    const siblings = [...strip.querySelectorAll(".tile")].filter(
      (t) => t !== tile,
    );
    if (!siblings.length) return null;
    const before = siblings.find((t) => {
      const r = t.getBoundingClientRect();
      return x < r.left + r.width / 2;
    });
    const target = before || siblings.at(-1),
      r = target.getBoundingClientRect();
    return {
      before: !!before,
      target,
      edge: before ? r.left - 3 : r.right + 3,
      top: r.top,
      height: r.height,
    };
  }
  function tick() {
    const rect = strip.getBoundingClientRect();
    if (
      y >= rect.top &&
      y <= rect.bottom &&
      x >= rect.left &&
      x <= rect.right
    ) {
      if (x < rect.left + 24) strip.scrollLeft -= 8;
      if (x > rect.right - 24) strip.scrollLeft += 8;
    }
    if (y < 45) window.scrollBy(0, -10);
    if (y > innerHeight - 45) window.scrollBy(0, 10);
    const slot = slotAtPointer();
    marker.hidden = !slot;
    if (slot)
      Object.assign(marker.style, {
        left: slot.edge + "px",
        top: slot.top + "px",
        height: slot.height + "px",
      });
    raf = requestAnimationFrame(tick);
  }
  pointerGesture(
    e,
    tile,
    (dx, dy) => {
      if (!ghost && Math.hypot(dx, dy) < 5) return;
      x = e.clientX + dx;
      y = e.clientY + dy;
      if (!ghost) {
        ghost = document.createElement("img");
        ghost.className = "drag-photo";
        ghost.src = img(source);
        marker = document.createElement("span");
        marker.className = "insertion-marker";
        document.body.append(ghost, marker);
        tile.classList.add("drag-source");
        tick();
      }
      ghost.style.transform = `translate(${x + 12}px,${y + 10}px)`;
    },
    (ev) => {
      if (!ghost) return;
      x = ev.clientX;
      y = ev.clientY;
      cancelAnimationFrame(raf);
      const slot = slotAtPointer(),
        onSheet = document.elementFromPoint(x, y)?.closest("#sheet");
      ghost.remove();
      marker.remove();
      tile.classList.remove("drag-source");
      if (ev.type === "pointercancel") return;
      if (onSheet) {
        const r = onSheet.getBoundingClientRect();
        selected = null;
        add(source, (x - r.left) / r.width, (y - r.top) / r.height);
      } else if (slot) {
        edit(() => {
          const from = b.photos.findIndex((p) => p.id === source);
          const [photo] = b.photos.splice(from, 1);
          const target = b.photos.findIndex(
            (p) => p.id === slot.target.dataset.photo,
          );
          b.photos.splice(target + (slot.before ? 0 : 1), 0, photo);
        });
      } else draw();
    },
  );
}

function pointerGesture(e, el, move, end) {
  el.setPointerCapture(e.pointerId);
  const finish = (ev) => {
    el.onpointermove = null;
    el.onpointerup = null;
    el.onpointercancel = null;
    end(ev);
  };
  el.onpointermove = (ev) =>
    move(ev.clientX - e.clientX, ev.clientY - e.clientY);
  el.onpointerup = finish;
  el.onpointercancel = finish;
}
function frameDrag(e, el) {
  if (e.button !== 0) return;
  e.preventDefault();
  frameId = el.dataset.frame;
  const f = frame(),
    start = { ...f },
    clip = f.clip ?? [0, 1],
    r = (el.closest(".cover-page") || $("#sheet")).getBoundingClientRect(),
    resizing = e.target.classList.contains("handle");
  const pages = spreadIndex < 0 ? 1 : spread().pages;
  const pointerSide = (x) =>
    clamp(Math.floor(((x - r.left) / r.width) * pages), 0, pages - 1);
  selectedSide = pointerSide(e.clientX);
  const hasGuides =
    b.frameRatio !== "original" || Object.values(b.margins).some(Boolean);
  function snap(start, end, near, far, tolerance) {
    const d1 = near - start,
      d2 = far - end;
    const delta = Math.abs(d1) < Math.abs(d2) ? d1 : d2;
    return Math.abs(delta) <= tolerance ? delta : 0;
  }
  let moved = false;
  el.classList.add("sel");
  pointerGesture(
    e,
    el,
    (dx, dy) => {
      if (!moved && Math.abs(dx) + Math.abs(dy) < 2) return;
      if (!moved) {
        history();
        moved = true;
      }
      selectedSide = pointerSide(e.clientX + dx);
      if (resizing) {
        if (f.locked) {
          const width = start.w * r.width * clip[1],
            height = start.h * r.height;
          const scale = Math.max(
            0.025 / start.w,
            0.025 / start.h,
            1 + (dx * width + dy * height) / (width * width + height * height),
          );
          f.w = start.w * scale;
          f.h = start.h * scale;
        } else {
          f.w = Math.max(0.025, start.w + dx / (r.width * clip[1]));
          f.h = Math.max(0.025, start.h + dy / r.height);
        }
      } else {
        f.x =
          fitPosition(
            start.x + dx / r.width + f.w * clip[0],
            f.w * (clip[1] - clip[0]),
          ) -
          f.w * clip[0];
        f.y = fitPosition(start.y + dy / r.height, f.h);
        if (hasGuides) {
          const a = pageArea(selectedSide, pages);
          f.x += snap(
            f.x + f.w * clip[0],
            f.x + f.w * clip[1],
            a.left,
            a.right,
            6 / r.width,
          );
          f.y += snap(f.y, f.y + f.h, a.top, a.bottom, 6 / r.height);
        }
      }
      Object.assign(el.style, {
        left: f.x * 100 + "%",
        top: f.y * 100 + "%",
        width: f.w * 100 + "%",
        height: f.h * 100 + "%",
      });
    },
    () => {
      if (moved) touch();
      draw();
    },
  );
}
function deskDrag(e, tile) {
  if (e.button !== 0 || !e.isPrimary) return;
  e.preventDefault();
  const plane = $(".deskplane"),
    table = $(".deskview");
  const width = Number(plane.dataset.width) - 115,
    height = Number(plane.dataset.height) - 105;
  const photo = b.photos.find((p) => p.id === tile.dataset.photo);
  const start = plane.getBoundingClientRect();
  const offsetX = e.clientX - start.left - photo.x * width * deskZoom;
  const offsetY = e.clientY - start.top - photo.y * height * deskZoom;
  let x = e.clientX,
    y = e.clientY,
    ghost = null,
    raf = 0,
    posX = photo.x,
    posY = photo.y;
  function paint() {
    const rect = table.getBoundingClientRect();
    const inside =
      x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    ghost.hidden = inside;
    if (inside) {
      if (x < rect.left + 22) table.scrollLeft -= 7;
      if (x > rect.right - 22) table.scrollLeft += 7;
      if (y < rect.top + 16) table.scrollTop -= 6;
      if (y > rect.bottom - 16) table.scrollTop += 6;
      const r = plane.getBoundingClientRect();
      posX = clamp((x - r.left - offsetX) / (deskZoom * width));
      posY = clamp((y - r.top - offsetY) / (deskZoom * height));
      tile.style.left = posX * width + "px";
      tile.style.top = posY * height + "px";
    } else {
      ghost.style.transform = `translate(${x + 12}px,${y + 10}px)`;
    }
    if (y < 45) window.scrollBy(0, -10);
    if (y > innerHeight - 45) window.scrollBy(0, 10);
    raf = requestAnimationFrame(paint);
  }
  pointerGesture(
    e,
    tile,
    (dx, dy) => {
      if (!ghost && Math.hypot(dx, dy) < 4) return;
      x = e.clientX + dx;
      y = e.clientY + dy;
      if (!ghost) {
        ghost = document.createElement("img");
        ghost.src = img(photo.id);
        ghost.className = "drag-photo";
        document.body.append(ghost);
        paint();
      }
    },
    (ev) => {
      selected = photo.id;
      if (!ghost) {
        draw();
        return;
      }
      cancelAnimationFrame(raf);
      ghost.remove();
      const target = document.elementFromPoint(ev.clientX, ev.clientY);
      const sheet = target?.closest("#sheet");
      if (ev.type === "pointerup" && sheet) {
        selected = null;
        const r = sheet.getBoundingClientRect();
        add(
          photo.id,
          (ev.clientX - r.left) / r.width,
          (ev.clientY - r.top) / r.height,
        );
      } else if (ev.type === "pointerup" && target?.closest(".deskview")) {
        const r = plane.getBoundingClientRect();
        edit(() => {
          photo.x = clamp((ev.clientX - r.left - offsetX) / (deskZoom * width));
          photo.y = clamp((ev.clientY - r.top - offsetY) / (deskZoom * height));
        });
      } else draw();
    },
  );
}
function leaves() {
  return b.spreads.flatMap((s) =>
    Array.from({ length: s.pages }, (_, side) => ({ s, side })),
  );
}
function repack(pages) {
  const next = [];
  for (let i = 0; i < pages.length; i += 2) {
    const pair = pages.slice(i, i + 2),
      first = pair[0],
      count = pair.length;
    // Keep an intact spread and all its placements, including ones across the fold.
    if (
      first?.side === 0 &&
      first.s.pages === count &&
      (count === 1 || (pair[1]?.s === first.s && pair[1].side === 1))
    ) {
      next.push(first.s);
      continue;
    }
    const frames = [];
    pair.forEach((leaf, j) => {
      if (!leaf) return;
      for (const f of leaf.s.frames) {
        const x = f.x * leaf.s.pages - leaf.side,
          w = f.w * leaf.s.pages;
        const lo = Math.max(f.clip[0], -x / w),
          hi = Math.min(f.clip[1], (1 - x) / w);
        if (hi > lo)
          frames.push({
            ...f,
            id: uid(),
            x: (x + j) / count,
            w: w / count,
            clip: [lo, hi],
          });
      }
    });
    next.push({ pages: count, frames });
  }
  b.spreads = next;
  selectedSide = null;
  spreadIndex = clamp(spreadIndex, 0, b.spreads.length - 1);
  frameId = null;
}
function thumbPhotos(s, scale = 1, offset = 0) {
  return s.frames
    .map(
      (f) =>
        '<img loading="lazy" alt="" src="' +
        img(f.photo) +
        '" style="position:absolute;object-fit:cover;left:' +
        (f.x * scale - offset) * 100 +
        "%;top:" +
        f.y * 100 +
        "%;width:" +
        f.w * scale * 100 +
        "%;height:" +
        f.h * 100 +
        "%;object-position:" +
        f.fx * 100 +
        "% " +
        f.fy * 100 +
        "%;clip-path:inset(0 " +
        (1 - f.clip[1]) * 100 +
        "% 0 " +
        f.clip[0] * 100 +
        '%)">',
    )
    .join("");
}
function pageThumb(i) {
  const s = b.spreads[Math.floor(i / 2)],
    leaf = i % 2,
    [w, h] = formats[b.format];
  const pictures = thumbPhotos(s, s.pages, leaf);
  return (
    '<span class="pagechip" aria-hidden="true" style="aspect-ratio:' +
    w +
    "/" +
    h +
    '">' +
    pictures +
    "</span>"
  );
}
function pageCount() {
  return b.spreads.reduce((total, spread) => total + spread.pages, 0);
}
function appendPages(count) {
  edit(() => {
    if (b.spreads.at(-1).pages === 2) {
      b.spreads.push({ pages: count, frames: [] });
    } else {
      const all = leaves();
      for (let i = 0; i < count; i++) all.push(null);
      repack(all);
    }
    spreadIndex = b.spreads.length - 1;
    selectedSide = spread().pages - 1;
    frameId = null;
  });
}
function deleteLeaf(index) {
  const count = pageCount();
  if (count < 2 || index < 0 || index >= count) return;
  if (
    !confirm(
      `Eliminare la pagina ${index + 2} e la sua impaginazione? Le foto resteranno nel progetto.`,
    )
  )
    return;
  edit(() => {
    const all = leaves();
    all.splice(index, 1);
    repack(all);
    const next = Math.min(index, all.length - 1);
    spreadIndex = Math.floor(next / 2);
    selectedSide = next % 2;
  });
}
async function openOverview() {
  await flush();
  const [w, h] = formats[b.format];
  function thumbnail(first, count, label, content) {
    const targets = Array.from({ length: count }, (_, j) => {
      const index = first + j;
      const name = index === 0 ? "Copertina" : "Pagina " + index;
      return `<button data-leaf="${index}" aria-label="${name}" title="${name}"></button>`;
    }).join("");
    return `<figure class="overview-pair" style="--pages:${count}">
      <div class="overview-paper" style="aspect-ratio:${w * count}/${h}">${content}<div class="overview-targets">${targets}</div></div>
      <figcaption>${label}</figcaption></figure>`;
  }
  const cover = thumbnail(
    0,
    2,
    navLabel(-1),
    `<img class="overview-cover" src="/api/${path()}/cover?v=${b.revision}" alt="">`,
  );
  const groups = b.spreads.map((s, k) =>
    thumbnail(pageStart(k), s.pages, navLabel(k), thumbPhotos(s)),
  );
  dialog(
    "Panoramica del libro",
    '<div class="overview-grid">' + cover + groups.join("") + "</div>",
  );
  $("#modalContent").onclick = (e) => {
    const tile = e.target.closest("[data-leaf]");
    if (!tile) return;
    const leaf = Number(tile.dataset.leaf);
    preview = false;
    $("#modal").close();
    go(leaf < 2 ? -1 : Math.floor((leaf - 2) / 2), leaf % 2);
  };
}
function pageManager() {
  const n = pageCount();
  dialog(
    "Pagine del libro",
    '<div class="row">' +
      btn("append", "Aggiungi pagina", "plus") +
      btn("pair", "Aggiungi doppia pagina", "plus") +
      '</div><ol class="pagelist">' +
      Array.from(
        { length: n },
        (_, i) =>
          '<li data-index="' +
          i +
          '">' +
          pageThumb(i) +
          btn("jump", "Pagina " + (i + 2), "", "plain") +
          '<span class="end"></span><button data-act="up" aria-label="Sposta prima" ' +
          (i === 0 ? "disabled" : "") +
          '>↑</button><button data-act="dn" aria-label="Sposta dopo" ' +
          (i === n - 1 ? "disabled" : "") +
          '>↓</button><button data-act="del" ' +
          (n === 1 ? "disabled" : "") +
          ">Elimina</button></li>",
      ).join("") +
      "</ol>",
  );
  $("#modalContent").onclick = (e) => {
    const action = e.target.closest("[data-act]")?.dataset.act;
    if (!action) return;
    const i = Number(e.target.closest("li")?.dataset.index);
    if (action === "jump") {
      go(Math.floor(i / 2), i % 2);
      $("#modal").close();
      return;
    }
    if (action === "append" || action === "pair")
      appendPages(action === "pair" ? 2 : 1);
    else if (action === "del") deleteLeaf(i);
    else if (action === "up" || action === "dn")
      edit(() => {
        const all = leaves();
        const j = i + (action === "up" ? -1 : 1);
        [all[i], all[j]] = [all[j], all[i]];
        repack(all);
      });
    pageManager();
  };
}
$("#modal").addEventListener("close", () => {
  $("#modalContent").onclick = null;
});
window.addEventListener("hashchange", () =>
  route().catch((e) => notice(e.message)),
);
route().catch((e) => {
  app.textContent = e.message;
});
