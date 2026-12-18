import { $, api, dialog, esc, icon, notice } from "./ui.js";

export async function openPicker(bookId, attach) {
  const cfg = await api("settings");
  if (!cfg.configured) {
    $("#settings").click();
    return;
  }
  dialog(
    "Importa foto",
    '<section class="picker"><label class="field">Sorgente<select id="source"><option value="">Libreria Immich</option></select></label><div class="pickergrid" id="results"></div><div class="actions"><button id="more">Carica altre foto</button><button id="whole" hidden>Seleziona tutto l’album</button><button id="pickall">Seleziona visibili</button></div><p role="status" id="feedback"></p><div class="actions"><button id="copy" class="primary"></button><button id="retry" hidden>Riprendi importazione</button></div></section>',
  );
  const modal = $("#modal"),
    source = $("#source"),
    grid = $("#results"),
    feedback = $("#feedback"),
    more = $("#more"),
    whole = $("#whole"),
    copy = $("#copy"),
    retry = $("#retry");
  const key = "folio-import-" + bookId,
    chosen = new Map();
  let items = [],
    cursor = "",
    page = 1,
    next = true,
    loading = false,
    running = false,
    session = 0;
  function message(t) {
    feedback.textContent = t;
  }
  function count() {
    copy.textContent = "Importa selezione (" + chosen.size + ")";
    copy.disabled = !chosen.size || running;
  }
  function draw() {
    grid.innerHTML = items
      .map(
        (p) =>
          '<button class="pick ' +
          (chosen.has(p.id) ? "chosen" : "") +
          '" data-id="' +
          p.id +
          '" title="' +
          esc(p.name) +
          '" aria-label="' +
          esc(p.name) +
          '" aria-pressed="' +
          chosen.has(p.id) +
          '"><img loading="lazy" src="/api/thumbnail/' +
          p.id +
          '" alt=""><span>' +
          esc(p.date) +
          "</span></button>",
      )
      .join("");
    more.hidden = !next;
    whole.hidden = !source.value;
    count();
  }
  function lock(state) {
    for (const el of [source, whole, more, $("#pickall"), retry])
      if (el) el.disabled = state;
  }
  async function load(all = false) {
    if (loading || running) return;
    loading = true;
    lock(true);
    const token = session;
    try {
      do {
        const query = new URLSearchParams();
        if (source.value) query.set("album", source.value);
        if (cursor) query.set("cursor", cursor);
        else query.set("page", page);
        const result = await api("library?" + query);
        if (token !== session || !modal.open) return;
        items.push(...result.items);
        if (result.cursor && result.cursor === cursor)
          throw Error("Immich ha restituito un cursore ripetuto.");
        cursor = result.cursor || "";
        page = result.page;
        next = Boolean(cursor || page);
        if (all) message(items.length + " foto caricate…");
      } while (all && next);
      if (all) items.forEach((p) => chosen.set(p.id, p));
      message(items.length ? "" : "Nessuna foto in questa sorgente.");
    } catch (e) {
      message(e.message);
    } finally {
      loading = false;
      lock(false);
      draw();
    }
  }
  grid.onclick = (e) => {
    if (running) return;
    const el = e.target.closest("[data-id]");
    if (!el) return;
    const p = items.find((v) => v.id === el.dataset.id);
    if (chosen.has(p.id)) chosen.delete(p.id);
    else chosen.set(p.id, p);
    el.classList.toggle("chosen", chosen.has(p.id));
    el.setAttribute("aria-pressed", chosen.has(p.id));
    count();
  };
  source.onchange = () => {
    session++;
    items = [];
    cursor = "";
    page = 1;
    next = true;
    draw();
    load();
  };
  more.onclick = () => load();
  whole.onclick = () => {
    if (next) load(true);
    else {
      items.forEach((p) => chosen.set(p.id, p));
      draw();
    }
  };
  $("#pickall").onclick = () => {
    items.forEach((p) => chosen.set(p.id, p));
    draw();
  };
  async function run(pending) {
    if (running || !pending.length) return;
    running = true;
    lock(true);
    count();
    $("#dismiss").disabled = true;
    const cancel = (e) => e.preventDefault();
    modal.addEventListener("cancel", cancel);
    const total = pending.length;
    try {
      localStorage.setItem(key, JSON.stringify(pending));
      while (pending.length) {
        const p = pending[0];
        message(
          "Copia degli originali · " +
            (total - pending.length + 1) +
            " di " +
            total,
        );
        const local = await api("archive/" + p.id, "POST");
        await attach([{ ...local, name: p.name }]);
        pending.shift();
        localStorage.setItem(key, JSON.stringify(pending));
      }
      localStorage.removeItem(key);
      modal.close();
      notice("Importazione completata");
    } catch (e) {
      message(e.message);
      retry.hidden = false;
    } finally {
      running = false;
      lock(false);
      count();
      $("#dismiss").disabled = false;
      modal.removeEventListener("cancel", cancel);
    }
  }
  copy.onclick = () =>
    run([...chosen.values()].map(({ id, name }) => ({ id, name })));
  retry.hidden = !localStorage.getItem(key);
  retry.onclick = () => run(JSON.parse(localStorage.getItem(key) || "[]"));
  draw();
  const albums = api("albums")
    .then((list) => {
      for (const a of list) source.add(new Option(a.name, a.id));
    })
    .catch((e) => {
      notice(e.message);
    });
  await Promise.all([albums, load()]);
}
