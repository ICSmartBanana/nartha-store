// Try-on saree picker for /pages/virtual-try-on: search + colour family + type + collection filters.
// Cards carry data-try, so the click handler in nartha-theme.js opens the try-on for that saree.
//
// Colour matching: a saree's colours come from its Shopify "Color" metafield (label + hex) and from colour
// words in its title/labels. Each hex is sorted into one or more broad families by hue, so a shopper who
// picks "Blue" also gets navy, indigo, sky and teal, and "Green" also gets olive, mehendi and teal.

export const FAMILIES = [
  { key: "red", label: "Red & maroon", sw: "#B3262E" },
  { key: "pink", label: "Pink & magenta", sw: "#E0559A" },
  { key: "orange", label: "Orange & peach", sw: "#E8792E" },
  { key: "yellow", label: "Yellow & mustard", sw: "#E2B524" },
  { key: "green", label: "Green", sw: "#2F8A4E" },
  { key: "blue", label: "Blue & teal", sw: "#2457B8" },
  { key: "purple", label: "Purple & wine", sw: "#7B2D86" },
  { key: "brown", label: "Brown & rust", sw: "#8A5230" },
  { key: "beige", label: "Beige & cream", sw: "#E6D3AE" },
  { key: "white", label: "White & ivory", sw: "#F7F5EE" },
  { key: "grey", label: "Grey & silver", sw: "#9A9A9A" },
  { key: "black", label: "Black", sw: "#1E1A1A" },
];

// Words in titles and colour labels. Several words map to more than one family on purpose.
const WORDS = {
  red: ["red"], crimson: ["red"], maroon: ["red"], scarlet: ["red"], ruby: ["red"], rakta: ["red"], cherry: ["red"], brick: ["red", "brown"],
  pink: ["pink"], rose: ["pink"], magenta: ["pink", "purple"], majenta: ["pink", "purple"], fuchsia: ["pink"], coral: ["pink", "orange"], blush: ["pink"], rani: ["pink"],
  orange: ["orange"], peach: ["orange", "pink"], peech: ["orange", "pink"], apricot: ["orange"], saffron: ["orange"], rust: ["orange", "brown"], tangerine: ["orange"],
  yellow: ["yellow"], mustard: ["yellow"], mustered: ["yellow"], gold: ["yellow"], golden: ["yellow"], lemon: ["yellow"], turmeric: ["yellow"], haldi: ["yellow"], suvarna: ["yellow"],
  green: ["green"], olive: ["green"], mehendi: ["green"], mehndi: ["green"], sage: ["green"], mint: ["green"], pista: ["green"], emerald: ["green"], forest: ["green"], bottle: ["green"], parrot: ["green"], lime: ["green"], harita: ["green"], haritha: ["green"], marakata: ["green"],
  teal: ["blue", "green"], turquoise: ["blue", "green"], peacock: ["blue", "green"], aqua: ["blue", "green"], cyan: ["blue", "green"],
  blue: ["blue"], navy: ["blue"], indigo: ["blue", "purple"], sky: ["blue"], azure: ["blue"], cobalt: ["blue"], sapphire: ["blue"], safire: ["blue"], powder: ["blue"], neela: ["blue"], nila: ["blue"], neelam: ["blue"],
  purple: ["purple"], violet: ["purple"], lavender: ["purple", "blue"], lilac: ["purple"], plum: ["purple"], eggplant: ["purple"], aubergine: ["purple"], mauve: ["purple", "pink"], wine: ["purple", "red"], grape: ["purple"],
  brown: ["brown"], chocolate: ["brown"], coffee: ["brown"], tan: ["brown", "beige"], camel: ["brown", "beige"], copper: ["brown", "orange"],
  beige: ["beige"], cream: ["beige", "white"], ivory: ["white", "beige"], sand: ["beige"], khaki: ["beige"], nude: ["beige"], champagne: ["beige"],
  white: ["white"], "off-white": ["white"], pearl: ["white"],
  grey: ["grey"], gray: ["grey"], silver: ["grey"], ash: ["grey"], charcoal: ["grey", "black"], slate: ["grey"],
  black: ["black"],
};

function hexToHsl(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim()); if (!m) return null;
  const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s, l };
}

// One hex can belong to two families when it sits on a border (teal is blue and green, wine is purple and red).
export function familiesOfHex(hex) {
  const c = hexToHsl(hex); if (!c) return [];
  const { h, s, l } = c, out = new Set();
  if (l < 0.12) return ["black"];
  if (l > 0.9) return ["white"]; // off-white, ivory, pearl: the tint is too faint to call a colour
  if (s < 0.14) { out.add(l > 0.8 ? "white" : l < 0.22 ? "black" : "grey"); return [...out]; }
  if (s < 0.3 && l > 0.55) { // muted, light colours: sage, misty grey-blue, sand
    out.add(h >= 20 && h < 70 ? "beige" : "grey");
  }
  // Warm, light, soft = beige/cream; warm, dark, soft = brown.
  if (h >= 15 && h < 55 && l > 0.72 && s < 0.85) out.add("beige");
  if (h >= 10 && h < 45 && l < 0.45) out.add("brown");
  if (h < 12 || h >= 345) out.add(l > 0.72 ? "pink" : "red");
  else if (h < 40) { out.add("orange"); if (h < 18 && s > 0.6 && l < 0.5) out.add("red"); }
  else if (h < 68) out.add(l < 0.3 ? "brown" : "yellow");
  else if (h < 160) out.add("green");
  else if (h < 200) { out.add("blue"); out.add("green"); }
  else if (h < 255) out.add("blue");
  else if (h < 290) { out.add("purple"); if (h < 270) out.add("blue"); }
  else if (h < 320) { out.add("purple"); out.add("pink"); }
  else { out.add("pink"); if (l < 0.4) { out.add("red"); out.add("purple"); } }
  return [...out];
}

