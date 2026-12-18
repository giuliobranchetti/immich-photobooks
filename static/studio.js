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
  spreadIndex = 0,
  selected = null,
  frameId = null,
  preview = false,
  zoom = 1,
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
  1 + b.spreads.slice(0, i).reduce((a, s) => a + s.pages, 0);
const frame = () => spread()?.frames.find((f) => f.id === frameId);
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
      if (!b) await home();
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
  const [books, cfg] = await Promise.all([api("books"), api("settings")]);
  if (token !== loadToken) return;
  app.className = "home";
  app.innerHTML =
    '<section class="hero"><div class="hero-copy"><h1>Studio fotolibri</h1><p>Scegli le foto, componi le pagine e crea il tuo libro da stampare.</p>' +
    btn("new", "Nuovo fotolibro", "plus", "primary") +
    '</div><div class="art" aria-hidden="true"><div class="underbook"></div><div class="still"><img src="/paesaggio.webp" alt=""></div></div></section><div class="sectionhead"><h2>I miei fotolibri</h2><span class="count">' +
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
    '</span>Crea un fotolibro</button></div><div class="libraryline"><span class="dot ' +
    (cfg.configured ? "on" : "") +
    '"></span>Immich ' +
    (cfg.configured ? "configurato" : "da collegare") +
    btn(
      "settings",
      cfg.configured ? "Configurazione" : "Collega Immich",
      "arrow",
      "plain",
    ) +
    "</div>";
  app.onclick = (e) => {
    const a = e.target.closest("[data-act]")?.dataset.act;
    if (a === "new") newBook();
    if (a === "settings") $("#settings").click();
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
  spreadIndex = 0;
  selected = null;
  frameId = null;
  preview = false;
  zoom = 1;
  undo = [];
  redo = [];
  conflict = false;
  draw();
  if (localStorage.getItem("folio-import-" + id))
    notice("Importazione in sospeso. Apri “Importa foto” per riprenderla.");
}
function navLabel(i) {
  return i < 0
    ? "Copertina"
    : b.spreads[i].pages === 2
      ? "Pagine " + pageStart(i) + "–" + (pageStart(i) + 1)
      : "Pagina " + pageStart(i);
}
function uses(photo) {
  const labels = b.cover === photo ? ["Cop."] : [];
  b.spreads.forEach((s, i) =>
    s.frames.forEach((f) => {
      if (f.photo !== photo) return;
      for (let j = 0; j < s.pages; j++)
        if (
          (f.x + f.w * f.clip[0]) * s.pages < j + 1 &&
          (f.x + f.w * f.clip[1]) * s.pages > j
        )
          labels.push(String(pageStart(i) + j));
    }),
  );
  return [...new Set(labels)].join(", ");
}
function sheet() {
  const [w, h] = formats[b.format],
    pages = spreadIndex < 0 ? 1 : spread().pages,
    ratio = (w * pages) / h;
  const width =
    "min(" +
    zoom * 100 +
    "%, " +
    Math.round((preview ? 585 : 410) * ratio * zoom) +
    "px)";
  let html =
    '<div class="spread" id="sheet" style="aspect-ratio:' +
    ratio +
    ";width:" +
    width +
    '">';
  if (spreadIndex < 0)
    return (
      html +
      '<img class="coverimg" alt="Copertina di ' +
      esc(b.title) +
      '" src="/api/' +
      path() +
      "/cover?v=" +
      b.revision +
      '"></div>'
    );
  for (const f of spread().frames) {
    const active = !preview && f.id === frameId;
    html +=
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
          (1 - f.clip[1]) * 100 +
          '%"></span>'
        : "") +
      "</div>";
  }
  if (!preview && !spread().frames.length)
    html +=
      '<div class="emptyspread">' + icon("photo") + "Aggiungi una foto</div>";
  if (pages === 2) html += '<div class="fold"></div>';
  return html + "</div>";
}
function tiles() {
  const desk = b.mode === "desk";
  const width = Math.max(950, Math.ceil(Math.sqrt(b.photos.length)) * 155),
    height = Math.max(380, Math.ceil((b.photos.length * 17500) / width));
  const cards = b.photos
    .map((p) => {
      const used = uses(p.id),
        style = desk
          ? "left:" +
            p.x * (width - 115) +
            "px;top:" +
            p.y * (height - 105) +
            "px;transform:rotate(" +
            p.angle +
            "deg)"
          : "";
      return (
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
        '" draggable="' +
        !desk +
        '"><img loading="lazy" src="' +
        img(p.id) +
        '" alt=""><small>' +
        esc(used ? "P. " + used : p.name) +
        "</small></button>"
      );
    })
    .join("");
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
        cards +
        "</div></div></div>"
    : '<div class="film">' + cards + "</div>";
}
function draw() {
  if (!b) return;
  const scrollDesk = $(".deskview"),
    scrollFilm = $(".film"),
    sc = $(".canvas-area");
  const offsets = [
    scrollDesk?.scrollLeft,
    scrollDesk?.scrollTop,
    scrollFilm?.scrollLeft,
    sc?.scrollLeft,
    sc?.scrollTop,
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
    (preview
      ? btn("preview", "Torna al progetto", "edit")
      : btn("cover", "Copertina", "book", cover ? "active" : "") +
        btn("pages", "Pagine", "list") +
        btn("undo", '<span class="mobilelabel">Annulla</span>', "undo") +
        btn("redo", '<span class="mobilelabel">Ripristina</span>', "redo")) +
    '<span class="end"></span>' +
    (!preview ? btn("preview", "Anteprima", "eye") : "") +
    btn("pdf", "PDF", "down", "primary") +
    '</div><div class="canvas-area">' +
    sheet() +
    '</div><div class="navrow">' +
    btn("prev", "", "back", "icon") +
    "<strong>" +
    navLabel(spreadIndex) +
    "</strong>" +
    btn("next", "", "next", "icon") +
    btn("zoom", "Zoom " + Math.round(zoom * 100) + "%", "", "plain") +
    "</div>";
  if (!preview) {
    if (cover) {
      app.innerHTML +=
        '<div class="tools">' +
        btn("title", "Modifica titolo", "edit") +
        (b.cover
          ? cropTools(b.coverCrop) +
            resolution(b.cover, ...formats[b.format]) +
            btn("clearCover", "Rimuovi foto")
          : "") +
        "</div>";
    } else if (f) {
      app.innerHTML +=
        '<div class="tools">' +
        btn("smaller", "−") +
        btn("larger", "+") +
        cropTools(f) +
        resolution(
          f.photo,
          formats[b.format][0] * spread().pages * f.w,
          formats[b.format][1] * f.h,
        ) +
        btn("front", "Porta davanti") +
        btn("remove", "Rimuovi dalla pagina") +
        "</div>";
    }
    app.innerHTML +=
      '<section class="tray"><div class="traytop"><h3>Foto del progetto</h3><span class="count">' +
      b.photos.length +
      '</span><span class="end"></span>' +
      btn("gallery", "Galleria", "grid", b.mode === "gallery" ? "active" : "") +
      btn("desk", "Scrivania", "desk", b.mode === "desk" ? "active" : "") +
      btn("import", "Importa foto", "plus", "primary") +
      "</div>" +
      (!b.photos.length
        ? '<p class="muted">Importa le foto dalla libreria Immich o da un album per iniziare.</p>'
        : tiles()) +
      (b.mode === "desk" && b.photos.length
        ? '<div class="deskbuttons">' +
          btn("deskzoom", "Zoom tavolo " + Math.round(deskZoom * 100) + "%") +
          "</div>"
        : "") +
      (p
        ? '<div class="tools"><small>' +
          esc(p.name) +
          "</small>" +
          btn(
            "add",
            cover ? "Usa in copertina" : "Aggiungi alla pagina",
            "plus",
          ) +
          btn("earlier", "← Prima") +
          btn("later", "Dopo →") +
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
  if ($(".deskview")) $(".deskview").scrollTo(offsets[0] || 0, offsets[1] || 0);
  if ($(".film")) $(".film").scrollLeft = offsets[2] || 0;
  $(".canvas-area").scrollTo(offsets[3] || 0, offsets[4] || 0);
  bind();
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
function cropTools(f) {
  return ["fx", "fy"]
    .map(
      (key, i) =>
        "<label>Ritaglio " +
        (i ? "↕" : "↔") +
        ' <input aria-label="Ritaglio ' +
        (i ? "verticale" : "orizzontale") +
        '" type="range" min="0" max="1" step=".01" data-crop="' +
        key +
        '" value="' +
        f[key] +
        '"></label>',
    )
    .join("");
}
function add(photo, x = 0.06, y = 0.1) {
  if (!photo) return;
  if (spreadIndex < 0) {
    edit(() => {
      b.cover = photo;
      b.coverCrop = { fx: 0.5, fy: 0.5 };
    });
    refreshCover();
    return;
  }
  const s = spread(),
    w = 0.8 / s.pages;
  edit(() => {
    frameId = uid();
    s.frames.push({
      id: frameId,
      photo,
      x: clamp(x, 0, 1 - w),
      y: clamp(y, 0, 0.4),
      w,
      h: 0.6,
      fx: 0.5,
      fy: 0.5,
      clip: [0, 1],
    });
  });
}
async function refreshCover() {
  await flush();
  if (spreadIndex < 0 && $(".coverimg"))
    $(".coverimg").src = "/api/" + path() + "/cover?v=" + b.revision;
}
function go(i) {
  spreadIndex = clamp(i, -1, b.spreads.length - 1);
  frameId = null;
  draw();
  if (spreadIndex < 0) refreshCover();
}
function shiftPhoto(n) {
  const i = b.photos.findIndex((p) => p.id === selected),
    to = clamp(i + n, 0, b.photos.length - 1);
  if (i !== to) edit(() => b.photos.splice(to, 0, b.photos.splice(i, 1)[0]));
}
function changeHistory(source, dest) {
  if (!source.length) return;
  const rev = b.revision;
  dest.push(JSON.stringify(b));
  b = JSON.parse(source.pop());
  b.revision = rev;
  spreadIndex = clamp(spreadIndex, -1, b.spreads.length - 1);
  frameId = null;
  touch();
  draw();
  if (spreadIndex < 0) refreshCover();
}
const actions = {
  gallery: () => edit(() => (b.mode = "gallery")),
  desk: () => edit(() => (b.mode = "desk")),
  cover: () => go(-1),
  prev: () => go(spreadIndex - 1),
  next: () => go(spreadIndex + 1),
  zoom: () => {
    zoom = zoom === 1 ? 1.5 : zoom === 1.5 ? 2 : 1;
    draw();
  },
  deskzoom: () => {
    deskZoom = deskZoom === 1 ? 0.7 : deskZoom === 0.7 ? 1.3 : 1;
    draw();
  },
  preview: async () => {
    await flush();
    preview = !preview;
    if (preview) spreadIndex = -1;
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
  earlier: () => shiftPhoto(-1),
  later: () => shiftPhoto(1),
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
    edit(() => (b.cover = null));
    refreshCover();
  },
  front: () =>
    edit(() => {
      const s = spread(),
        f = frame();
      s.frames.splice(s.frames.indexOf(f), 1);
      s.frames.push(f);
    }),
  remove: () =>
    edit(() => {
      spread().frames = spread().frames.filter((f) => f.id !== frameId);
      frameId = null;
    }),
  smaller: () => resize(0.86),
  larger: () => resize(1.16),
};
function resize(scale) {
  const f = frame();
  if (!f) return;
  edit(() => {
    f.w = clamp(f.w * scale, 0.04, 1 - f.x);
    f.h = clamp(f.h * scale, 0.04, 1 - f.y);
  });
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
      draw();
    }
  };
  for (const el of app.querySelectorAll("[data-crop]"))
    el.onchange = () => {
      edit(() => {
        (spreadIndex < 0 ? b.coverCrop : frame())[el.dataset.crop] = Number(
          el.value,
        );
      });
      if (spreadIndex < 0) refreshCover();
    };
  const sheetEl = $("#sheet");
  if (preview) return;
  sheetEl.ondragover = (e) => e.preventDefault();
  sheetEl.ondrop = (e) => {
    e.preventDefault();
    const p = e.dataTransfer.getData("text/plain");
    if (!b.photos.some((v) => v.id === p)) return;
    const r = sheetEl.getBoundingClientRect();
    selected = p;
    add(p, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  app.querySelectorAll(".tile").forEach((el) => {
    if (b.mode === "desk") {
      el.onpointerdown = (e) => deskDrag(e, el);
      return;
    }
    el.ondragstart = (e) => {
      e.dataTransfer.setData("text/plain", el.dataset.photo);
      e.dataTransfer.effectAllowed = "copyMove";
    };
    el.ondragover = (e) => e.preventDefault();
    el.ondrop = (e) => {
      e.preventDefault();
      const source = e.dataTransfer.getData("text/plain");
      const i = b.photos.findIndex((p) => p.id === source),
        j = b.photos.findIndex((p) => p.id === el.dataset.photo);
      if (i >= 0 && i !== j)
        edit(() => b.photos.splice(j, 0, b.photos.splice(i, 1)[0]));
    };
  });
  sheetEl
    .querySelectorAll(".frame")
    .forEach((el) => (el.onpointerdown = (e) => frameDrag(e, el)));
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
    r = $("#sheet").getBoundingClientRect(),
    resizing = e.target.classList.contains("handle");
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
      if (resizing) {
        f.w = clamp(start.w + dx / r.width, 0.025, Math.max(start.w, 1 - f.x));
        f.h = clamp(start.h + dy / r.height, 0.025, 1 - f.y);
      } else {
        f.x = clamp(
          start.x + dx / r.width,
          -f.w * f.clip[0],
          1 - f.w * f.clip[1],
        );
        f.y = clamp(start.y + dy / r.height, 0, 1 - f.h);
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
function deskDrag(e, el) {
  if (e.button !== 0) return;
  e.preventDefault();
  const plane = $(".deskplane"),
    w = Number(plane.dataset.width) - 115,
    h = Number(plane.dataset.height) - 105,
    p = b.photos.find((p) => p.id === el.dataset.photo),
    x = p.x,
    y = p.y;
  let moved = false;
  pointerGesture(
    e,
    el,
    (dx, dy) => {
      if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      if (!moved) {
        history();
        moved = true;
      }
      p.x = clamp(x + dx / (deskZoom * w));
      p.y = clamp(y + dy / (deskZoom * h));
      el.style.left = p.x * w + "px";
      el.style.top = p.y * h + "px";
    },
    (ev) => {
      selected = p.id;
      const r = $("#sheet").getBoundingClientRect();
      if (
        moved &&
        ev.type !== "pointercancel" &&
        ev.clientX >= r.left &&
        ev.clientX <= r.right &&
        ev.clientY >= r.top &&
        ev.clientY <= r.bottom
      ) {
        p.x = x;
        p.y = y;
        add(
          p.id,
          (ev.clientX - r.left) / r.width,
          (ev.clientY - r.top) / r.height,
        );
      } else {
        if (moved) touch();
        draw();
      }
    },
  );
}
// Detaching a leaf clips a crossing photograph at the fold before rearrangement.
function leaves() {
  return b.spreads.flatMap((s) =>
    Array.from({ length: s.pages }, (_, j) =>
      s.frames.flatMap((f) => {
        const x = f.x * s.pages - j,
          w = f.w * s.pages,
          lo = Math.max(f.clip[0], -x / w),
          hi = Math.min(f.clip[1], (1 - x) / w);
        return hi <= lo ? [] : [{ ...f, id: uid(), x, w, clip: [lo, hi] }];
      }),
    ),
  );
}
function repack(pages) {
  b.spreads = [];
  for (let i = 0; i < pages.length; i += 2) {
    const pair = pages.slice(i, i + 2),
      n = pair.length;
    b.spreads.push({
      pages: n,
      frames: pair.flatMap((fs, j) =>
        fs.map((f) => ({ ...f, x: (f.x + j) / n, w: f.w / n })),
      ),
    });
  }
  spreadIndex = clamp(spreadIndex, 0, b.spreads.length - 1);
  frameId = null;
}
function pageThumb(i) {
  const s = b.spreads[Math.floor(i / 2)],
    leaf = i % 2,
    [w, h] = formats[b.format];
  const pictures = s.frames
    .map(
      (f) =>
        '<img alt="" src="' +
        img(f.photo) +
        '" style="position:absolute;object-fit:cover;left:' +
        (f.x * s.pages - leaf) * 100 +
        "%;top:" +
        f.y * 100 +
        "%;width:" +
        f.w * s.pages * 100 +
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
function pageManager() {
  const n = b.spreads.reduce((a, s) => a + s.pages, 0);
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
          btn("jump", "Pagina " + (i + 1), "", "plain") +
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
      go(Math.floor(i / 2));
      $("#modal").close();
      return;
    }
    if (
      action === "del" &&
      !confirm("Eliminare questa pagina e la sua impaginazione?")
    )
      return;
    edit(() => {
      if (
        (action === "pair" || action === "append") &&
        b.spreads.at(-1).pages === 2
      ) {
        b.spreads.push({ pages: action === "pair" ? 2 : 1, frames: [] });
        spreadIndex = b.spreads.length - 1;
        return;
      }
      const all = leaves();
      if (action === "append") all.push([]);
      if (action === "pair") all.push([], []);
      if (action === "del") all.splice(i, 1);
      if (action === "up" || action === "dn") {
        const j = i + (action === "up" ? -1 : 1);
        [all[i], all[j]] = [all[j], all[i]];
      }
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
