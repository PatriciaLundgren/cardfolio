/* Cardfolio: personal member card wallet. UI and flows. */
(() => {
  "use strict";
  const { Store, Color, Img, Barcode } = window.W;

  // ---------- Tiny DOM helper ----------
  const $ = (s, r = document) => r.querySelector(s);
  function h(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "style") n.style.cssText = v;
      else if (k === "html") n.innerHTML = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k in n && typeof v !== "string") n[k] = v;
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(c));
    return n;
  }
  const icon = (d) => h("span", { html: `<svg viewBox="0 0 24 24">${d}</svg>` }).firstChild;
  const ICONS = {
    photo: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/>',
    store: '<path d="M4 9h16l-1-4H5zM5 9v10h14V9M9 19v-5h6v5"/>',
    blank: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M12 9v6M9 12h6"/>',
    scan: '<path d="M4 8V5h3M20 8V5h-3M4 16v3h3M20 16v3h-3M7 12h10"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M16 14.5h2"/>',
    chevron: '<path d="m1 1 6 6-6 6"/>',
    share: '<path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/>',
  };
  const chevron = () => h("span", { html: `<svg class="row-chevron" viewBox="0 0 8 14"><path d="m1 1 6 6-6 6"/></svg>` }).firstChild;

  let toastTimer;
  // Messages sit in the browser's top layer, so they show above open sheets too
  function toast(msg, ms = 2400) {
    const t = $("#toast");
    t.textContent = msg;
    if (t.showPopover) { try { t.hidePopover(); } catch {} try { t.showPopover(); } catch {} }
    requestAnimationFrame(() => t.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.remove("show");
      setTimeout(() => { if (!t.classList.contains("show") && t.hidePopover) try { t.hidePopover(); } catch {} }, 250);
    }, ms);
  }

  // A light tap of haptic feedback, like other iPhone apps. iPhone Safari has no
  // vibration API, but toggling a hidden switch control makes it tick (iOS 18+).
  const hapticSwitch = (() => {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true"); label.style.display = "none";
    const input = document.createElement("input");
    input.type = "checkbox"; input.setAttribute("switch", ""); input.tabIndex = -1;
    label.append(input); document.head.append(label);
    return label;
  })();
  function haptic() {
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch {} return; }
    hapticSwitch.click();
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest?.("label") === hapticSwitch || e.target === hapticSwitch.firstChild) return;
    if (e.target.closest?.("button:not(:disabled), [role=radio], .stack .pass, .store-row, .logo-tile")) haptic();
  }, true);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  // ---------- Data ----------
  let cards = [];
  let settings = { pinHash: null };
  // Logos you add for stores. Kept only on this phone, never in the GitHub repo.
  let storeLogos = {};
  const saveStoreLogos = () => Store.set("storeLogos", storeLogos);

  // Turn any logo image into a clean, trimmed PNG: keep real transparency,
  // otherwise remove the flat background around it.
  async function cleanLogo(file) {
    let c = await Img.fromFile(file, 900);
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let transparent = false;
    for (let i = 3; i < d.length; i += 16) if (d[i] < 250) { transparent = true; break; }
    if (!transparent) c = Img.removeBackground(c, 20);
    return Img.trim(c).toDataURL("image/png");
  }
  // Shrink a photo to fit within w by h, whole and uncropped, so cards stay light.
  // Images with see-through parts stay PNG; photos become JPEG.
  async function fitPhoto(file, [w, h2]) {
    const src = await Img.fromFile(file, 2000);
    const s = Math.min(1, w / src.width, h2 / src.height);
    const c = Img.canvasOf(src.width * s, src.height * s), x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.drawImage(src, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let alpha = false;
    for (let i = 3; i < d.length; i += 40) if (d[i] < 250) { alpha = true; break; }
    return alpha ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.85);
  }
  const saveCards = () => Store.set("cards", cards).catch(() => toast("Couldn’t save. Storage may be full."));
  const saveSettings = () => Store.set("settings", settings);

  const PALETTE = ["#B79DE8", "#621551", "#B3DFBE", "#FECAAC", "#FCF1DC", "#F7907A", "#000000", "#1C1C1E", "#3A3A3C", "#8E8E93", "#FFFFFF", "#E4002B", "#F26B1D", "#FFC72C", "#00843D", "#0B3D2E", "#0057B8", "#002F6C", "#6D2077", "#E5007E"];

  const blankCard = (patch = {}) => ({
    id: uid(), name: "", brandMode: "logo", template: null, bannerStyle: null,
    logo: null, logoSrc: null, logoRemoveBg: true, logoTolerance: 20, logoTint: "original",
    banner: null, bg: "#1C1C1E", fg: "auto", suggested: [],
    headerLabel: "", headerValue: "", memberName: "", nameLabel: "",
    numberLabel: "Member number", number: "",
    layout: null, extraLabel: "", extraValue: "", gallery: [], galleryMode: "three", walletStyle: "classic",
    code: "", format: "code128", showCode: true,
    notes: "", expires: "",
    created: Date.now(), updated: Date.now(), used: 0,
    ...patch,
  });
  const autoTint = (bg) => (Color.luminance(bg) > 0.5 ? "black" : "white");
  // Member info, laid out the way Apple Wallet lays out a store card:
  // the first item big in the middle, the next ones in a row below it.
  // Labels are uppercase on both, so the preview matches Wallet exactly.
  function memberLayout(c) {
    const items = [];
    if (c.memberName) items.push({ key: "name", label: (c.nameLabel || "").toUpperCase(), value: c.memberName });
    if (c.number) items.push({ key: "number", label: (c.numberLabel || "Member number").toUpperCase(), value: c.number });
    if (c.extraValue) items.push({ key: "extra", label: (c.extraLabel || "").toUpperCase(), value: c.extraValue });
    return { primary: items.slice(0, 1), secondary: items.slice(1) };
  }
  // What's printed under the barcode: its own content (default), the member number, or nothing
  const underCode = (c) => {
    const mode = c.altText || (c.showCode === false ? "none" : "code");
    return mode === "none" ? "" : mode === "number" ? (c.number || c.code) : c.code;
  };
  // logo | logo+name | name. Older cards used showName.
  const brandMode = (c) => c.brandMode || (c.showName ? "logo+name" : "logo");
  const ink = (c) => (c.fg === "auto" || !c.fg ? Color.autoInk(c.layout === "starter" && c.art === "arc" ? POSTER.arc.color : c.bg) : c.fg);

  // ---------- File pickers ----------
  function pick(input, accept) {
    return new Promise((resolve) => {
      if (accept != null) input.accept = accept;
      input.value = "";
      input.onchange = () => resolve(input.files[0] || null);
      input.oncancel = () => resolve(null);
      input.click();
    });
  }
  const pickImage = () => pick($("#pick-image"));
  const pickFile = (accept) => pick($("#pick-file"), accept);
  function download(blob, name) {
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  // ---------- Sheets ----------
  function sheet(id, { title, left, right, body, foot }) {
    const d = $("#" + id);
    d.innerHTML = "";
    d.append(
      h("header", { class: "sheet-bar" }, left || h("span"), title != null ? (typeof title === "string" ? h("h2", { class: "sheet-title" }, title) : title) : h("span"), right || h("span")),
      h("div", { class: "sheet-body" }, body),
      ...(foot ? [h("footer", { class: "sheet-foot" }, foot)] : [])
    );
    if (!d.open) {
      d.showModal();
      d.tabIndex = -1; d.focus({ preventScroll: true }); // no outline on the first button when a sheet opens
    }
    return d;
  }
  // Closing a sheet returns focus to whatever opened it (often a card); drop it so nothing looks selected
  const close = (id) => { const d = $("#" + id); if (d.open) d.close(); requestAnimationFrame(() => document.activeElement?.blur?.()); };
  const textBtn = (label, onclick, strong) => h("button", { class: "text-btn" + (strong ? " text-btn--strong" : ""), type: "button", onclick }, label);

  // =========================================================
  // Pass rendering
  // =========================================================
  function renderPass(c, { edit = false, zone = null, pristine = false } = {}) {
    if (isPoster(c)) return renderPoster(c, { edit, zone, pristine });
    const fg = ink(c);
    const el = h("div", {
      class: "pass" + (edit ? " pass--edit" : "") + (pristine ? " pass--pristine" : "") + (edit && zone === "bg" ? " is-bg-active" : "") + "",
      style: `--bg:${c.bg};--fg:${fg};--label:${Color.mix(fg, c.bg, 0.35)}`,
    });
    const z = (name) => (edit ? { "data-zone": name, class: zone === name ? "is-active" : null } : {});

    // Header: logo in the top left. The name shows next to it, or alone, if you choose.
    const mode = brandMode(c);
    const brand = h("div", { class: "pass-brand" });
    const wantsLogo = mode !== "name";
    if (wantsLogo && c.logo) brand.append(h("img", { class: "pass-logo", src: c.logo, alt: c.name || "Logo" }));
    else if (wantsLogo && edit) brand.append(h("span", { class: "logo-placeholder" }, "Logo"));
    const showText = mode !== "logo" || (!c.logo && !edit);
    if (showText) brand.append(h("span", { class: "pass-logotext" + (!c.name ? " pass-placeholder" : "") }, c.name || (edit ? "Store name" : "Card")));
    const head = h("div", { class: "pass-head" },
      h("div", { ...z("logo"), class: ["pass-brand-zone", zone === "logo" && edit ? "is-active" : ""].join(" ") }, brand),
      c.headerValue || (edit && zone === "fields")
        ? h("div", { class: "pass-headfield" }, h("div", { class: "pass-label" }, (c.headerLabel || "").toUpperCase()), h("div", { class: "pass-value" }, c.headerValue || ""))
        : null
    );
    el.append(head);
    const starter = c.layout === "starter";
    if (starter) el.append(h("div", { class: "pass-divider", "aria-hidden": "true" }));

    // Middle: member info, exactly where Apple Wallet puts it
    const ml = memberLayout(c);
    if (ml.primary.length || edit) {
      const field = (f, cls) => h("div", { class: cls }, h("div", { class: "pass-label" }, f.label), h("div", { class: "pass-value" }, f.value));
      el.append(h("div", { ...z("fields"), class: "pass-member" + (zone === "fields" && edit ? " is-active" : "") },
        ml.primary.map((f) => field(f, "pass-primary")),
        ml.secondary.length ? h("div", { class: "pass-secondary" }, ml.secondary.map((f) => field(f, "pass-field"))) : null,
        !ml.primary.length ? h("div", { class: "member-empty" }, "Tap to add your name or member number") : null));
    }

    // Starter layout: one large image and two small ones at the bottom right, or one big image across the bottom.
    // Wallet's store cards have no slot for these, so they stay in Cardfolio (see README).
    if (starter && (edit || (c.gallery || []).some(Boolean))) {
      const slot = (i, cls) => {
        const src = (c.gallery || [])[i];
        return h("div", { class: "pass-shot " + cls + (src ? " has-img" : "") }, src ? h("img", { src, alt: "" }) : edit ? icon(ICONS.photo) : null);
      };
      const one = c.galleryMode === "one";
      el.append(h("div", { ...z("gallery"), class: "pass-gallery" + (one ? " pass-gallery--one" : "") + (zone === "gallery" && edit ? " is-active" : "") },
        slot(0, "pass-shot--big"), one ? null : h("div", { class: "pass-shots" }, slot(1, "pass-shot--small"), slot(2, "pass-shot--small"))));
    }
    if (starter) return el; // this layout has no barcode

    const codeWrap = h("div", { ...z("code"), class: "pass-code" + (zone === "code" && edit ? " is-active" : "") });
    const svg = c.code && c.format !== "none" ? Barcode.svg(c.format, c.code) : null;
    if (svg) {
      codeWrap.append(h("div", { class: "code-box" + (Barcode.FORMATS[c.format]?.square ? " code-box--square" : ""), html: svg },
        underCode(c) ? h("div", { class: "code-alt" }, underCode(c)) : null));
    } else if (c.code) {
      codeWrap.append(h("div", { class: "code-box" }, h("div", { class: "code-empty" }, "This number doesn’t fit the format. Try Code 128."), h("div", { class: "code-alt" }, c.code)));
    } else if (edit) {
      codeWrap.append(h("div", { class: "code-box code-box--add" }, h("div", { class: "code-empty" }, "Tap to add your barcode from a screenshot")));
    }
    el.append(codeWrap);
    return el;
  }

  // =========================================================
  // Home
  // =========================================================
  let query = "";
  function renderHome() {
    const list = cards
      .filter((c) => !query || (c.name || "").toLowerCase().includes(query))
      .sort((a, b) => (b.used || b.updated) - (a.used || a.updated));
    $("#search-wrap").hidden = cards.length < 5;
    $("#empty").hidden = cards.length > 0;
    const stack = $("#stack");
    stack.innerHTML = "";
    list.forEach((c) => {
      const p = renderPass(c);
      p.tabIndex = 0;
      p.setAttribute("role", "button");
      p.setAttribute("aria-label", `Open ${c.name || "card"}`);
      p.addEventListener("click", () => openDetail(c.id));
      p.addEventListener("keydown", (e) => { if (e.key === "Enter") openDetail(c.id); });
      stack.append(p);
    });
  }
  $("#search").addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); renderHome(); });

  // =========================================================
  // New card
  // =========================================================
  function openNew() {
    const option = (cls, ic, title, sub, onclick) =>
      h("button", { class: "option " + cls, type: "button", onclick },
        h("span", { class: "option-icon" }, icon(ic)),
        h("span", { class: "row-main" }, h("div", { class: "row-title", style: "font-weight:600" }, title), h("div", { class: "row-sub" }, sub)));
    sheet("sheet-new", {
      left: textBtn("Cancel", () => close("sheet-new")),
      title: "Add a card",
      body: h("div", {},
        option("", ICONS.photo, "From a screenshot", "Pick a screenshot of your card. The barcode and design are added for you", () => { close("sheet-new"); fromScreenshot(blankCard()); }),
        option("option--plain", ICONS.store, "Choose a store", "A ready-made design. Just add your barcode", () => { close("sheet-new"); openStores(); }),
        h("div", { class: "divider", role: "separator" }),
        option("option--quiet", ICONS.scan, "Scan a plastic card", "Use the camera to read the barcode", () => { close("sheet-new"); startFromCamera(); }),
        option("option--quiet", ICONS.blank, "Start blank", "Design it from scratch", () => { close("sheet-new"); openEditor(blankCard(), { isNew: true, tab: "preview" }); })
      ),
    });
  }

  const storesState = { q: "", scroll: 0 };
  function openStores() {
    let q = storesState.q;
    const listWrap = h("div");
    const draw = () => {
      listWrap.innerHTML = "";
      const groups = {};
      TEMPLATES.filter((t) => !q || t.name.toLowerCase().includes(q)).forEach((t) => (groups[t.group] ||= []).push(t));
      const names = Object.keys(groups);
      if (!names.length) {
        listWrap.append(h("p", { class: "sheet-lede" }, `No match. Tap “Use ${q}” to create it.`),
          h("button", { class: "btn btn--secondary btn--block", type: "button", onclick: () => choose({ name: q.replace(/\b\w/g, (m) => m.toUpperCase()) }) }, `Use “${q}”`));
        return;
      }
      names.forEach((g) => {
        listWrap.append(h("div", { class: "section-label" }, g),
          h("div", { class: "group" }, groups[g].map((t) =>
            h("button", { class: "row store-row", type: "button", onclick: () => choose(t) },
              storeLogos[t.name] || t.logo
                ? h("span", { class: "monogram monogram--logo" }, h("img", { src: storeLogos[t.name] || t.logo, alt: "", class: "monogram-logo", loading: "lazy" }))
                : h("span", { class: "monogram", style: `background:${t.bg || "var(--surface-2)"};color:${t.fg || "var(--text-1)"}` }, t.name.slice(0, 1)),
              h("span", { class: "row-main row-title" }, t.name), chevron()))));
      });
    };
    const choose = async (t) => {
      storesState.q = q;
      storesState.scroll = $("#sheet-stores .sheet-body")?.scrollTop || 0;
      const card = await templateCard(t);
      close("sheet-stores");
      openEditor(card, { isNew: true, tab: "preview", fromStores: true });
    };
    sheet("sheet-stores", {
      left: textBtn("Back", () => { close("sheet-stores"); openNew(); }),
      title: "Choose a store",
      body: h("div", {},
        h("input", { class: "input-solo", type: "search", placeholder: "Search stores", "aria-label": "Search stores", value: q, oninput: (e) => { q = e.target.value.trim().toLowerCase(); storesState.q = q; draw(); } }),
        listWrap),
    });
    draw();
    requestAnimationFrame(() => { const b = $("#sheet-stores .sheet-body"); if (b) b.scrollTop = storesState.scroll; });
  }

  // Pick one of the template logos for any card
  function openLogoPicker(onPick) {
    let q = "";
    const grid = h("div", { class: "logo-grid" });
    const draw = () => {
      grid.innerHTML = "";
      TEMPLATES.filter((t) => (storeLogos[t.name] || t.logo) && (!q || t.name.toLowerCase().includes(q))).forEach((t) => {
        grid.append(h("button", { class: "logo-tile", type: "button", "aria-label": t.name, onclick: () => { close("sheet-logos"); onPick(t); } },
          h("img", { src: storeLogos[t.name] || t.logo, alt: "", loading: "lazy" }), h("span", {}, t.name)));
      });
    };
    sheet("sheet-logos", {
      left: textBtn("Back", () => close("sheet-logos")),
      title: "Store logos",
      body: h("div", {},
        h("input", { class: "input-solo", type: "search", placeholder: "Search logos", "aria-label": "Search logos", oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } }),
        grid),
    });
    draw();
  }

  // ---------- Templates ----------
  const toDataURL = async (url) => {
    try {
      const blob = await (await fetch(url)).blob();
      return await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
    } catch { return null; }
  };
  async function templateLogo(t) {
    if (storeLogos[t.name]) return storeLogos[t.name];
    if (!t.logo) return null;
    const url = await toDataURL(t.logo);
    if (!url) return null;
    let c = await Img.fromDataURL(url).catch(() => null);
    if (!c) return url;
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let transparent = false;
    for (let i = 3; i < d.length; i += 16) if (d[i] < 250) { transparent = true; break; }
    if (!transparent) c = Img.removeBackground(c, 20);
    return Img.trim(c).toDataURL("image/png");
  }
  // The full ready-made design for a store
  async function templateDesign(t) {
    const src = await templateLogo(t);
    const tint = storeLogos[t.name] ? "original" : (t.logoTint || "original");
    const logo = src && tint !== "original" ? await Img.processLogo(src, { removeBg: false, tint }) : src;
    return {
      name: t.name, template: t.name, numberLabel: t.numberLabel || "Member number",
      ...(t.layout ? { layout: t.layout, name: t.cardName || t.name, format: "none",
        headerLabel: t.headerLabel || "", headerValue: t.headerValue || "", art: t.art || "none",
        nameLabel: t.nameLabel || "", memberName: t.memberName || "", numberLabel: t.numberLabel ?? "", number: t.number || "", extraLabel: t.extraLabel || "", extraValue: t.extraValue || "" } : {}),
      bg: t.bg || "#1C1C1E", fg: t.fg || "auto", accent: t.accent || null,
      logo, logoSrc: src, logoRemoveBg: false, logoTint: tint, brandMode: logo ? "logo" : (t.brandMode || "name"), logoFrom: logo ? t.name : null,
      bannerStyle: null, banner: null,
    };
  }
  async function templateCard(t) { return blankCard(await templateDesign(t)); }

  // Read the text in a screenshot (on the phone, with Tesseract) to spot the store
  const TESSERACT_SRC = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
  async function readText(canvas) {
    await W.loadScript(TESSERACT_SRC);
    const s = Math.min(1, 1300 / canvas.width);
    const c = Img.canvasOf(canvas.width * s, canvas.height * s);
    c.getContext("2d").drawImage(canvas, 0, 0, c.width, c.height);
    const { data } = await W.withTimeout(Tesseract.recognize(c, "eng"), 30000);
    return data?.text || "";
  }
  const norm = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const TEXT_KEYS = {
    "Lidl Plus": ["lidl plus", "lidl"], "IKEA Family": ["ikea family", "ikea"], "MAX": ["max burgers", "maxburgers"],
    "SJ Prio": ["sj prio"], "Scandic Friends": ["scandic"], "Apotek Hjärtat": ["hjartat", "apotek hjartat"],
    "Kronans Apotek": ["kronans"], "Stockholm Quality Outlet": ["quality outlet"], "Arken Zoo": ["arken zoo", "arken"],
    "Circle K": ["circle k", "circlek"], "7-Eleven": ["7 eleven", "7eleven"], "Library card": ["bibliotek", "library"],
    "Friskis&Svettis": ["friskis"], "Nordic Wellness": ["nordic wellness", "nordicwellness"], "XXL": ["xxl"],
  };
  // Member details printed on the screenshot: the longest number (8+ digits, spaces
  // and dashes allowed), the label just before it (like "Kundnummer:"), and a name
  // (two or three capitalised words, not app buttons or store names).
  const NOT_NAMES = ["betala", "appen", "butiker", "recept", "kundnummer", "medlemsnummer", "medlem", "stammis", "kort",
    "card", "member", "number", "points", "poang", "bonus", "erbjudanden", "hem", "konto", "profil", "visa", "scan", "skanna"];
  function cardInfo(text) {
    const lines = (text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    let number = "", label = "", best = 0;
    lines.forEach((line, i) => {
      for (const m of line.match(/\d[\d \-]{6,}\d/g) || []) {
        const n = m.replace(/\D/g, "").length;
        if (n < 8 || n <= best) continue;
        best = n; number = m.trim().replace(/\s{2,}/g, " ");
        const before = line.slice(0, line.indexOf(m)).replace(/[:\s]+$/, "").trim();
        const prev = (lines[i - 1] || "").trim();
        const cand = before || (/:$/.test(prev) || /nummer|number|nr\b|id\b/i.test(prev) ? prev.replace(/:$/, "").trim() : "");
        label = /^[\p{L} .-]{2,24}$/u.test(cand) ? cand : "";
      }
    });
    const stores = TEMPLATES.map((t) => norm(t.name));
    const name = lines.find((l) => {
      const word = "\\p{Lu}[\\p{Ll}']+(?:-\\p{Lu}[\\p{Ll}']+)?";
      if (!new RegExp("^" + word + "( " + word + "){1,2}$", "u").test(l)) return false;
      const n = norm(l);
      return !stores.some((s) => n.includes(s)) && !n.split(" ").some((w) => NOT_NAMES.includes(w));
    }) || "";
    return { number, label, name };
  }
  function matchByText(text) {
    const words = " " + norm(text) + " ";
    let best = null;
    for (const t of TEMPLATES) {
      const keys = TEXT_KEYS[t.name] || [norm(t.name)];
      for (const k of keys) {
        if (k.length < 3) continue;
        if (words.includes(" " + k + " ") && (!best || k.length > best.len)) best = { t, len: k.length };
      }
    }
    return best ? best.t : null;
  }

  // Does a screenshot look like one of the templates? Compare card color and logo shape.
  const aHash = async (url) => {
    const img = await Img.loadURL(url);
    const c = Img.canvasOf(8, 8), x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, 8, 8); x.drawImage(img, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data, g = [];
    for (let i = 0; i < d.length; i += 4) g.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
    const avg = g.reduce((a, b) => a + b, 0) / g.length;
    return g.map((v) => v > avg);
  };
  async function matchTemplate(card) {
    if (!card.bg) return null;
    const [r, g, b] = Color.hexToRgb(card.bg);
    const near = TEMPLATES.filter((t) => t.bg && t.layout !== "futuregames" && t.bg !== "#1C1C1E" && t.bg !== "#111111" && t.bg !== "#1A1A1A")
      .map((t) => { const [tr, tg, tb] = Color.hexToRgb(t.bg); return { t, d: Math.hypot(r - tr, g - tg, b - tb) }; })
      .filter((x) => x.d < 70).sort((a, b) => a.d - b.d);
    if (!near.length) return null;
    if (!card.logo) return near.length === 1 ? near[0].t : null;
    const mine = await aHash(card.logo).catch(() => null);
    let best = null;
    for (const { t, d } of near.slice(0, 6)) {
      const logo = storeLogos[t.name] || t.logo;
      if (!logo || !mine) continue;
      const theirs = await aHash(logo).catch(() => null);
      if (!theirs) continue;
      const diff = theirs.reduce((n, v, i) => n + (v !== mine[i]), 0);
      if (diff <= 16 && (!best || diff + d / 10 < best.score)) best = { t, score: diff + d / 10 };
    }
    return best ? best.t : null;
  }

  // ---------- Screenshot flow ----------
  let shot = null; // { canvas, palette } for the card being edited

  async function loadShot(file) {
    const canvas = await Img.fromFile(file);
    shot = { canvas, palette: Img.palette(canvas, 6) };
    return shot;
  }

  // Everything happens automatically: barcode, store recognition, colors and logo.
  // If the store is recognised, its ready-made design is applied straight away.
  async function fromScreenshot(card) {
    const file = await pickImage();
    if (!file) return;
    toast("Reading your screenshot…", 20000);
    await loadShot(file);
    const codeP = Barcode.fromCanvas(shot.canvas).catch(() => null);
    const textP = readText(shot.canvas).catch(() => "");

    // Without a template, use the color that covers most of the screenshot
    card.bg = shot.palette[0] || card.bg;
    card.suggested = shot.palette;
    const found = Img.analyzeCard(shot.canvas);
    if (found.logo) await applyLogoCrop(card, found.logo);

    const [code, text] = await Promise.all([codeP, textP]);
    if (code) { card.code = code.text; card.format = code.format; }
    const info = cardInfo(text);
    if (info.number) { card.number = info.number; if (info.label) card.numberLabel = info.label; }
    if (info.name) card.memberName = info.name;
    // Only print the barcode's content under it when it matches the number on the card
    const digits = (t) => (t || "").replace(/\D/g, "");
    card.altText = !card.code ? "code"
      : info.number ? (digits(card.code) === digits(info.number) ? "code" : "none")
      : card.format === "qr" ? "none" : "code";

    let applied = null;
    const byText = matchByText(text);
    if (byText) {
      applied = { t: byText, own: JSON.parse(JSON.stringify(card)) };
      Object.assign(card, await templateDesign(byText), { code: card.code, format: card.format, number: card.number, altText: card.altText,
        memberName: card.memberName, ...(info.label ? { numberLabel: info.label } : {}) });
    }
    const match = applied ? null : await matchTemplate(card);
    toast(code ? (applied ? applied.t.name + " design added, with your barcode" : "Barcode added. Tap any part to fine-tune.")
      : "No barcode found. Tap the barcode area to try another screenshot.", 3800);
    openEditor(card, { isNew: true, tab: "preview", match, applied });
  }

  // setBg: a color to use as the card background, "auto" to take it from
  // around the logo, or nothing to keep the background you already picked.
  async function applyLogoCrop(card, rect, setBg) {
    const c = Img.crop(shot.canvas, rect, 900);
    shot.logoRect = rect;
    card.logoSrc = c.toDataURL("image/png");
    if (setBg) {
      card.bg = setBg === "auto" ? Img.borderColor(c) : setBg;
      if (!card.suggested?.includes(card.bg)) card.suggested = [card.bg, ...(card.suggested || [])].slice(0, 6);
    }
    card.logo = await Img.processLogo(card.logoSrc, { removeBg: card.logoRemoveBg, tolerance: card.logoTolerance, tint: card.logoTint });
  }
  function applyBannerCrop(card, rect) {
    shot.bannerRect = rect;
    card.banner = Img.crop(shot.canvas, rect, 1125).toDataURL("image/jpeg", 0.9);
  }

  // ---------- Crop sheet ----------
  function cropFrom(mode, { step, skippable, hint, initial } = {}) {
    return new Promise((resolve) => {
      const isBanner = mode === "banner";
      const ratio = isBanner ? 375 / 123 : null;
      const img = h("img", { src: shot.canvas.toDataURL("image/jpeg", 0.85), alt: "Your screenshot" });
      const sel = h("div", { class: "crop-sel", hidden: true });
      const stage = h("div", { class: "crop-stage" }, img, sel);
      let r = null; // in displayed pixels
      const useBtn = textBtn("Use", () => done(true), true);
      useBtn.disabled = true;

      if (initial) img.addEventListener("load", () => requestAnimationFrame(() => {
        const k = img.clientWidth / shot.canvas.width;
        r = { x: initial.x * k, y: initial.y * k, w: initial.w * k, h: initial.h * k };
        useBtn.disabled = false; draw();
      }), { once: true });
      const draw = () => {
        if (!r) { sel.hidden = true; return; }
        sel.hidden = false;
        Object.assign(sel.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
      };
      let start = null, mode2 = null, orig = null;
      stage.addEventListener("pointerdown", (e) => {
        stage.setPointerCapture(e.pointerId);
        const b = stage.getBoundingClientRect();
        const x = e.clientX - b.left, y = e.clientY - b.top;
        start = { x, y };
        if (r && x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) { mode2 = "move"; orig = { ...r }; }
        else { mode2 = "draw"; r = { x, y, w: 0, h: 0 }; }
      });
      stage.addEventListener("pointermove", (e) => {
        if (!start) return;
        const b = stage.getBoundingClientRect();
        const x = Math.max(0, Math.min(b.width, e.clientX - b.left));
        const y = Math.max(0, Math.min(b.height, e.clientY - b.top));
        if (mode2 === "move") {
          r.x = Math.max(0, Math.min(b.width - r.w, orig.x + x - start.x));
          r.y = Math.max(0, Math.min(b.height - r.h, orig.y + y - start.y));
        } else {
          let w = x - start.x, hgt = y - start.y;
          if (ratio) hgt = Math.sign(hgt || 1) * Math.abs(w) / ratio;
          r = { x: w < 0 ? start.x + w : start.x, y: hgt < 0 ? start.y + hgt : start.y, w: Math.abs(w), h: Math.abs(hgt) };
          if (r.y + r.h > b.height) { r.h = b.height - r.y; if (ratio) r.w = r.h * ratio; }
        }
        draw();
      });
      stage.addEventListener("pointerup", () => {
        start = null;
        if (r && (r.w < 8 || r.h < 8)) r = null;
        useBtn.disabled = !r;
        draw();
      });

      const done = (use) => {
        const k = shot.canvas.width / (img.clientWidth || 1);
        close("sheet-crop");
        if (!use || !r) return resolve(null);
        resolve({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });
      };

      sheet("sheet-crop", {
        left: textBtn(skippable ? "Skip" : "Cancel", () => done(false)),
        title: h("div", { style: "text-align:center" }, h("h2", { class: "sheet-title" }, isBanner ? "Crop a banner" : "Crop the logo"), step ? h("div", { class: "row-sub" }, step) : null),
        right: useBtn,
        body: h("div", { class: "crop-body", style: "height:100%" },
          h("p", { class: "crop-hint" }, hint || (isBanner ? "Drag across the part you’d like as the banner." : "Drag a box around the logo. The background is removed for you.")),
          h("div", { class: "crop-stage-wrap" }, stage)),
        foot: h("button", { class: "btn btn--secondary btn--block", type: "button", onclick: async () => {
          const f = await pickImage(); if (!f) return;
          await loadShot(f); img.src = shot.canvas.toDataURL("image/jpeg", 0.85); r = null; draw(); useBtn.disabled = true;
        } }, "Use a different image"),
      });
      $("#sheet-crop .sheet-body").style.padding = "0";
      $("#sheet-crop .sheet-body").style.display = "flex";
    });
  }

  // ---------- Camera ----------
  async function scanWithCamera() {
    return new Promise(async (resolve) => {
      let stop = null;
      const finish = async (val) => { if (stop) await stop(); close("sheet-camera"); resolve(val); };
      sheet("sheet-camera", {
        left: textBtn("Cancel", () => finish(null)),
        title: "Scan barcode",
        body: h("div", { class: "camera-view" }, h("div", { id: "camera-feed" }), h("p", { class: "crop-hint", style: "margin-top:16px" }, "Hold the barcode inside the frame")),
      });
      try { stop = await Barcode.startCamera("camera-feed", (r) => finish(r)); }
      catch { toast("Camera is blocked. Allow camera access for this site in Settings."); finish(null); }
    });
  }
  async function startFromCamera() {
    const r = await scanWithCamera();
    if (!r) return;
    const card = blankCard({ code: r.text, format: r.format });
    toast("Barcode added");
    openEditor(card, { isNew: true, tab: "preview", zone: "logo" });
  }

  // =========================================================
  // Editor
  // =========================================================
  let draft = null, edState = null;

  function openEditor(card, { isNew = false, tab = "preview", zone = null, match = null, applied = null, fromStores = false } = {}) {
    draft = JSON.parse(JSON.stringify(card));
    if (draft.layout === "futuregames") draft.extraValue = studentNumber(draft.extraValue);
    edState = { isNew, tab, zone, touched: false, open: new Set(draft.layout === "futuregames" ? ["extra"] : []), focus: null, match, applied, fromStores };
    if (!isNew) shot = null;
    renderEditor();
  }

  function renderEditor() {
    const seg = h("div", { class: "seg", role: "group", "aria-label": "Editing mode" },
      ["preview", "fields"].map((t) => h("button", { type: "button", "aria-pressed": String(edState.tab === t), onclick: () => { edState.tab = t; renderEditor(); } }, t === "preview" ? "Design" : "Details")));
    const body = edState.tab === "preview" ? designView() : fieldsView();
    sheet("sheet-editor", {
      left: textBtn(edState.fromStores ? "Back" : "Cancel", () => { close("sheet-editor"); shot = null; if (edState.fromStores) openStores(); }),
      title: seg,
      right: textBtn("Save", saveDraft, true),
      body,
    });
  }

  // ----- Design tab: tap the card to edit that part -----
  function designView() {
    const wrap = h("div", { class: "editor-preview" });
    const passHolder = h("div");
    const toolHolder = h("div");
    const paint = () => {
      passHolder.innerHTML = "";
      const p = renderPass(draft, { edit: true, zone: edState.zone });
      p.addEventListener("click", async (e) => {
        // Tapping an empty image or logo spot opens Photos right away
        const up = e.target.closest("[data-upload]")?.dataset.upload;
        if (up === "logo") { edState.zone = "logo"; paint(); paintTool(); await addLogoImage(paint, paintTool); return; }
        if (up != null) { edState.zone = "gallery"; await addGalleryImage(+up); paint(); paintTool(); return; }
        const z = e.target.closest("[data-zone]")?.dataset.zone || "bg";
        edState.zone = z;
        paint(); paintTool();
        if (z === "code" && !draft.code) await barcodeFromScreenshot(paint, paintTool);
      });
      passHolder.append(p);
    };
    const paintTool = () => {
      toolHolder.innerHTML = "";
      toolHolder.append(edState.zone ? toolFor(edState.zone, paint, paintTool) : h("p", { class: "editor-hint" }, "Tap any part of the card to change it"));
    };
    const m = edState.match;
    const matchBar = m ? h("div", { class: "match-bar" },
      h("span", {}, "Looks like ", h("strong", {}, m.name), ". Use its ready-made design?"),
      h("div", { class: "btn-row" },
        h("button", { class: "btn btn--primary btn--small", type: "button", onclick: async () => {
          const keep = { code: draft.code, format: draft.format, number: draft.number, memberName: draft.memberName };
          Object.assign(draft, await templateDesign(m), keep);
          edState.match = null; renderEditor(); toast(m.name + " design applied");
        } }, "Use design"),
        h("button", { class: "btn btn--ghost btn--small", type: "button", onclick: () => { edState.match = null; matchBar.remove(); } }, "Keep mine"))) : null;
    const ap = edState.applied;
    const appliedBar = ap ? h("div", { class: "match-bar" },
      h("span", {}, "Using the ready-made ", h("strong", {}, ap.t.name), " design."),
      h("div", { class: "btn-row" },
        h("button", { class: "btn btn--ghost btn--small", type: "button", onclick: () => {
          Object.assign(draft, ap.own, { code: draft.code, format: draft.format, number: draft.number, memberName: draft.memberName });
          edState.applied = null; renderEditor();
        } }, "Use my screenshot’s look instead"))) : null;
    wrap.append(...[matchBar, appliedBar].filter(Boolean), passHolder, toolHolder);
    paint(); paintTool();
    return wrap;
  }

  const sw = (checked, onchange, label) => h("span", { class: "switch" }, h("input", { type: "checkbox", checked, onchange: (e) => onchange(e.target.checked), "aria-label": label }), h("span"));
  const seg = (options, value, onpick, label) => h("div", { class: "seg seg--full", role: "group", "aria-label": label },
    options.map(([v, l]) => h("button", { type: "button", "aria-pressed": String(v === value), onclick: () => onpick(v) }, l)));

  // ----- Optional fields: hidden behind "Add …" until you need them -----
  // A field shows when it has a value or you just tapped its Add button.
  const OPTIONAL = [
    { key: "memberName", get add() { return isPoster(draft) ? "Add first item" : "Add your name"; }, has: () => draft.memberName, clear: () => { draft.memberName = ""; } },
    { key: "number", get add() { return isPoster(draft) ? "Add second item" : "Add member number"; }, has: () => draft.number, clear: () => { draft.number = ""; draft.numberLabel = "Member number"; } },
    { key: "extra", get add() { return draft.layout === "futuregames" ? "Add card number" : isPoster(draft) ? "Add bottom line" : "Add a third item"; }, has: () => draft.extraValue || draft.extraLabel, clear: () => { draft.extraLabel = ""; draft.extraValue = ""; } },
    { key: "header", get add() { return draft.layout === "futuregames" ? "Add discount date" : "Add top right info"; }, has: () => draft.headerValue || draft.headerLabel, clear: () => { draft.headerLabel = ""; draft.headerValue = ""; } },
    { key: "notes", add: "Add notes", has: () => draft.notes, clear: () => { draft.notes = ""; }, detailsOnly: true },
    { key: "expires", add: "Add expiry date", has: () => draft.expires, clear: () => { draft.expires = ""; }, detailsOnly: true },
  ];
  const isOpen = (o) => !!o.has() || edState.open.has(o.key);
  function optionalFields(render, { detailsOnly = true, onChange } = {}) {
    const list = OPTIONAL.filter((o) => (detailsOnly || !o.detailsOnly) && !(draft.layout === "futuregames" && o.key === "number"));
    const shown = list.filter(isOpen), hidden = list.filter((o) => !isOpen(o));
    const removeBtn = (o) => h("button", { class: "field-remove", type: "button", "aria-label": "Remove", onclick: (e) => {
      e.preventDefault(); o.clear(); edState.open.delete(o.key); onChange?.(); renderEditor(); } }, "Remove");
    return [
      shown.length || draft.layout === "futuregames" ? h("div", { class: "group" },
        draft.layout === "futuregames" ? render("student") : null,
        shown.map((o) => render(o.key, removeBtn(o)))) : null,
      hidden.length ? h("div", { class: "add-chips" }, hidden.map((o) => h("button", { class: "add-chip", type: "button", onclick: () => {
        edState.open.add(o.key); edState.focus = o.key; renderEditor(); } }, "+ " + o.add.replace(/^Add (\w)/, (m, c) => c.toUpperCase())))) : null,
    ];
  }
  function focusPending() {
    const k = edState.focus; if (!k) return; edState.focus = null;
    setTimeout(() => $(`#sheet-editor [data-opt="${k}"] input, #sheet-editor [data-opt="${k}"] textarea`)?.focus(), 60);
  }

  // Add an image to one of the bottom image spots (0 = large/big, 1 and 2 = small)
  async function addGalleryImage(i) {
    const f = await pickImage(); if (!f) return false;
    draft.gallery = [...(draft.gallery || [])]; while (draft.gallery.length < 3) draft.gallery.push(null);
    draft.gallery[i] = await fitPhoto(f, i > 0 ? [480, 480] : [1035, 1035]);
    return true;
  }
  // Add a logo image; if only the name was showing, show the logo next to it
  async function addLogoImage(paint, paintTool) {
    if (brandMode(draft) === "name") { draft.brandMode = "logo+name"; delete draft.showName; }
    await logoFile(paint, paintTool);
  }

  // A ready-made logo file (e.g. a PNG from the store's site): no cropping needed
  async function logoFile(paint, paintTool) {
    const f = await pickImage(); if (!f) return;
    draft.logo = draft.logoSrc = await cleanLogo(f); draft.logoFrom = null;
    draft.logoRemoveBg = false; draft.logoTint = "original";
    paint?.(); paintTool?.();
    toast("Logo added");
  }

  // Reads the barcode, and fills in your name and member number if the screenshot shows them
  async function barcodeFromScreenshot(paint, paintTool) {
    const f = await pickImage(); if (!f) return;
    toast("Reading your screenshot…", 15000);
    const c = await Img.fromFile(f);
    const [r, text] = await Promise.all([Barcode.fromCanvas(c).catch(() => null), readText(c).catch(() => "")]);
    const info = cardInfo(text);
    const added = [];
    if (r) { draft.code = r.text; draft.format = r.format; added.push("barcode"); }
    if (info.name && !draft.memberName) { draft.memberName = info.name; added.push("name"); }
    if (info.number && !draft.number) {
      draft.number = info.number; if (info.label) draft.numberLabel = info.label;
      added.push((info.label || "member number").toLowerCase());
    }
    if (draft.code) {
      const digits = (t) => (t || "").replace(/\D/g, "");
      draft.altText = draft.number ? (digits(draft.code) === digits(draft.number) ? "code" : "none") : (draft.format === "qr" ? "none" : "code");
    }
    paint(); paintTool();
    if (added.length) toast("Added your " + added.join(", ").replace(/, ([^,]*)$/, " and $1"));
    else toast("No barcode found in that image. Try a sharper screenshot, or type the number.", 4200);
  }

  function toolFor(zone, paint, paintTool) {
    const tool = (title, ...content) => h("div", { class: "tool" }, h("div", { class: "tool-title" }, title), ...content);
    const reprocessLogo = async () => {
      if (!draft.logoSrc) return;
      draft.logo = await Img.processLogo(draft.logoSrc, { removeBg: draft.logoRemoveBg, tolerance: draft.logoTolerance, tint: draft.logoTint });
      paint();
    };
    const cropInto = async (kind) => {
      if (!shot) { const f = await pickImage(); if (!f) return; await loadShot(f); draft.suggested = shot.palette; }
      const r = await cropFrom(kind, { initial: kind === "logo" ? shot.logoRect : shot.bannerRect });
      if (!r) return;
      if (kind === "logo") await applyLogoCrop(draft, r); else applyBannerCrop(draft, r);
      paint(); paintTool();
    };
    const newImage = async (kind) => {
      const f = await pickImage(); if (!f) return;
      await loadShot(f); draft.suggested = shot.palette;
      const r = await cropFrom(kind);
      if (!r) return;
      if (kind === "logo") await applyLogoCrop(draft, r); else applyBannerCrop(draft, r);
      paint(); paintTool();
    };

    if (zone === "logo") {
      return tool("Logo",
        h("div", { class: "btn-row" },
          h("button", { class: "btn btn--secondary btn--small", type: "button", onclick: () => openLogoPicker(async (t) => {
            const src = await templateLogo(t);
            const tint = t.logoTint ? autoTint(draft.bg) : "original";
            draft.logoSrc = src; draft.logoTint = tint; draft.logoRemoveBg = false; draft.logoFrom = t.name;
            draft.logo = tint !== "original" ? await Img.processLogo(src, { removeBg: false, tint }) : src;
            if (!draft.name) draft.name = t.name;
            paint(); paintTool();
          }) }, "Store logos"),
          shot ? h("button", { class: "btn btn--secondary btn--small", type: "button", onclick: () => cropInto("logo") }, shot.logoRect ? "Adjust crop" : "From your screenshot") : null,
          null),
        h("div", { class: "tool-row", style: "display:flex;gap:8px;align-items:center" },
          h("span", { style: "flex:1" }, "Logo image"),
          h("button", { class: "btn btn--secondary btn--small", type: "button", onclick: () => addLogoImage(paint, paintTool) }, draft.logo ? "Replace" : "Add"),
          draft.logo ? h("button", { class: "btn btn--danger btn--small", type: "button", onclick: () => { draft.logo = draft.logoSrc = null; paint(); paintTool(); } }, "Remove") : null),
        draft.logoSrc ? [
          h("div", { class: "tool-row" }, h("label", {}, "Remove background"), sw(draft.logoRemoveBg, (v) => { draft.logoRemoveBg = v; reprocessLogo(); paintTool(); }, "Remove background")),
          draft.logoRemoveBg ? h("div", { class: "tool-row", style: "display:block" },
            h("label", { class: "swatch-label", style: "display:block" }, "Strength"),
            h("input", { type: "range", min: 4, max: 60, value: draft.logoTolerance, "aria-label": "Background removal strength",
              onchange: (e) => { draft.logoTolerance = +e.target.value; reprocessLogo(); } })) : null,
          h("div", { class: "tool-row", style: "display:block" },
            h("div", { class: "swatch-label" }, "Logo color"),
            seg([["original", "Original"], ["white", "White"], ["black", "Black"]], draft.logoTint, (v) => { draft.logoTint = v; reprocessLogo(); paintTool(); }, "Logo color")),
        ] : null,
        h("div", { class: "tool-row", style: "display:block" },
          h("div", { class: "swatch-label" }, "Show"),
          seg([["logo", "Logo"], ["logo+name", "Logo and name"], ["name", "Name only"]], brandMode(draft), (v) => { draft.brandMode = v; delete draft.showName; paint(); paintTool(); }, "What to show in the top left")),
        h("div", { class: "tool-row", style: "display:block" },
          h("div", { class: "swatch-label" }, "Store name"),
          h("input", { class: "input-solo", value: draft.name, placeholder: "e.g. Clas Ohlson", oninput: (e) => { draft.name = e.target.value; paint(); } })),
        draft.logo && draft.name.trim() ? h("p", { class: "note" }, `New ${draft.name.trim()} cards will get this logo automatically.`) : null,
      );
    }
    if (zone === "gallery") {
      const slotBtn = (i, label) => h("div", { class: "tool-row", style: "display:flex;gap:8px;align-items:center" },
        h("span", { style: "flex:1" }, label),
        h("button", { class: "btn btn--secondary btn--small", type: "button", onclick: async () => {
          if (await addGalleryImage(i)) { paint(); paintTool(); }
        } }, (draft.gallery || [])[i] ? "Replace" : "Add"),
        (draft.gallery || [])[i] ? h("button", { class: "btn btn--danger btn--small", type: "button", onclick: () => { draft.gallery[i] = null; paint(); paintTool(); } }, "Remove") : null);
      const one = draft.galleryMode === "one";
      const badge = draft.layout === "futuregames" && !one;
      return tool(badge ? "Student badge" : draft.layout === "futuregames" ? "Right-side images" : "Bottom images",
        h("div", { class: "tool-row", style: "display:block" },
          seg([["three", "Three images"], ["one", "One big image"]], one ? "one" : "three", (v) => { draft.galleryMode = v; paint(); paintTool(); }, "Image layout")),
        badge ? [slotBtn(0, "Main logo"), slotBtn(1, "Left logo"), slotBtn(2, "Right logo")] : one ? slotBtn(0, "Big image") : [slotBtn(0, "Large image"), slotBtn(1, "Small image, left"), slotBtn(2, "Small image, right")],
        h("p", { class: "note" }, (one ? "Your image is shown whole, as large as fits. " : "") + "Tap an empty spot on the card to add an image. iPhones before iOS 27 show a plain card without the images."));
    }
    if (zone === "fields") {
      focusPending();
      return tool("Member info",
        ...optionalFields((key, remove) => optionalField(key, remove, paint), { detailsOnly: false }),
        h("p", { class: "note" }, draft.layout === "futuregames"
          ? "The discount date appears above the badge. Set the Wallet expiry separately under Details. The full card number appears on the pass."
          : isPoster(draft)
          ? "Poster cards have the fields Apple's poster layout shows: one item top right, two items side by side at the bottom, and one line under them. Notes and expiry date are under Details."
          : "Laid out exactly like your Apple Wallet card: the first item large in the middle, the next one below it. Notes and expiry date are under Details.")
      );
    }
    if (zone === "code") {
      const f = Barcode.FORMATS[draft.format];
      return tool("Barcode",
        h("div", { class: "btn-row" },
          h("button", { class: "btn btn--secondary btn--small", type: "button", onclick: async () => {
            const r = await scanWithCamera(); if (r) { draft.code = r.text; draft.format = r.format; paint(); paintTool(); toast("Barcode added"); }
          } }, "Scan with camera"),
          h("button", { class: "btn btn--secondary btn--small", type: "button", onclick: () => barcodeFromScreenshot(paint, paintTool) }, "From a screenshot")),
        h("div", { class: "tool-stack", style: "margin-top:12px" },
          h("input", { class: "input-solo", value: draft.code, placeholder: "Barcode number or text", inputmode: "text", "aria-label": "Barcode", oninput: (e) => { draft.code = e.target.value.trim(); paint(); } }),
          h("select", { class: "input-solo", "aria-label": "Barcode format", onchange: (e) => { draft.format = e.target.value; paint(); paintTool(); } },
            Object.entries(Barcode.FORMATS).map(([k, v]) => h("option", { value: k, selected: k === draft.format }, v.label)))),
        h("div", { style: "margin-top:12px" },
          h("div", { class: "swatch-label" }, "Text under the barcode"),
          seg([["code", "What it contains"], ["number", "Member number"], ["none", "Nothing"]],
            draft.altText || (draft.showCode === false ? "none" : "code"), (v) => { draft.altText = v; paint(); paintTool(); }, "Text under the barcode")),
        draft.code && draft.number && draft.code.replace(/\D/g, "") !== draft.number.replace(/\D/g, "")
          ? h("p", { class: "note" }, "This barcode holds different text than your member number. That’s normal for many store apps, whose codes carry their own ID.") : null,
        null
      );
    }
    const setBg = (c) => {
      draft.bg = c;
      // Keep text readable: a fixed text color with too little contrast goes back to automatic
      if (draft.fg && draft.fg !== "auto") {
        const L1 = Color.luminance(c), L2 = Color.luminance(draft.fg);
        if ((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05) < 3) draft.fg = "auto";
      }
      // A white logo on a light card (or black on dark) switches to the version that shows
      if (draft.logoSrc && draft.logoTint !== "original") {
        const tint = autoTint(c);
        if (tint !== draft.logoTint) {
          draft.logoTint = tint;
          Img.processLogo(draft.logoSrc, { removeBg: draft.logoRemoveBg, tolerance: draft.logoTolerance, tint }).then((l) => { draft.logo = l; paint(); });
        }
      }
    };
    if (zone === "bg") {
      const swatches = (list, label) => list?.length ? h("div", { style: "margin-bottom:16px" }, h("div", { class: "swatch-label" }, label),
        h("div", { class: "swatches" }, list.map((c) => h("button", { class: "swatch", type: "button", role: "radio", "aria-checked": String(c.toLowerCase() === draft.bg.toLowerCase()), "aria-label": c, style: `background:${c}`,
          onclick: () => { setBg(c); paint(); paintTool(); } })))) : null;
      return tool("Background",
        swatches(draft.suggested, "From your screenshot"),
        h("div", { style: "margin-bottom:16px" },
          h("div", { class: "swatch-label" }, "Colors"),
          h("div", { class: "swatches" },
            PALETTE.map((c) => h("button", { class: "swatch", type: "button", role: "radio", "aria-checked": String(c.toLowerCase() === draft.bg.toLowerCase()), "aria-label": c, style: `background:${c}`,
              onclick: () => { setBg(c); paint(); paintTool(); } })),
            h("label", { class: "swatch swatch--custom", "aria-label": "Custom color" },
              h("input", { type: "color", value: draft.bg, oninput: (e) => { draft.bg = e.target.value; paint(); }, onchange: (e) => { setBg(e.target.value); paint(); } })))),
        draft.layout === "starter" ? h("div", { style: "margin-bottom:16px" },
          h("div", { class: "swatch-label" }, "Background art"),
          seg([["arc", "White arc"], ["none", "Plain"]], draft.art === "arc" ? "arc" : "none", (v) => { draft.art = v; paint(); paintTool(); }, "Background art")) : null,
        h("div", { class: "swatch-label" }, "Text color"),
        seg([["auto", "Automatic"], ["#FFFFFF", "White"], ["#111111", "Black"]], draft.fg, (v) => { draft.fg = v; paint(); paintTool(); }, "Text color")
      );
    }
    return h("div");
  }

  // One optional field, with its label row and a Remove button
  function optionalField(key, remove, onInput) {
    const inp = (k, label, attrs = {}) => h("label", { class: "field" },
      h("span", { class: "field-label field-label--row" }, h("span", {}, label), k === attrs.removeOn ? remove : null),
      h("input", { value: draft[k] || "", oninput: (e) => { draft[k] = e.target.value; onInput?.(); }, ...attrs, removeOn: null }));
    if (key === "student") return h("div", { "data-opt": key },
      h("div", { class: "field-pair field-pair--wide-first" },
        inp("studentId", "Student ID", { placeholder: "0001 2345", maxlength: 20 }),
        inp("term", "Academic term", { placeholder: "HT 2026", maxlength: 22 })),
      inp("campus", "Campus", { value: studentCampus(draft), placeholder: "Campus name" }));
    if (key === "memberName") return h("div", { class: "field-pair field-pair--wide-first", "data-opt": key },
      inp("memberName", draft.layout === "starter" ? "First item" : "Name on card", { placeholder: "Your name" }), inp("nameLabel", "Label", { placeholder: "Name", removeOn: "nameLabel" }));
    if (key === "number") return h("div", { class: "field-pair field-pair--wide-first", "data-opt": key },
      inp("number", draft.layout === "starter" ? "Second item" : "Number", { inputmode: draft.layout === "starter" ? "text" : "numeric", placeholder: "1234 5678" }), inp("numberLabel", "Label", { placeholder: "Member number", removeOn: "numberLabel" }));
    if (key === "extra" && draft.layout === "futuregames") return h("div", { "data-opt": key },
      inp("extraValue", "Card number", { placeholder: "1234 5678 9000 1234", removeOn: "extraValue" }));
    if (key === "extra" && isPoster(draft)) return h("div", { "data-opt": key }, inp("extraValue", "Bottom line", { placeholder: "Family pass", removeOn: "extraValue" }));
    if (key === "extra") return h("div", { class: "field-pair field-pair--wide-first", "data-opt": key },
      inp("extraValue", "Third item", { placeholder: "Gold" }), inp("extraLabel", "Label", { placeholder: "Level", removeOn: "extraLabel" }));
    if (key === "header" && draft.layout === "futuregames") return h("div", { "data-opt": key },
      inp("headerValue", "Discounts valid thru", { placeholder: "ÅÅÅÅ-MM-DD", removeOn: "headerValue" }));
    if (key === "header") return h("div", { class: "field-pair", "data-opt": key },
      inp("headerLabel", "Top right label", { placeholder: "Level" }), inp("headerValue", "Value", { placeholder: "Gold", removeOn: "headerValue" }));
    if (key === "notes") return h("label", { class: "field", "data-opt": key },
      h("span", { class: "field-label field-label--row" }, h("span", {}, "Notes on the back"), remove),
      h("textarea", { placeholder: "Customer service number, PIN hint, anything useful", oninput: (e) => { draft.notes = e.target.value; } }, draft.notes || ""));
    if (key === "expires") return h("div", { "data-opt": key }, inp("expires", "Expires", { type: "date", removeOn: "expires" }));
    return null;
  }

  // ----- Details tab: just the essentials, the rest behind "Add …" -----
  function fieldsView() {
    focusPending();
    const inp = (key, label, attrs = {}) => h("label", { class: "field" }, h("span", { class: "field-label" }, label),
      h("input", { value: draft[key] || "", oninput: (e) => { draft[key] = e.target.value; }, ...attrs }));
    return h("div", {},
      h("div", { class: "section-label" }, "Card"),
      h("div", { class: "group" },
        inp("name", "Store name", { placeholder: "e.g. Clas Ohlson", id: "f-name" }),
        inp("code", "Barcode number or text", { placeholder: "Scan or type it in Design", inputmode: "text" }),
        h("label", { class: "field" }, h("span", { class: "field-label" }, "Barcode type"),
          h("select", { onchange: (e) => { draft.format = e.target.value; } }, Object.entries(Barcode.FORMATS).map(([k, v]) => h("option", { value: k, selected: k === draft.format }, v.label))))),
      h("div", { class: "section-label" }, "More details"),
      ...optionalFields((key, remove) => optionalField(key, remove)),
      h("p", { class: "section-note" }, "Colors and logo are under Design.")
    );
  }

  async function saveDraft() {
    if (!draft.name.trim()) {
      toast("Add a store name");
      edState.tab = "fields"; renderEditor();
      setTimeout(() => $("#f-name")?.focus(), 50);
      return;
    }
    draft.name = draft.name.trim();
    draft.updated = Date.now();
    if (draft.logo && TEMPLATES.some((t) => t.name === draft.name) && storeLogos[draft.name] !== draft.logo) {
      storeLogos[draft.name] = draft.logo; await saveStoreLogos(); // next card from this store gets it
    }
    const i = cards.findIndex((c) => c.id === draft.id);
    if (i >= 0) cards[i] = draft; else cards.push(draft);
    await saveCards();
    close("sheet-editor");
    shot = null;
    renderHome();
    toast(i >= 0 ? "Card saved" : "Card added");
    if (i < 0) openDetail(draft.id);
    else if ($("#sheet-detail").open) openDetail(draft.id);
  }

  // =========================================================
  // Detail
  // =========================================================
  let wakeLock = null;
  const awake = async (on) => {
    try {
      if (on && "wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
      else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch {}
  };

  function openDetail(id) {
    const c = cards.find((x) => x.id === id);
    if (!c) return;
    c.used = Date.now(); saveCards();

    const walletBtn = h("button", { class: "btn btn--primary btn--block", type: "button", onclick: () => relayUrl() ? signAndAdd(c, walletBtn) : openWallet(c) }, icon(ICONS.wallet), relayUrl() ? "Create pass" : "Add to Apple Wallet");
    const d = sheet("sheet-detail", {
      left: textBtn("Done", () => close("sheet-detail")),
      title: c.name,
      right: textBtn("Edit", () => openEditor(c, { tab: "preview" }), true),
      body: h("div", {},
        renderPass(c),
        h("p", { class: "detail-hint" }, "Turn up the brightness if the scanner struggles."),
        h("div", { class: "detail-actions" }, walletBtn,
          c.code ? h("button", { class: "btn btn--secondary btn--block", type: "button", onclick: async () => {
            try { await navigator.clipboard.writeText(c.number || c.code); toast("Number copied"); } catch { toast("Couldn’t copy on this device"); }
          } }, "Copy number") : null,
          h("button", { class: "btn btn--secondary btn--block", type: "button", onclick: () => openShare(c) }, icon(ICONS.share), "Share")),
        c.notes ? [h("div", { class: "section-label" }, "Notes"), h("div", { class: "group", style: "padding:14px 16px;white-space:pre-wrap" }, c.notes)] : null,
        c.expires ? h("p", { class: "section-note" }, `Expires ${new Date(c.expires + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}`) : null,
        h("button", { class: "btn btn--danger btn--block", type: "button", style: "margin-top:24px", onclick: async () => {
          if (!confirm(`Delete ${c.name}? This can’t be undone.`)) return;
          cards = cards.filter((x) => x.id !== c.id); await saveCards();
          close("sheet-detail"); renderHome(); toast("Card deleted");
        } }, "Delete card")
      ),
    });
    awake(true);
    d.addEventListener("close", () => awake(false), { once: true });
  }

  // ---------- Apple Wallet, signed for free ----------
  // Your design goes to a tiny relay (a free Cloudflare Worker, see worker/worker.js),
  // which asks the free walletmcppass.com service to sign it. Safari then opens
  // Apple's own "Add to Apple Wallet" screen. Nothing else to do.
  const SIGNING_RELAY = "https://cardfolio-relay.patricia-lundgren.workers.dev/";
  const relayUrl = () => settings.relayUrl || SIGNING_RELAY;

  const WALLET_FORMAT = { qr: "QR", pdf417: "PDF417", aztec: "Aztec" };
  async function pngB64(c) { return c.toDataURL("image/png").split(",")[1]; }
  async function fitImage(url, maxW, maxH) {
    const img = await Img.loadURL(url);
    const s = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
    const cv = Img.canvasOf(img.naturalWidth * s, img.naturalHeight * s);
    const x = cv.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, cv.width, cv.height);
    return cv;
  }
  // ---------- iOS 27 poster pass ----------
  // Measured from Apple's Poster Generic diagram (developer.apple.com/documentation/walletpasses/
  // creating-a-poster-generic-pass), in points on a 358 x 495 pt pass face:
  //   logo top left (max 126 x 30 pt), one header field top right,
  //   a panel from 376.5 pt to the bottom with up to two primary fields in a row (left and right),
  //   and one footer line under them. Fonts: header label bold 14.5 pt, header value mono 14.5 pt,
  //   primary label mono 13 pt, primary value mono 16 pt, footer mono 13 pt. Text inset 17.5 pt.
  // Apple allows more fields (four primary, two footer), but doesn't show where they go,
  // so Cardfolio only offers the ones in the diagram. The preview (.pass--poster) uses these numbers.
  const POSTER = { W: 358, H: 495, panel: 376.5, img: { x: 22, y: 66, w: 314, h: 298 },
    // Background art "arc": a white circle centred on the top left corner, radius 366 pt,
    // over the card color. From Patricia's Figma design (Brain dump, "Blue background").
    arc: { r: 366, color: "#FFFFFF" },
    // Three images: one 75 x 65 pt, two 37.5 x 28.5 pt side by side under it, at 26, 211 pt (same design)
    trio: { x: 26, y: 211, big: [75, 65], gap: 6.5, small: [37.5, 28.5] } };
  const isPoster = (c) => c.layout === "starter" || c.layout === "futuregames";
  const posterLabel = (c, fg) => c.layout === "futuregames" && c.bg === "#171719" && fg === "#FFFFFF"
    ? "#D1D1D6" : Color.mix(fg, c.bg, 0.35);
  // Where the bottom images sit inside the picture, in pt (above the panel, clear of the edges)
  // Earlier versions stored only dots. Ask for the number again in the editor.
  const studentNumber = (value) => /^[•\s]+$/.test(value) ? "" : value;
  function posterSlots(c, edit = false) {
    if (c.layout === "futuregames") {
      if (c.galleryMode === "one") return [[222, 171, 118, 152, 13]];
      const [, left, right] = c.gallery || [];
      const top = edit || left || right ? 232 : 272;
      const single = !edit && (!left || !right);
      return [[252, top, 80, 69, 0], [single ? 274 : 252, 313, 36, 28, 0], [single ? 274 : 296, 313, 36, 28, 0]];
    }
    const { x, y, w, h: hh } = POSTER.img;
    if (c.galleryMode === "one") return [[x, y, w, hh, 14]];
    if (c.art === "arc") {
      const t = POSTER.trio, sy = t.y + t.big[1] + t.gap;
      return [[t.x, t.y, t.big[0], t.big[1], 8], [t.x, sy, t.small[0], t.small[1], 6], [t.x + t.small[0], sy, t.small[0], t.small[1], 6]];
    }
    const cw = 107, big = cw * 2 / 3, small = (cw - 6) / 2, sh = small * 2 / 3, left = x + w - cw, top = y + hh - (big + 6 + sh);
    return [[left, top, cw, big, 14], [left, top + big + 6, small, sh, 10], [left + small + 6, top + big + 6, small, sh, 10]];
  }
  // Keep the date anchored to the badge even when empty rows collapse.
  function studentBadgeTop(c, edit) {
    if (c.galleryMode === "one") return 171;
    const [main, left, right] = c.gallery || [];
    if (edit || (main && (left || right))) return 224;
    return main ? 264 : left || right ? 305 : 224;
  }
  const discountLabel = (c) => !c.headerLabel || c.headerLabel === "GILTIGT TILL"
    ? "DISCOUNTS VALID THRU" : c.headerLabel.toUpperCase();

  // Wallet has one native header. Draw the term and discount date in the artwork
  // and include their text in the pass details as well.
  function drawFuturegames(ctx, c, scale, edit = false) {
    ctx.save();
    ctx.scale(scale, scale);
    ctx.fillStyle = ink(c);
    ctx.globalAlpha = 0.08;
    ctx.fill(new Path2D("M-61 99H-6L67 189L140 99H195L95 220L196 341H139L67 251L-6 341H-62L39 220Z"));
    ctx.globalAlpha = 1;
    const top = studentBadgeTop(c, edit);
    const fg = ink(c);
    const label = posterLabel(c, fg);
    ctx.textAlign = "right";
    const line = (value, x, y, size, color, width, weight) => {
      ctx.font = `${weight} ${size}px -apple-system, "SF Pro Text", system-ui, sans-serif`;
      ctx.fillStyle = color;
      ctx.fillText(value, x, y, width);
    };
    if (c.term) line(c.term, 340, c.studentId || edit ? 62 : 31, 12, label, 166, 600);
    if (c.headerValue) {
      const [x, , width] = posterSlots(c, edit)[0];
      const center = x + width / 2;
      ctx.textAlign = "center";
      line(discountLabel(c), center, top - 29, 8.25, label, 94, 500);
      line(c.headerValue, center, top - 8, 20.5, fg, 108, 400);
    }
    const badge = c.galleryMode !== "one";
    const [main, left, right] = c.gallery || [];
    if (badge && (edit || main || left || right)) {
      // Keep the bottom edge fixed and collapse unused rows on the finished pass.
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.roundRect(244, top, 96, 349 - top, 9);
      ctx.fill();
      ctx.fillStyle = "#E5E5EA";
      if (top === 224) ctx.fillRect(252, 307, 80, 0.6);
      if (edit || (left && right)) ctx.fillRect(292, 315, 0.6, 24);
    }
    if (edit) posterSlots(c, edit).forEach(([x, y, w, h, r], i) => {
      if (c.gallery?.[i]) return;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r || 4);
      ctx.fillStyle = badge ? "#F2F2F7" : "#29292C";
      ctx.fill();
      ctx.strokeStyle = "#86868B";
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.translate(x + w / 2, y + h / 2);
      if (i) ctx.scale(0.48, 0.48);
      ctx.fillStyle = "#909094";
      ctx.fill(new Path2D("M-19 12L-6 -6L3 5L8 -1L19 12Z"));
      ctx.beginPath();
      ctx.arc(12, -9, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    ctx.restore();
  }
  // The picture Wallet shows behind the pass: drawn at the pass face's own shape (358 x 495 pt),
  // so Wallet has nothing to crop. Card color, the divider, and the images.
  async function posterBackground(c, K = 3) {
    const W = Math.round(POSTER.W * K), H = Math.round(POSTER.H * K);
    const cv = Img.canvasOf(W, H), x = cv.getContext("2d");
    x.fillStyle = c.bg; x.fillRect(0, 0, W, H);
    if (c.layout === "futuregames") drawFuturegames(x, c, K);
    x.imageSmoothingQuality = "high";
    if (c.art === "arc") { x.fillStyle = POSTER.arc.color; x.beginPath(); x.arc(0, 0, POSTER.arc.r * K, 0, Math.PI * 2); x.fill(); }
    const g = c.gallery || [];
    const slots = posterSlots(c);
    for (let i = 0; i < slots.length; i++) {
      if (!g[i]) continue;
      const [dx, dy, dw, dh, r] = slots[i].map((v) => v * K);
      const img = await Img.loadURL(g[i]);
      // Fit the whole image inside its box (by width or height, whichever fits), centered
      const s = Math.min(dw / img.naturalWidth, dh / img.naturalHeight);
      const iw = img.naturalWidth * s, ih = img.naturalHeight * s, ix = dx + (dw - iw) / 2, iy = dy + (dh - ih) / 2;
      x.save(); x.beginPath(); x.roundRect(ix, iy, iw, ih, Math.min(r, iw / 4, ih / 4)); x.clip();
      x.drawImage(img, ix, iy, iw, ih);
      x.restore();
    }
    return pngB64(cv);
  }
  // The logo image (logo, name, or both), drawn by Cardfolio so it's sharp and its size is known:
  // Wallet scales it into the 126 x 30 pt logo spot. The preview shows this exact image.
  async function brandMark(c, w, hh) {
    const mode = brandMode(c), fg = ink(c);
    const useLogo = mode !== "name" && c.logo, useText = mode !== "logo" || !c.logo;
    const cv = Img.canvasOf(w, hh), x = cv.getContext("2d");
    x.imageSmoothingQuality = "high";
    let cur = 0;
    if (useLogo) {
      const img = await Img.loadURL(c.logo);
      const s = Math.min(hh / img.naturalHeight, (useText ? w * 0.45 : w) / img.naturalWidth);
      const lw = img.naturalWidth * s, lh = img.naturalHeight * s;
      x.drawImage(img, 0, (hh - lh) / 2, lw, lh);
      cur = lw + (useText ? hh * 0.25 : 0);
    }
    if (useText) {
      let size = hh * 0.62;
      const font = (px) => `600 ${px}px -apple-system, "SF Pro Text", "Helvetica Neue", system-ui, sans-serif`;
      x.font = font(size);
      const text = c.name || "Card", room = w - cur;
      let tw = x.measureText(text).width;
      if (tw > room) { size *= room / tw; x.font = font(size); tw = room; }
      x.fillStyle = fg; x.textBaseline = "middle";
      x.fillText(text, cur, hh / 2);
      cur += tw;
    }
    const out = Img.canvasOf(Math.max(hh, Math.ceil(cur)), hh);
    out.getContext("2d").drawImage(cv, 0, 0);
    return out.toDataURL("image/png");
  }
  // Cache the logo image for the preview, so typing stays fast
  const markCache = new Map();
  function previewMark(c, img) {
    const key = [brandMode(c), c.name, ink(c), c.logo ? c.logo.length + c.logo.slice(-40) : ""].join("|");
    if (markCache.has(key)) { img.src = markCache.get(key); return; }
    brandMark(c, 378, 90).then((u) => { markCache.set(key, u); img.src = u; });
  }
  // The fields exactly as the poster shows them
  // Cards saved before the campus field was introduced also use Stockholm.
  const studentCampus = (c) => c.campus ?? "Stockholm";
  function posterFields(c) {
    const footer = c.layout === "futuregames" ? studentNumber(c.extraValue) : c.extraValue;
    return {
      header: c.layout === "futuregames"
        ? (c.studentId ? { key: "student-id", label: "STUDENT ID", value: c.studentId } : null)
        : (c.headerValue ? { key: "header", label: c.headerLabel || "", value: c.headerValue } : null),
      primary: [
        c.memberName ? { key: "name", label: c.nameLabel || "", value: c.memberName } : null,
        c.layout === "futuregames"
          ? (studentCampus(c) ? { key: "campus", label: "CAMPUS", value: studentCampus(c) } : null)
          : (c.number ? { key: "number", label: c.numberLabel || "", value: c.number } : null),
      ].filter(Boolean),
      footer: footer ? { key: "footer", value: footer } : null,
    };
  }
  function renderPoster(c, { edit, zone, pristine }) {
    const fg = ink(c), f = posterFields(c);
    const student = c.layout === "futuregames";
    const el = h("div", {
      class: "pass pass--poster" + (student ? " pass--futuregames" : "") + (edit ? " pass--edit" : "") + (pristine ? " pass--pristine" : "") + (edit && zone === "bg" ? " is-bg-active" : ""),
      style: `--bg:${c.bg};--fg:${fg};--label:${posterLabel(c, fg)}`,
    });
    const z = (name, cls) => ({ ...(edit ? { "data-zone": name } : {}), class: cls + (edit && zone === name ? " is-active" : "") });
    const at = (x, y, w, hh) => `left:calc(var(--pt) * ${x});top:calc(var(--pt) * ${y});` + (w ? `width:calc(var(--pt) * ${w});` : "") + (hh ? `height:calc(var(--pt) * ${hh});` : "");
    // Logo spot: 126 x 30 pt, top left
    const mark = h("img", { class: "poster-mark", alt: c.name || "Logo" });
    previewMark(c, mark);
    const logoAdd = edit && brandMode(c) !== "name" && !c.logo
      ? h("span", { class: "poster-logo-add", "data-upload": "logo", role: "button", "aria-label": "Add logo image" }, icon(ICONS.photo)) : null;
    el.append(h("div", { ...z("logo", "poster-logo"), style: at(13, 14, 126, 30) }, logoAdd, mark));
    // Header field, top right
    if (f.header || (edit && (student || zone === "fields"))) el.append(h("div", student ? z("fields", "poster-header") : { class: "poster-header" },
      h("div", { class: "poster-header-label" }, (f.header?.label || (student ? "STUDENT ID" : "")).toUpperCase()),
      h("div", { class: "poster-header-value" }, f.header?.value || (student ? "—" : ""))));
    // (a child element, so --pt measures against the card's width)
    if (c.art === "arc") el.prepend(h("div", { class: "poster-art", "aria-hidden": "true", style: `background-image:radial-gradient(circle at 0 0, ${POSTER.arc.color} calc(var(--pt) * ${POSTER.arc.r}), transparent calc(var(--pt) * ${POSTER.arc.r} + 1px))` }));
    if (student) {
      const art = Img.canvasOf(POSTER.W * 3, POSTER.H * 3);
      art.className = "poster-art";
      art.setAttribute("aria-hidden", "true");
      drawFuturegames(art.getContext("2d"), c, 3, edit);
      el.prepend(art);
      if (c.headerValue) el.append(h("div", { ...z("fields", "poster-discount"),
        style: at(202, studentBadgeTop(c, edit) - 46, 142, 46),
        role: "group", "aria-label": discountLabel(c) + " " + c.headerValue }));
      if (c.term) el.append(h("div", { ...z("fields", "poster-term"),
        style: at(174, c.studentId || edit ? 46 : 14, 170, 22),
        role: "group", "aria-label": "Academic term " + c.term }));
    }
    // Images, exactly where they are in the picture
    const g = c.gallery || [];
    if (edit || g.some(Boolean)) {
      // The tappable area is just around the image spots
      const sl = posterSlots(c, edit);
      const gx = Math.min(...sl.map((r) => r[0])), gy = Math.min(...sl.map((r) => r[1]));
      const gw = Math.max(...sl.map((r) => r[0] + r[2])) - gx, gh = Math.max(...sl.map((r) => r[1] + r[3])) - gy;
      const box = h("div", { ...z("gallery", "poster-gallery"), style: at(gx, gy, gw, gh) });
      sl.forEach(([sx, sy, sw, sh], i) => box.append(h("div", { class: "pass-shot" + (g[i] ? " has-img" : ""), style: at(sx - gx, sy - gy, sw, sh), ...(edit && !g[i] ? { "data-upload": String(i), role: "button", "aria-label": "Add image" } : {}) },
        g[i] ? h("img", { src: g[i], alt: "" }) : edit && !student ? icon(ICONS.photo) : null)));
      el.append(box);
    }
    // Bottom panel: up to two items in a row, then one line
    const item = (p, right) => h("div", { class: "poster-item" + (right ? " poster-item--right" : "") },
      h("div", { class: "poster-item-label" }, p.label), h("div", { class: "poster-item-value" }, p.value));
    el.append(h("div", { ...z("fields", "poster-panel") },
      h("div", { class: "poster-row" }, f.primary.map((p, i) => item(p, i === 1 || p.key === "campus"))),
      f.footer ? h("div", { class: "poster-footer" }, f.footer.value) : null,
      edit && !f.primary.length && !f.footer ? h("div", { class: "member-empty" }, "Tap to add your text") : null));
    return el;
  }

  async function passArgs(c) {
    const fg = ink(c);
    const args = {
      style: "storeCard",
      organization_name: c.name || "Card",
      description: (c.name || "Member") + " card",
      background_color: c.bg, foreground_color: fg, label_color: posterLabel(c, fg),
      primary_fields: memberLayout(c).primary,
      secondary_fields: memberLayout(c).secondary,
      header_fields: c.headerValue ? [{ key: "header", label: (c.headerLabel || "").toUpperCase(), value: c.headerValue }] : [],
      back_fields: [
        ...(c.notes ? [{ key: "notes", label: "Notes", value: c.notes }] : []),
        ...(c.number ? [{ key: "number-back", label: c.numberLabel || "Member number", value: c.number }] : []),
      ],
      serial_number: c.id,
    };
    if (brandMode(c) !== "logo" || !c.logo) args.logo_text = c.name || "";
    if (!isPoster(c) && c.code && c.format !== "none") { args.barcode_message = c.code; args.barcode_format = WALLET_FORMAT[c.format] || "Code128"; }
    if (c.expires) args.expiration_date = new Date(c.expires + "T23:59:59").toISOString();
    if (c.logo) {
      args.logo_png_b64 = await pngB64(await fitImage(c.logo, 480, 150));
      const S = 87, ic = Img.canvasOf(S, S), x = ic.getContext("2d");
      x.fillStyle = c.bg; x.fillRect(0, 0, S, S);
      const l = await fitImage(c.logo, S * 0.8, S * 0.8);
      x.drawImage(l, (S - l.width) / 2, (S - l.height) / 2);
      args.icon_png_b64 = await pngB64(ic);
    } else {
      args.icon_color = Color.luminance(c.bg) > 0.9 ? (c.accent || "#1C1C1E") : c.bg; args.icon_text = (c.name || "?").slice(0, 2);
    }
    if (isPoster(c)) {
      // Exactly the poster fields in Apple's diagram. Older iPhones get the classic store card,
      // which keeps the primary/secondary fields set above.
      const f = posterFields(c);
      args.poster = true;
      args.header_fields = f.header ? [f.header] : [];
      if (c.layout === "futuregames") {
        if (c.term) args.back_fields.push({ key: "term", label: "Academic term", value: c.term });
        if (c.headerValue) args.back_fields.push({ key: "discounts", label: discountLabel(c), value: c.headerValue });
      }
      args.primary_fields = f.primary;
      args.secondary_fields = [...(f.primary[1] ? [{ ...f.primary[1], key: "s-" + f.primary[1].key }] : []), ...(f.footer ? [{ key: "s-footer", label: "", value: f.footer.value }] : [])];
      args.footer_fields = f.footer ? [f.footer] : [];
      let bg = await posterBackground(c, 3);
      if (bg.length > 1_800_000) bg = await posterBackground(c, 2); // keep the upload under the relay's limit
      args.background_png_b64 = bg;
      args.suppress_header_darkening = true;
      // Our own sharp logo image (logo, name or both) instead of Wallet's logo text
      delete args.logo_text;
      args.generate_logo = false;
      args.primary_logo_png_b64 = (await brandMark(c, 378, 90)).split(",")[1];
      args.logo_png_b64 = (await brandMark(c, 480, 150)).split(",")[1]; // older iPhones' classic card
    }
    return args;
  }

  // iPhone only opens a new page or the share sheet straight from a tap, so slow work
  // (signing the pass) happens on the first tap and the action on the second.
  // Turn the signing service's errors into plain words
  const passError = (msg) => /rate limit|free passes a day/i.test(msg || "")
    ? "You’ve used today’s 2 free Wallet passes. You can create more tomorrow."
    : msg || "Couldn’t make the pass right now";
  async function makePass(c) {
    const res = await fetch(relayUrl(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(await passArgs(c)) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.download_url) throw new Error(passError(data.error));
    // Open it through the relay, which hands it to Safari as an Apple Wallet pass
    const id = data.download_url.split("/download/")[1];
    return id ? relayUrl().replace(/\/?$/, "/") + "pass/" + id : data.download_url;
  }
  function setBtn(btn, iconName, text, spinning) {
    btn.innerHTML = "";
    btn.append(spinning ? h("span", { class: "spinner" }) : icon(ICONS[iconName]), text);
  }
  async function signAndAdd(c, btn) {
    const ready = btn.dataset.url && Date.now() < +btn.dataset.until;
    if (ready) { location.href = btn.dataset.url; return; } // Safari shows Apple’s Add to Apple Wallet screen
    btn.disabled = true; setBtn(btn, "wallet", "Creating pass…", true);
    try {
      btn.parentElement?.querySelector(".wallet-note")?.remove();
      btn.dataset.url = await makePass(c);
      btn.dataset.until = Date.now() + 50 * 60 * 1000; // the link lasts an hour
      setBtn(btn, "wallet", "Add to Apple Wallet");
      btn.classList.add("btn--ready");
    } catch (e) {
      setBtn(btn, "wallet", "Create pass");
      const msg = navigator.onLine === false ? "You’re offline. Try again with internet." : e.message;
      const note = btn.parentElement?.querySelector(".wallet-note") || h("p", { class: "wallet-note", role: "status" });
      note.textContent = msg; btn.after(note);
    } finally { btn.disabled = false; }
  }

  // ---------- Sharing ----------
  const fileName = (c, ext) => (c.name || "card").replace(/[^\w-]+/g, "-") + "." + ext;
  async function shareFile(file, title) {
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title }); } catch {} }
    else download(file, file.name);
  }
  const b64url = (u8) => { let s = ""; u8.forEach((b) => (s += String.fromCharCode(b))); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const fromB64url = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const gzip = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const gunzip = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  async function shrink(url, maxW, maxH, type, q) {
    if (!url) return null;
    const img = await Img.loadURL(url);
    const s = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    const c = Img.canvasOf(img.naturalWidth * s, img.naturalHeight * s);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL(type, q);
  }

  // A link that opens Cardfolio with this card ready to save. Template logos are
  // rebuilt on the other phone, so the link stays short.
  async function cardLink(c) {
    const keep = ["name", "brandMode", "template", "accent", "bg", "fg", "logoTint", "logoFrom", "headerLabel", "headerValue", "studentId", "term",
      "memberName", "nameLabel", "layout", "galleryMode", "art", "extraLabel", "extraValue", "numberLabel", "number", "code", "format", "showCode", "altText", "notes", "expires", "textAlign"];
    const p = {}; keep.forEach((k) => { if (c[k] != null && c[k] !== "") p[k] = c[k]; });
    if (c.layout === "futuregames") p.campus = studentCampus(c);
    if (!c.logoFrom && c.logo) p.logo = await shrink(c.logo, 360, 120, "image/png");
    const packed = b64url(await gzip(new TextEncoder().encode(JSON.stringify(p))));
    return location.origin + location.pathname + "#add=" + packed;
  }
  async function cardFromLink(packed) {
    const p = JSON.parse(new TextDecoder().decode(await gunzip(fromB64url(packed))));
    const card = blankCard(p);
    const t = p.logoFrom && TEMPLATES.find((x) => x.name === p.logoFrom);
    if (t) {
      const src = await templateLogo(t);
      card.logoSrc = src;
      card.logo = src && p.logoTint && p.logoTint !== "original" ? await Img.processLogo(src, { removeBg: false, tint: p.logoTint }) : src;
    } else if (p.logo) { card.logoSrc = p.logo; card.logoFrom = null; }
    return card;
  }
  async function checkIncoming() {
    const m = location.hash.match(/^#add=(.+)$/);
    if (!m) return;
    history.replaceState(null, "", location.pathname + location.search);
    let card;
    try { card = await cardFromLink(m[1]); } catch { toast("That card link didn’t work. Ask for a new one."); return; }
    sheet("sheet-detail", {
      left: textBtn("Not now", () => close("sheet-detail")),
      title: "Card shared with you",
      right: h("span"),
      body: h("div", {},
        renderPass(card),
        h("p", { class: "detail-hint" }, "Someone shared this " + (card.name || "card") + " card with you."),
        h("div", { class: "detail-actions" },
          h("button", { class: "btn btn--primary btn--block", type: "button", onclick: async () => {
            cards.push(card); await saveCards(); renderHome(); close("sheet-detail"); toast("Card added"); openDetail(card.id);
          } }, "Add to my cards"))),
    });
  }

  async function openShare(c) {
    const option = (cls, ic, title, sub, onclick) => h("button", { class: "option " + cls, type: "button", onclick },
      h("span", { class: "option-icon" }, icon(ic)),
      h("span", { class: "row-main" }, h("div", { class: "row-title", style: "font-weight:600" }, title), h("div", { class: "row-sub" }, sub)));
    // Each option prepares its file or link, then shares straight from the tap
    const shareOption = (ic, title, idle, prepare, send, eager) => {
      const btn = option("", ic, title, idle, null);
      const sub = btn.querySelector(".row-sub");
      let value = null, job = null;
      const run = () => (job ||= prepare().then((v) => { value = v; sub.textContent = "Ready. Tap to send"; btn.classList.add("option--ready"); return v; })
        .catch((e) => { job = null; sub.textContent = idle; toast(e.message || "Couldn’t prepare that right now", 4200); }));
      if (eager) run();
      btn.onclick = () => {
        if (value) { send(value); return; }
        sub.textContent = "Preparing…";
        run();
      };
      return btn;
    };
    const shareNow = (data) => {
      if (data.files && !navigator.canShare?.(data)) { download(data.files[0], data.files[0].name); return; }
      if (!navigator.share) { if (data.url) navigator.clipboard?.writeText(data.url).then(() => toast("Link copied")); return; }
      navigator.share(data).catch((e) => { if (e?.name !== "AbortError") toast("Sharing isn’t available here", 3000); });
    };
    const linkBtn = shareOption(ICONS.link, "Send as a link", "Opens in Cardfolio, where they can save it",
      () => cardLink(c), (url) => shareNow({ title: c.name + " card", url }), true);
    const passBtn = shareOption(ICONS.wallet, "Send as an Apple Wallet pass", "They tap it to add it to their Wallet", async () => {
      if (!relayUrl()) throw new Error("Wallet passes need the signing relay");
      const res = await fetch(relayUrl() + "?file=1", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(await passArgs(c)) });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(passError(d.error)); }
      return new File([await res.blob()], fileName(c, "pkpass"), { type: "application/vnd.apple.pkpass" });
    }, (file) => shareNow({ files: [file], title: c.name }), false);
    const imgBtn = shareOption(ICONS.image, "Save or send as an image", "A picture of the card with its barcode",
      async () => new File([await cardImage(c)], fileName(c, "png"), { type: "image/png" }), (file) => shareNow({ files: [file], title: c.name }), true);
    sheet("sheet-share", {
      left: textBtn("Back", () => close("sheet-share")),
      title: "Share card",
      body: h("div", {},
        renderPass(c),
        h("div", { style: "margin-top:20px" }, linkBtn, passBtn, imgBtn),
        h("p", { class: "section-note" }, "Whoever you share with gets your barcode and member number, so they can use the card as you.")),
    });
  }

  // ---------- Apple Wallet, the built-in way (fallback) ----------
  // iOS 27's Wallet can create a pass itself (Wallet > + > Create a Pass).
  // Cardfolio hands it a clean image of the card to scan, plus the details to copy.
  async function cardImage(c) {
    const W = 1080, H = 1380, fg = ink(c);
    const cv = Img.canvasOf(W, H), x = cv.getContext("2d");
    x.fillStyle = c.bg; x.beginPath(); x.roundRect(0, 0, W, H, 64); x.fill();
    if (c.logo) {
      const img = await Img.loadURL(c.logo);
      const s = Math.min(560 / img.naturalWidth, 150 / img.naturalHeight);
      x.drawImage(img, 80, 90, img.naturalWidth * s, img.naturalHeight * s);
    } else {
      x.fillStyle = fg; x.font = "600 72px 'Instrument Sans', system-ui, sans-serif";
      x.fillText(c.name || "Card", 80, 170);
    }
    if (c.code && c.format !== "none") {
      const bc = await Barcode.canvas(c.format, c.code, 6).catch(() => null);
      if (bc) {
        const maxW = W - 240, maxH = Barcode.FORMATS[c.format]?.square ? 480 : 300;
        const s = Math.min(maxW / bc.width, maxH / bc.height);
        const bw = bc.width * s, bhh = bc.height * s, pad = 48;
        const px = (W - bw) / 2 - pad, py = H - bhh - pad * 2 - 150;
        x.fillStyle = "#FFFFFF"; x.beginPath(); x.roundRect(px, py, bw + pad * 2, bhh + pad * 2 + 70, 32); x.fill();
        x.imageSmoothingEnabled = false; x.drawImage(bc, px + pad, py + pad, bw, bhh);
        x.fillStyle = "#111111"; x.font = "500 40px ui-monospace, Menlo, monospace"; x.textAlign = "center";
        x.fillText(c.code, W / 2, py + pad + bhh + 58); x.textAlign = "left";
      }
    }
    return new Promise((r) => cv.toBlob(r, "image/png"));
  }

  async function openWallet(c) {
    const copy = async (v, what) => { try { await navigator.clipboard.writeText(v); toast(what + " copied"); } catch { toast("Couldn’t copy on this device"); } };
    const valueRow = (label, value) => value ? h("button", { class: "row", type: "button", onclick: () => copy(value, label) },
      h("span", { class: "row-main" }, h("div", { class: "row-sub", style: "margin:0" }, label), h("div", { class: "row-title" }, value)),
      h("span", { class: "row-value", style: "color:var(--accent)" }, "Copy")) : null;
    const step = (n, title, text) => h("div", { class: "step" }, h("span", { class: "step-dot" }, String(n)),
      h("div", { class: "step-body" }, h("div", { class: "row-title", style: "font-weight:600" }, title), text ? h("p", {}, text) : null));
    let imageFile = null;
    const saveBtn = h("button", { class: "btn btn--primary btn--block", type: "button", disabled: true, onclick: () => {
      if (!imageFile) return;
      if (navigator.canShare?.({ files: [imageFile] })) navigator.share({ files: [imageFile] }).catch(() => {});
      else download(imageFile, imageFile.name);
    } }, "Save card image");
    const preview = h("img", { alt: "Card image for Wallet", style: "width:100%;border-radius:16px;display:block" });
    cardImage(c).then((b) => {
      preview.src = URL.createObjectURL(b);
      imageFile = new File([b], fileName(c, "png"), { type: "image/png" });
      saveBtn.disabled = false;
    });

    sheet("sheet-wallet", {
      left: textBtn("Back", () => close("sheet-wallet")),
      title: "Add to Apple Wallet",
      body: h("div", {},
        h("p", { class: "sheet-lede" }, "Apple Wallet can make this pass for you, free, on iOS 27. Save the card image, then let Wallet scan it."),
        h("div", { style: "max-width:240px;margin:0 auto 20px" }, preview),
        saveBtn,
        h("p", { class: "section-note", style: "text-align:center" }, "In the share sheet, tap Save Image to put it in Photos."),
        h("div", { class: "section-label" }, "Then in Wallet"),
        h("div", { class: "group" },
          step(1, "Open Wallet and tap +", null),
          step(2, "Tap Create a Pass", null),
          step(3, "Tap the photo icon and choose the card image", "Wallet reads the barcode and name. Check the details, pick a color and save.")),
        h("div", { class: "section-label" }, "Or create it manually"),
        h("p", { class: "section-note", style: "margin-top:4px" }, "If your iPhone doesn’t offer the scan, choose Create Pass Manually and copy these in."),
        h("div", { class: "group", style: "margin-top:8px" },
          valueRow("Name", c.name),
          valueRow("Barcode", c.code),
          valueRow(c.numberLabel || "Member number", c.number),
          valueRow("Background color", c.bg.toUpperCase()),
          c.code ? h("div", { class: "row" }, h("span", { class: "row-main" }, h("div", { class: "row-sub", style: "margin:0" }, "Barcode type"), h("div", { class: "row-title" }, Barcode.FORMATS[c.format]?.label || "Code 128"))) : null)
      ),
    });
  }

  // =========================================================
  // Settings
  // =========================================================
  async function openSettings() {
    const row = (title, sub, onclick, right) => h(onclick ? "button" : "div", { class: "row", type: onclick ? "button" : null, onclick },
      h("span", { class: "row-main" }, h("div", { class: "row-title" }, title), sub ? h("div", { class: "row-sub" }, sub) : null), right || (onclick ? chevron() : null));
    sheet("sheet-settings", {
      left: h("span"),
      title: "Settings",
      right: textBtn("Done", () => close("sheet-settings"), true),
      body: h("div", {},
        h("div", { class: "section-label" }, "Security"),
        h("div", { class: "group" }, row("PIN lock", settings.pinHash ? "Asks for your PIN when the app opens" : "Off", null,
          sw(!!settings.pinHash, async (v) => {
            if (v) { close("sheet-settings"); showLock("set"); }
            else { settings.pinHash = null; await saveSettings(); toast("PIN lock turned off"); openSettings(); }
          }, "PIN lock"))),
        h("div", { class: "section-label" }, "Backup"),
        h("div", { class: "group" },
          row("Export backup", `${cards.length} card${cards.length === 1 ? "" : "s"}, with images`, () => {
            download(new Blob([JSON.stringify({ app: "cards", version: 2, exported: new Date().toISOString(), cards, storeLogos })], { type: "application/json" }), `cards-backup-${new Date().toISOString().slice(0, 10)}.json`);
            toast("Backup exported");
          }),
          row("Import backup", "Adds cards you don’t already have", async () => {
            const f = await pickFile("application/json,.json"); if (!f) return;
            try {
              const data = JSON.parse(await f.text());
              const incoming = data.cards || (data.passes || []).map(fromV1);
              const ids = new Set(cards.map((c) => c.id)); let n = 0;
              incoming.forEach((c) => { if (c && !ids.has(c.id)) { cards.push(blankCard(c)); n++; } });
              if (data.storeLogos) { storeLogos = { ...data.storeLogos, ...storeLogos }; await saveStoreLogos(); }
              await saveCards(); renderHome(); toast(`Imported ${n} card${n === 1 ? "" : "s"}`);
            } catch { toast("That file isn’t a backup from this app"); }
          })),
        h("p", { class: "section-note" }, "Your cards are stored only on this phone, in this browser. Nothing is uploaded to GitHub. Export a backup now and then.")
      ),
    });
  }

  // =========================================================
  // PIN lock
  // =========================================================
  const sha256 = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  let lockMode = "unlock", entry = "", firstPin = "";
  const dots = () => [...$("#pin-dots").children].forEach((d, i) => d.classList.toggle("on", i < entry.length));
  const shake = () => { const d = $("#pin-dots"); d.classList.remove("shake"); void d.offsetWidth; d.classList.add("shake"); };
  function buildKeypad() {
    const pad = $("#keypad");
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "cancel", "0", "del"].forEach((k) => {
      if (k === "cancel") pad.append(h("button", { type: "button", class: "key-ghost", id: "pin-cancel", onclick: () => { if (lockMode !== "unlock") hideLock(); } }, "Cancel"));
      else if (k === "del") pad.append(h("button", { type: "button", class: "key-ghost", onclick: () => { entry = entry.slice(0, -1); dots(); } }, "Delete"));
      else pad.append(h("button", { type: "button", onclick: () => press(k) }, k));
    });
  }
  async function press(k) {
    if (entry.length >= 4) return;
    entry += k; dots();
    if (entry.length < 4) return;
    const pin = entry;
    await new Promise((r) => setTimeout(r, 120));
    entry = ""; dots();
    if (lockMode === "unlock") {
      if ((await sha256(pin)) === settings.pinHash) hideLock();
      else { $("#lock-msg").textContent = "Wrong PIN. Try again."; shake(); }
    } else if (lockMode === "set") {
      firstPin = pin; lockMode = "confirm"; $("#lock-msg").textContent = "Enter it again to confirm";
    } else if (pin === firstPin) {
      settings.pinHash = await sha256(pin); await saveSettings(); hideLock(); toast("PIN lock is on");
    } else {
      lockMode = "set"; $("#lock-msg").textContent = "Those didn’t match. Choose a PIN."; shake();
    }
  }
  function showLock(mode) {
    lockMode = mode; entry = ""; firstPin = ""; dots();
    $("#lock-msg").textContent = mode === "unlock" ? "Enter your PIN" : "Choose a 4-digit PIN";
    $("#pin-cancel").style.visibility = mode === "unlock" ? "hidden" : "visible";
    $("#lock").hidden = false;
    if (mode === "unlock") $("#home").hidden = true;
  }
  function hideLock() { $("#lock").hidden = true; $("#home").hidden = false; checkIncoming(); }
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (settings.pinHash && hiddenAt && Date.now() - hiddenAt > 60000) {
      document.querySelectorAll("dialog[open]").forEach((d) => d.close());
      showLock("unlock");
    }
    if ($("#sheet-detail").open) awake(true);
  });

  // =========================================================
  // Start
  // =========================================================
  function fromV1(p) {
    const fmt = { qr: "qr", CODE128: "code128", EAN13: "ean13", EAN8: "ean8", UPC: "upca", CODE39: "code39", none: "none" };
    return blankCard({ id: p.id, name: p.title || "", bg: p.color || "#1C1C1E", code: p.code || "", format: fmt[p.format] || "code128", number: p.number || "", notes: p.notes || "", expires: p.expires || "" });
  }

  async function start() {
    buildKeypad();
    cards = await Store.get("cards", null);
    settings = await Store.get("settings", { pinHash: null });
    storeLogos = await Store.get("storeLogos", {});
    if (!cards) {
      cards = [];
      try {
        const old = JSON.parse(localStorage.getItem("wallet.passes.v1") || "[]");
        cards = old.map(fromV1);
        const oldSettings = JSON.parse(localStorage.getItem("wallet.settings.v1") || "{}");
        if (oldSettings.pinHash) settings.pinHash = oldSettings.pinHash;
      } catch {}
      await saveCards(); await saveSettings();
    }
    $("#open-new").onclick = openNew;
    $("#empty-new").onclick = openNew;
    $("#open-settings").onclick = openSettings;
    document.querySelectorAll("dialog").forEach((d) => d.addEventListener("cancel", (e) => { if (d.id === "sheet-camera" || d.id === "sheet-crop") e.preventDefault(); }));
    renderHome();
    $("#home").addEventListener("scroll", (e) => $(".appbar").classList.toggle("is-scrolled", e.target.scrollTop > 4), { passive: true });
    if (settings.pinHash) showLock("unlock"); else { $("#home").hidden = false; checkIncoming(); }
    window.addEventListener("hashchange", () => { if ($("#lock").hidden) checkIncoming(); });
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  start();

  // Exposed for testing in the browser console
  window.CardsApp = { get cards() { return cards; }, openEditor, renderPass };
})();