export function familiesOfText(text) {
  const out = new Set();
  String(text).toLowerCase().split(/[^a-z-]+/).forEach((w) => (WORDS[w] || []).forEach((f) => out.add(f)));
  return out;
}

export default function picker({ root }) {
  if (!root) return;
  const $ = (s, el = root) => el.querySelector(s), $$ = (s, el = root) => [...el.querySelectorAll(s)];
  const cards = $$(".pcard");
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  // Index every card once.
  const idx = cards.map((c, i) => {
    const fam = new Set();
    (c.dataset.hex || "").split(",").filter(Boolean).forEach((h) => familiesOfHex(h).forEach((f) => fam.add(f)));
    familiesOfText(`${c.dataset.title} ${c.dataset.cname}`).forEach((f) => fam.add(f));
    const cols = (c.dataset.cols || "").split(";").filter(Boolean).map((x) => { const [handle, title] = x.split("|"); return { handle, title: (title || handle).replace(/ - The Festive.*$/i, "").replace(/ Collection$/i, "").replace(/[^\p{L}\p{N}\s&-]/gu, "").trim() }; });
    const famLabels = [...fam].map((k) => FAMILIES.find((f) => f.key === k)?.label || "").join(" ");
    return { c, i, fam, kind: c.dataset.kind || "", cols,
      text: norm(`${c.dataset.title} ${c.dataset.kind} ${c.dataset.cname} ${c.dataset.tags} ${cols.map((x) => x.title).join(" ")} ${famLabels}`) };
  });

  const st = { q: "", colours: new Set(), kind: "", col: "" };

  // Build the filter controls from what the catalogue actually has.
  const famCount = Object.fromEntries(FAMILIES.map((f) => [f.key, idx.filter((x) => x.fam.has(f.key)).length]));
  $("[data-pk-colours]").innerHTML = FAMILIES.filter((f) => famCount[f.key]).map((f) =>
    `<button type="button" class="sw" data-fam="${f.key}" aria-pressed="false" title="${f.label}"><i style="background:${f.sw}"></i><span>${f.label}</span></button>`).join("");
  const kinds = [...new Set(idx.map((x) => x.kind).filter(Boolean))].sort();
  $("[data-pk-kinds]").innerHTML = `<button type="button" class="chip on" data-kind="">All</button>` +
    kinds.map((k) => `<button type="button" class="chip" data-kind="${k.replace(/"/g, "&quot;")}">${k}</button>`).join("");
  const colMap = new Map(); idx.forEach((x) => x.cols.forEach((c) => colMap.set(c.handle, c.title)));
  const colList = [...colMap].filter(([h]) => !/^(all|frontpage|home)/i.test(h));
  $("[data-pk-cols]").innerHTML = `<button type="button" class="chip on" data-col="">All</button>` +
    colList.map(([h, t]) => `<button type="button" class="chip" data-col="${h}">${t}</button>`).join("");

  const apply = () => {
    const words = norm(st.q).split(/\s+/).filter(Boolean);
    let n = 0;
    idx.forEach((x) => {
      // Each word must match the text, or be a colour word whose family the saree has ("blue" finds navy and teal).
      const okQ = !words.length || words.every((w) => x.text.includes(w) || [...familiesOfText(w)].some((f) => x.fam.has(f)));
      const okC = !st.colours.size || [...st.colours].some((f) => x.fam.has(f));
      const okK = !st.kind || x.kind === st.kind;
      const okL = !st.col || x.cols.some((c) => c.handle === st.col);
      const show = okQ && okC && okK && okL; x.c.hidden = !show; if (show) n++;
    });
    $("[data-pk-count]").textContent = `${n} saree${n === 1 ? "" : "s"} to try`;
    $("[data-pk-none]").hidden = !!n;
    const any = st.q || st.colours.size || st.kind || st.col;
    $(".pk-head [data-pk-clear]").hidden = !any;
  };

  let t; $("[data-pk-q]").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value; apply(); }, 120); });
  root.addEventListener("click", (e) => {
    const sw = e.target.closest("[data-fam]");
    if (sw) { const k = sw.dataset.fam; st.colours.has(k) ? st.colours.delete(k) : st.colours.add(k); sw.setAttribute("aria-pressed", st.colours.has(k)); apply(); return; }
    const kb = e.target.closest("[data-pk-kinds] [data-kind]");
    if (kb) { st.kind = kb.dataset.kind; $$("[data-pk-kinds] .chip").forEach((b) => b.classList.toggle("on", b === kb)); apply(); return; }
    const cb = e.target.closest("[data-col]");
    if (cb) { st.col = cb.dataset.col; $$("[data-pk-cols] .chip").forEach((b) => b.classList.toggle("on", b === cb)); apply(); return; }
    if (e.target.closest("[data-pk-clear]")) {
      Object.assign(st, { q: "", kind: "", col: "" }); st.colours.clear(); $("[data-pk-q]").value = "";
      $$("[data-fam]").forEach((b) => b.setAttribute("aria-pressed", "false"));
      $$("[data-pk-kinds] .chip, [data-pk-cols] .chip").forEach((b) => b.classList.toggle("on", !b.dataset.kind && !b.dataset.col));
      apply(); return;
    }
    const op = e.target.closest("[data-pk-open]");
    if (op) { const on = root.classList.toggle("pk-show"); op.setAttribute("aria-expanded", on); }
  });
  apply();
}
