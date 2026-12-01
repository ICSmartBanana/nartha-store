// NARTHA Shopify theme: bag (Shopify cart), overlays, collection filters, product gallery, motion, and virtual try-on.
// The try-on talks to Supabase (sign-in + the "tryon" edge function); everything else is plain Shopify.
const A = await import(window.NARTHA.anim);

const CFG = {
  supabaseUrl: "https://lkeinzvwnnmunibzeqdp.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxrZWluenZ3bm5tdW5pYnplcWRwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUwNjU1ODIsImV4cCI6MjExMDY0MTU4Mn0.KfuuRuocb0IhU5LWX4378gG6gyEPm8Ql4xOjbmgqrNA",
  weeklyLimit: 3, // display only — the real limit is enforced by the server (WEEKLY_LIMIT secret)
};
const R = window.NARTHA.routes;
const finishLoader = A.startLoader();

// Supabase is only loaded when someone uses try-on (keeps the shop fast).
let _sb;
async function getSb() {
  if (_sb) return _sb;
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.49.4");
  _sb = createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
    auth: { persistSession: true, detectSessionInUrl: true, flowType: "implicit" },
  });
  _sb.auth.onAuthStateChange((ev) => {
    if (ev === "SIGNED_IN") setTimeout(flushPendingContact, 0); // details typed before the email link was opened
    let back = null;
    try { back = JSON.parse(sessionStorage.getItem("nartha_after_login") || "null"); } catch {}
    if (ev === "SIGNED_IN" && back?.handle) {
      sessionStorage.removeItem("nartha_after_login");
      setTimeout(() => openTryOn(back.handle), 400);
    }
  });
  return _sb;
}

// Funnel events for the private insights page. Sent only once a visitor already has a try-on
// session (it never creates one), so plain browsing isn't logged here; Shopify Analytics covers that.
function track(name, handle = null, meta = {}) {
  if (!_sb) return;
  _sb.rpc("log_event", { p_name: name, p_handle: handle, p_meta: meta }).then(() => {}, () => {});
}

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inr = (paise) => "₹" + (Number(paise) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 });
const img = (u, w = 800) => (u ? u + (u.includes("?") ? "&" : "?") + "width=" + w : "");
const prettyHandle = (h = "") => decodeURIComponent(h).replace(/-nartha.*$/, "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) || "Saree";

/* ---------- products (for try-on) ---------- */
const productCache = new Map();
async function getProduct(handle) {
  if (productCache.has(handle)) return productCache.get(handle);
  const r = await fetch(`${R.root.replace(/\/$/, "")}/products/${encodeURIComponent(handle)}.js`);
  if (!r.ok) throw new Error("product");
  const p = await r.json();
  p.images = (p.images || []).map((u) => (u.startsWith("//") ? "https:" + u : u));
  productCache.set(handle, p);
  return p;
}
const variantOf = (p) => (p.variants?.find((v) => v.available) || p.variants?.[0])?.id || "";

/* ---------- bag = the Shopify cart ---------- */
async function cartJSON() { return (await fetch(`${R.cart}.js`, { headers: { Accept: "application/json" } })).json(); }
function setCount(n) { const el = $("#bagCount"); if (!el) return; el.textContent = n; el.hidden = !n; A.pop(el); }
async function addToBag(variantId, from, { quiet = false } = {}) {
  const r = await fetch(`${R.cartAdd}.js`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ items: [{ id: Number(variantId), quantity: 1 }] }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { toast(data.description || "Couldn't add that. Please try again."); return false; }
  const item = data.items?.[0];
  if (from && item?.image) A.flyToBag(from, img(item.image, 200));
  const c = await cartJSON(); setCount(c.item_count);
  if (!quiet) toast(`${item?.product_title || "Saree"} added to your bag`);
  return true;
}
async function renderBag() {
  const body = $("#bagBody"), form = $("#bagForm");
  body.innerHTML = `<div class="loader" style="padding:30px">${A.loomSVG(60, "bagWait")}</div>`; A.weave($("#bagWait"), { rows: 5, rowTime: 0.2 });
  const c = await cartJSON();
  setCount(c.item_count);
  if (!c.item_count) {
    form.hidden = true;
    body.innerHTML = `<div class="empty bag-empty">${A.loomSVG(84, "bagLoom")}<p>Your bag is empty. Nothing on the loom yet.</p><a class="btn line" href="/collections/all" data-close-all>Browse sarees</a></div>`;
    A.weave($("#bagLoom"), { rows: 6, rowTime: 0.25 });
    return;
  }
  body.innerHTML = `<div class="bag-items">${c.items.map((it) => `<div class="bag-item"><a href="${esc(it.url)}"><img src="${img(it.image, 200)}" alt=""></a>
      <div><h4>${esc(it.product_title)}</h4>${it.product_has_only_default_variant ? "" : `<small>${esc(it.variant_title || "")}</small>`}<div class="price">${inr(it.final_price)}</div>
        <div class="qty"><button data-q="-1" data-key="${esc(it.key)}" data-n="${it.quantity}" aria-label="Less">−</button><span>${it.quantity}</span><button data-q="1" data-key="${esc(it.key)}" data-n="${it.quantity}" aria-label="More">+</button></div></div>
      <button class="rm" data-rm="${esc(it.key)}">Remove</button></div>`).join("")}</div>`;
  $("#bagTotals").innerHTML = `${c.total_discount > 0 ? `<div class="row save"><span>You save</span><span>${inr(c.total_discount)}</span></div>` : ""}
    <div class="row"><span>Subtotal</span><b>${inr(c.total_price)}</b></div>`;
  form.hidden = false;
}
async function changeLine(key, quantity) {
  await fetch(`${R.cartChange}.js`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ id: key, quantity }) });
  renderBag();
}
$("#bagBody").addEventListener("click", (e) => {
  const q = e.target.closest("[data-q]"), rm = e.target.closest("[data-rm]");
  if (q) changeLine(q.dataset.key, Math.max(0, Math.min(10, +q.dataset.n + +q.dataset.q)));
  else if (rm) changeLine(rm.dataset.rm, 0);
});

/* ---------- overlays ---------- */
const scrim = $("#scrim");
function open(el) { closeAll(); el.classList.add("on"); el.setAttribute("aria-hidden", "false"); scrim.classList.add("on"); document.body.style.overflow = "hidden"; }
function closeAll() { $$(".sheet.on,.modal.on").forEach((x) => { x.classList.remove("on"); x.setAttribute("aria-hidden", "true"); }); scrim.classList.remove("on"); document.body.style.overflow = ""; }
scrim.onclick = closeAll;
document.addEventListener("keydown", (e) => e.key === "Escape" && closeAll());
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-close],[data-close-all]")) closeAll();
  const bagBtn = e.target.closest("[data-open-bag]");
  if (bagBtn && window.NARTHA.template !== "cart") { e.preventDefault(); open($("#bagSheet")); renderBag(); }
  if (e.target.closest("[data-open-menu]")) open($("#menuSheet"));
  if (e.target.closest("[data-open-search]")) { const s = $("#searchBar"); s.hidden = !s.hidden; if (!s.hidden) $("#searchInput").focus(); }
  const add = e.target.closest("[data-add]");
  if (add) {
    e.preventDefault(); add.disabled = true;
    const ok = await addToBag(add.dataset.add, add); add.disabled = false;
    if (ok && add.dataset.from) {
      track("add_to_bag", T.handle, { from: add.dataset.from });
      // Marks the order so you can see in Shopify which orders came after a try-on.
      fetch(`${R.cart}/update.js`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attributes: { "Virtual try-on": "yes" } }) }).catch(() => {});
    }
  }
  const buy = e.target.closest("[data-buy]");
  if (buy) { e.preventDefault(); buy.disabled = true; if (await addToBag(buy.dataset.buy, null, { quiet: true })) location.href = R.cart; else buy.disabled = false; }
  const tr = e.target.closest("[data-try]"); if (tr) { e.preventDefault(); openTryOn(tr.dataset.try); }
});
let tTimer;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(tTimer); tTimer = setTimeout(() => t.classList.remove("on"), 2400); }

/* ---------- collection: type chips + sort (all products are on the page) ---------- */
function bindCollection() {
  const grid = $("#grid"); if (!grid) return;
  const cards = $$(".card", grid);
  const st = { kind: "", sort: "featured" };
  cards.forEach((c, i) => (c.dataset.i = i));
  const apply = () => {
    let list = cards.filter((c) => !st.kind || c.dataset.kind === st.kind);
    const by = { "price-asc": (a, b) => a.dataset.price - b.dataset.price, "price-desc": (a, b) => b.dataset.price - a.dataset.price,
      new: (a, b) => b.dataset.created - a.dataset.created, featured: (a, b) => a.dataset.i - b.dataset.i }[st.sort];
    list = list.sort(by).sort((a, b) => b.dataset.avail - a.dataset.avail);
    cards.forEach((c) => (c.hidden = !list.includes(c)));
    list.forEach((c) => grid.appendChild(c));
    const n = list.length;
    $("#count").textContent = `${n} saree${n === 1 ? "" : "s"}`;
    $("#none").hidden = !!n;
    window.gsap?.from(list.slice(0, 12), { y: 24, opacity: 0, duration: 0.6, stagger: 0.03, ease: "power2.out", clearProps: "all" });
  };
  $$("[data-kind]", $(".filters")).forEach((b) => (b.onclick = () => {
    $$("[data-kind]", $(".filters")).forEach((x) => x.classList.toggle("on", x === b));
    st.kind = b.dataset.kind; apply();
  }));
  $("#sort").onchange = (e) => { st.sort = e.target.value; apply(); };
  $("#count").textContent = `${cards.length} saree${cards.length === 1 ? "" : "s"}`;
}

/* ---------- product: gallery, zoom, variant ---------- */
function bindProduct() {
  const root = $("[data-product]"); if (!root) return;
  $$("[data-img]", root).forEach((b) => (b.onclick = () => {
    $$("[data-img]", root).forEach((x) => x.classList.toggle("on", x === b));
    const m = $("#mainImg"); window.gsap?.fromTo(m, { opacity: 0.2, scale: 1.04 }, { opacity: 1, scale: 1, duration: 0.5 });
    m.src = b.dataset.img;
  }));
  const mi = $(".main-img");
  mi?.addEventListener("pointermove", (e) => { const r = mi.getBoundingClientRect(); mi.style.setProperty("--zx", ((e.clientX - r.left) / r.width) * 100 + "%"); mi.style.setProperty("--zy", ((e.clientY - r.top) / r.height) * 100 + "%"); mi.classList.add("zoom"); });
  mi?.addEventListener("pointerleave", () => mi.classList.remove("zoom"));
  const sel = $("[data-variant-select]");
  sel?.addEventListener("change", () => $$("[data-add],[data-buy]").forEach((b) => (b.dataset.add !== undefined ? (b.dataset.add = sel.value) : (b.dataset.buy = sel.value))));
  // ?try opens the try-on straight away (used by links in emails and the old storefront)
  if (new URLSearchParams(location.search).has("try")) setTimeout(() => openTryOn(root.dataset.product), 600);
}

/* ---------- cart page: +/- buttons update the bag ---------- */
function bindCartPage() {
  const form = $("#cart-form"); if (!form) return;
  $$("[data-line-qty]", form).forEach((b) => (b.onclick = () => {
    const input = $(`#q${b.dataset.lineQty}`); input.value = Math.max(0, +input.value + +b.dataset.delta);
    form.requestSubmit($(".cart-update", form));
  }));
  $$("input[name='updates[]']", form).forEach((i) => i.addEventListener("change", () => form.requestSubmit($(".cart-update", form))));
}

/* ---------- try-on ---------- */
const T = { handle: null, p: null, photo: null, photoUrl: null, email: "", draft: {}, contact: undefined };
const tBody = () => $("#tryonBody");

/* ---------- mobile number + updates consent ----------
   Stored in Supabase (contacts + consent_log) through the save_contact() function.
   The checkbox is never pre-ticked, and CONSENT_TEXT is saved word for word with each choice. */
const CONSENT_TEXT = "Send me new arrivals and offers on WhatsApp and email. I can turn this off anytime.";
const PENDING_KEY = "nartha_pending_contact";
const mobileDigits = (v) => { let d = String(v || "").replace(/\D/g, ""); if (/^(91|0)[6-9]\d{9}$/.test(d)) d = d.slice(-10); return d; };
const validMobile = (d) => /^[6-9]\d{9}$/.test(d);
function contactFields(d = {}, withEmail = false) {
  return `${withEmail ? `<div class="field"><label for="cem">Email <span class="opt">optional</span></label><input id="cem" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(d.email || "")}"></div>` : ""}<div class="field"><label for="mob">Mobile number <span class="opt">optional</span></label>
      <div class="tel"><span>+91</span><input id="mob" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="14" placeholder="98765 43210" value="${esc(d.phone || "")}"></div></div>
    <label class="consent"><input type="checkbox" id="optin"${d.consent ? " checked" : ""}><span>${esc(CONSENT_TEXT)} <a href="/pages/try-on-privacy" target="_blank" rel="noopener">How we use it</a></span></label>`;
}
function readContactFields() {
  const phone = mobileDigits($("#mob")?.value);
  const email = ($("#cem")?.value || "").trim();
  return { phone, email, consent: !!$("#optin")?.checked, ok: (!phone || validMobile(phone)) && (!email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) };
}
async function saveContact({ phone, consent, email }, source) {
  const { data, error } = await (await getSb()).rpc("save_contact", {
    p_phone: phone || null, p_consent: consent, p_consent_text: consent === null ? null : CONSENT_TEXT,
    p_source: source, p_user_agent: navigator.userAgent, p_email: email || null,
  });
  if (error) throw error;
  T.contact = data;
  return data;
}
let flushing = null;
function flushPendingContact() {
  if (flushing) return flushing;
  flushing = (async () => {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(PENDING_KEY) || "null"); } catch {}
    if (!p) return;
    if (Date.now() - (p.at || 0) > 3 * 3600e3) { try { localStorage.removeItem(PENDING_KEY); } catch {} return; } // stale
    const { data: { session } } = await (await getSb()).auth.getSession();
    if (!session) return;
    await saveContact(p, "tryon_signin");
    try { localStorage.removeItem(PENDING_KEY); } catch {}
  })().catch(() => {}).finally(() => { flushing = null; });
  return flushing;
}
async function loadContact() {
  if (T.contact !== undefined) return T.contact;
  await flushPendingContact();
  if (T.contact !== undefined) return T.contact;
  const { data, error } = await (await getSb()).from("contacts").select("phone,email,marketing_consent").maybeSingle();
  if (!error) T.contact = data; // null = never asked
  return T.contact ?? null;
}
// Small card under the try-on: asks once if we have nothing, otherwise shows the current choice with an off/on switch.
function renderContactCard(err = "") {
  const box = $("#cc"); if (!box) return;
  const c = T.contact;
  const editing = box.dataset.edit === "1" || (c === null && sessionStorage.getItem("nartha_contact_skip") !== "1");
  if (editing) {
    box.innerHTML = `<div class="cc">${err ? `<div class="err">${esc(err)}</div>` : ""}
      <b>${c ? "Get updates" : "Stay in the loop"}</b><p class="hint">New weaves and offers, a few times a month.</p>
      ${contactFields({ phone: c?.phone ? c.phone.slice(3) : T.draft.phone, email: c?.email || "", consent: false }, T.anon)}
      <div class="row"><button class="btn dark" id="ccSave">Save</button><button class="btn line" id="ccSkip">${c ? "Cancel" : "Not now"}</button></div></div>`;
    $("#ccSave").onclick = async () => {
      const f = readContactFields();
      if (!f.ok) return renderContactCard("Please check the email and 10-digit mobile number, or leave them empty.");
      $("#ccSave").disabled = true;
      try { await saveContact(f, c ? "tryon_settings" : "tryon_prompt"); box.dataset.edit = ""; renderContactCard(); }
      catch { renderContactCard("We couldn't save that. Please try again."); }
    };
    $("#ccSkip").onclick = () => { if (!c) sessionStorage.setItem("nartha_contact_skip", "1"); box.dataset.edit = ""; renderContactCard(); };
    return;
  }
  if (!c) { box.innerHTML = ""; return; }
  const num = c.phone ? ` · +91 ${c.phone.slice(3, 8)} ${c.phone.slice(8)}` : "";
  box.innerHTML = c.marketing_consent
    ? `<p class="note">WhatsApp &amp; email updates are on${esc(num)} · <a href="#" id="ccOff">Turn off</a></p>`
    : `<p class="note"><a href="#" id="ccOn">Get new arrivals on WhatsApp &amp; email</a></p>`;
  $("#ccOff") && ($("#ccOff").onclick = async (e) => {
    e.preventDefault();
    try { await saveContact({ phone: null, consent: false }, "tryon_settings"); renderContactCard(); toast("Updates turned off"); }
    catch { toast("Couldn't update. Please try again."); }
  });
  $("#ccOn") && ($("#ccOn").onclick = (e) => { e.preventDefault(); box.dataset.edit = "1"; renderContactCard(); });
}

/* ---------- share your look (optional) ----------
   The customer can let NARTHA post a try-on result on its social pages. Both boxes must be ticked; the exact
   wording is stored with the share. Sharing adds share_config.daily_bonus try-ons per day (valid 7 days).
   Nothing goes public until it's approved on the GitHub Pages site's #/admin page; the "Publish shared try-ons" Action does the posting. */
const SHARE_CONSENT_TEXT = "NARTHA may post this try-on image (not my original photo) on its social media pages, such as Instagram, Facebook and YouTube, without my name. I can ask for it to be removed anytime.";
const SHARE_ATTEST_TEXT = "I'm the person in this photo and I'm 18 or older.";
const SHARE_STATUS = { pending: "waiting for review", approved: "approved, going up soon", published: "posted", rejected: "not posted", withdrawn: "removed" };
let shareCfg = null;
async function shareSettings() {
  if (shareCfg) return shareCfg;
  const { data, error } = await (await getSb()).rpc("share_settings");
  if (!error) shareCfg = data;
  return shareCfg;
}
async function withdrawShare(id) {
  const { error } = await (await getSb()).rpc("withdraw_share", { p_id: id });
  if (error) throw error;
}
async function renderShareBox(tryonId, err = "") {
  const box = $("#share"); if (!box || !tryonId) return;
  const cfg = await shareSettings().catch(() => null);
  if (!cfg?.enabled) { box.innerHTML = `<p class="note soon">✦ Coming soon: share your look on NARTHA's pages and earn extra try-ons.</p>`; return; }
  const { data: s } = await (await getSb()).from("shares").select("id,status").eq("tryon_id", tryonId).maybeSingle();
  if (s && s.status !== "withdrawn") {
    box.innerHTML = `<p class="note">Shared with NARTHA · ${esc(SHARE_STATUS[s.status] || s.status)} · <a href="#" id="shRemove">Remove</a></p>`;
    $("#shRemove").onclick = async (e) => {
      e.preventDefault();
      try { await withdrawShare(s.id); toast("Removed. We'll take it down if it was posted."); renderShareBox(tryonId); }
      catch { toast("Couldn't remove it. Please try again."); }
    };
    return;
  }
  const bonus = cfg.bonus_left_today > 0;
  box.innerHTML = `<div class="cc share">${err ? `<div class="err">${esc(err)}</div>` : ""}
    <b>${bonus ? "Share your look, get 1 extra try-on" : "Share your look"}</b>
    <p class="hint">${bonus ? "Let us feature this try-on on NARTHA's pages and we'll add 1 try-on to your week right away." : "You've already earned today's extra try-on, but you can still share this look."} We check every post before it goes up.</p>
    <label class="consent"><input type="checkbox" id="shOk"><span>${esc(SHARE_CONSENT_TEXT)} <a href="/pages/try-on-privacy" target="_blank" rel="noopener">Details</a></span></label>
    <label class="consent"><input type="checkbox" id="shMe"><span>${esc(SHARE_ATTEST_TEXT)}</span></label>
    <button class="btn dark block" id="shGo" disabled>Share my look</button></div>`;
  const upd = () => { $("#shGo").disabled = !($("#shOk").checked && $("#shMe").checked); };
  $("#shOk").onchange = upd; $("#shMe").onchange = upd;
  $("#shGo").onclick = async () => {
    $("#shGo").disabled = true;
    const { data, error } = await (await getSb()).rpc("create_share", {
      p_tryon: tryonId, p_consent_text: `${SHARE_CONSENT_TEXT} | ${SHARE_ATTEST_TEXT}`, p_attested: true, p_user_agent: navigator.userAgent,
    });
    if (error) return renderShareBox(tryonId, "We couldn't share that. Please try again.");
    shareCfg = null;
    if (data?.bonus_granted && T.quota) {
      T.quota = { ...T.quota, limit: T.quota.limit + 1, remaining: T.quota.remaining + 1 };
      const q = $("#tryonBody .quota"); if (q) q.outerHTML = quotaDots(T.quota);
      toast("Thank you! 1 extra try-on added");
    } else toast("Thank you for sharing!");
    renderShareBox(tryonId);
  };
}
// "Your shared looks" list on the photo step, so a share can be removed any time.
async function renderMyShares() {
  const box = $("#myShares"); if (!box) return;
  const { data } = await (await getSb()).from("shares").select("id,handle,status").neq("status", "withdrawn")
    .order("created_at", { ascending: false }).limit(20);
  if (!data?.length) { box.innerHTML = ""; return; }
  box.innerHTML = `<details class="acc mysh"><summary>Your shared looks (${data.length})</summary><div>
    ${data.map((s) => `<p>${esc(prettyHandle(s.handle))} · ${esc(SHARE_STATUS[s.status] || s.status)} · <a href="#" data-unshare="${s.id}">Remove</a></p>`).join("")}</div></details>`;
  box.querySelectorAll("[data-unshare]").forEach((a) => a.onclick = async (e) => {
    e.preventDefault();
    try { await withdrawShare(a.dataset.unshare); toast("Removed. We'll take it down if it was posted."); renderMyShares(); }
    catch { toast("Couldn't remove it. Please try again."); }
  });
}

async function fn(payload) {
  const { data: { session } } = await (await getSb()).auth.getSession();
  const r = await fetch(`${CFG.supabaseUrl}/functions/v1/tryon`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}`, apikey: CFG.supabaseAnonKey },
    body: JSON.stringify(payload),
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
function header(p) {
  return `<div class="t-head"><img src="${img(p.images[0], 120)}" alt=""><div><small>Virtual try-on</small><h3>${esc(p.title)}</h3></div></div>`;
}
function quotaDots(q) {
  if (!q) return "";
  const dots = Array.from({ length: q.limit }, (_, i) => `<i class="${i < q.used ? "used" : ""}"></i>`).join("");
  const reset = q.reset_at && q.remaining === 0 ? ` · resets ${new Date(q.reset_at).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}` : "";
  return `<div class="quota">${dots}<span>${q.remaining} of ${q.limit} try-ons left this week${reset}</span></div>`;
}

async function openTryOn(handle) {
  T.handle = handle;
  open($("#tryon"));
  tBody().innerHTML = `<div class="loader" style="padding:30px">${A.loomSVG(72, "qLoom")}</div>`;
  A.weave($("#qLoom"), { rows: 6, rowTime: 0.2 });
  T.p = await getProduct(handle).catch(() => null);
  if (!T.p) { tBody().innerHTML = `<div class="err">We couldn't load this saree. Please refresh and try again.</div>`; return; }
  // No email sign-in needed: start an anonymous session (one private ID per browser). Every try-on is
  // still recorded against it, and the weekly + daily limits still apply. Falls back to email sign-in
  // if anonymous sign-ins are switched off in Supabase.
  const sb = await getSb();
  let { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const { data, error } = await sb.auth.signInAnonymously();
    if (error || !data?.session) return stepSignIn();
    session = data.session;
  }
  T.anon = !!session.user?.is_anonymous;
  track("tryon_open", handle, { anon: T.anon });
  stepPhoto();
}
function stepSignIn(err = "") {
  const p = T.p;
  tBody().innerHTML = `${header(p)}
    ${err ? `<div class="err">${esc(err)}</div>` : ""}
    <p class="hint">Sign in with your email to use try-on. You get <b>${CFG.weeklyLimit} free try-ons every week</b>, and your photos stay private to your account.</p>
    <form id="emailForm"><div class="field"><label for="em">Email</label><input id="em" type="email" required autocomplete="email" placeholder="you@example.com" value="${esc(T.email)}"></div>
    ${contactFields(T.draft)}
    <button class="btn dark block">Send me a code</button></form>`;
  $("#emailForm").onsubmit = async (e) => {
    e.preventDefault(); T.email = $("#em").value.trim();
    const f = readContactFields(); T.draft = f;
    if (!f.ok) return stepSignIn("Please enter a 10-digit Indian mobile number, or leave it empty.");
    // Kept until sign-in finishes (code or email link, even in a new tab), then saved by flushPendingContact().
    try { localStorage.setItem(PENDING_KEY, JSON.stringify({ phone: f.phone, consent: f.consent, at: Date.now() })); } catch {}
    e.submitter && (e.submitter.disabled = true);
    sessionStorage.setItem("nartha_after_login", JSON.stringify({ path: location.pathname, handle: T.handle }));
    const { error } = await (await getSb()).auth.signInWithOtp({ email: T.email, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) return stepSignIn(error.message.includes("rate") ? "Too many emails just now. Please wait a minute and try again." : error.message);
    stepCode();
  };
}
function stepCode(err = "") {
  const p = T.p;
  tBody().innerHTML = `${header(p)}${err ? `<div class="err">${esc(err)}</div>` : ""}
    <p class="hint">We sent a sign-in email to <b>${esc(T.email)}</b>. Enter the code from it, or just tap the link in the email.</p>
    <form id="codeForm"><div class="field"><label for="code">Code</label><input id="code" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></div>
    <button class="btn dark block">Verify</button></form>
    <p class="note"><a href="#" id="back" style="text-decoration:underline">Use a different email</a></p>`;
  $("#back").onclick = (e) => { e.preventDefault(); stepSignIn(); };
  $("#codeForm").onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await (await getSb()).auth.verifyOtp({ email: T.email, token: $("#code").value.trim(), type: "email" });
    if (error) return stepCode("That code didn't work. Check the latest email and try again.");
    sessionStorage.removeItem("nartha_after_login");
    await flushPendingContact();
    stepPhoto();
  };
}
async function stepPhoto(err = "") {
  const p = T.p;
  tBody().innerHTML = `${header(p)}<div class="loader" style="padding:20px">${A.loomSVG(72, "qLoom")}</div>`;
  A.weave($("#qLoom"), { rows: 6, rowTime: 0.2 });
  const { data: q } = await fn({ action: "status" });
  T.quota = q;
  if (q?.error === "sign_in_required") return stepSignIn();
  if (q && q.enabled === false) {
    tBody().innerHTML = `${header(p)}<div class="err">Try-on is being set up and will open shortly. You can still add this saree to your bag.</div><button class="btn red block" data-add="${variantOf(p)}" data-close>Add to bag</button>`;
    return;
  }
  if (q && q.remaining <= 0) return stepLimit(q);
  tBody().innerHTML = `${header(p)}${quotaDots(q)}${err ? `<div class="err">${esc(err)}</div>` : ""}
    ${T.photoUrl ? `
      <div class="preview"><figure><img src="${T.photoUrl}" alt="Your photo"><figcaption>You</figcaption></figure><figure><img src="${img(p.images[0], 500)}" alt=""><figcaption>${esc(p.title)}</figcaption></figure></div>
      <button class="btn red block" id="go">Drape it on me · uses 1 try-on</button>
      <button class="btn line block" style="margin-top:8px" id="change">Use a different photo</button>`
    : `<div class="guide"><div><b>🧍‍♀️</b>Full length, head to toe</div><div><b>☀️</b>Good light, face visible</div><div><b>🙆‍♀️</b>Stand straight, arms down</div></div>
      <div class="drop"><b>Add your photo</b><span class="hint">Fitted clothes work best. One person only.</span>
        <div class="row"><label class="btn dark"><input type="file" accept="image/*" capture="environment" hidden id="cam">Take photo</label>
        <label class="btn line"><input type="file" accept="image/*" hidden id="file">Upload</label></div></div>`}
    <p class="note">Results are AI previews; actual colours and drape can vary slightly. Your photo is used only to make your try-on.</p>
    <div id="cc"></div><div id="myShares"></div>`;
  loadContact().then(() => renderContactCard()).catch(() => {});
  renderMyShares().catch(() => {});
  const pick = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    try { T.photo = await shrink(f); T.photoUrl = "data:image/jpeg;base64," + T.photo; track("photo_added", T.handle, { via: e.target.id }); stepPhoto(); }
    catch { stepPhoto("We couldn't read that photo. Please try a JPG or PNG."); }
  };
  $("#cam") && ($("#cam").onchange = pick);
  $("#file") && ($("#file").onchange = pick);
  $("#change") && ($("#change").onclick = () => { T.photo = T.photoUrl = null; stepPhoto(); });
  $("#go") && ($("#go").onclick = generate);
}
function stepLimit(q) {
  const p = T.p;
  track("limit_hit", T.handle);
  const when = q.reset_at ? new Date(q.reset_at).toLocaleString("en-IN", { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "next week";
  tBody().innerHTML = `${header(p)}${quotaDots(q)}
    <p class="hint">You've used this week's ${q.limit} try-ons. Your next one unlocks on <b>${esc(when)}</b>.</p>
    <p class="hint">Earlier try-ons of the same photo and saree are always free to view again.</p>
    <button class="btn red block" data-add="${variantOf(p)}" data-from="limit" data-close>Add to bag</button>`;
}
const MSG = {
  weekly_limit: null, daily_cap: "Try-on is very busy today. Please come back tomorrow.", paused: "Try-on is paused for a short while.",
  not_configured: "Try-on is being set up and will open shortly.", out_of_stock: "This saree just sold out.",
  photo_too_large: "That photo is too large. Please try another.", generation_failed: "Something went wrong while draping. This attempt didn't count. Please try again.",
};
async function generate() {
  const p = T.p;
  const lines = ["Reading the weave…", "Setting the pleats…", "Placing the pallu…", "Matching the blouse…", "Almost there…"];
  tBody().innerHTML = `${header(p)}<div class="loader">${A.loomSVG(130, "tryLoom")}<b id="ld">${lines[0]}</b><span class="hint">This takes about 30–60 seconds. Keep this open.</span></div>`;
  const loomTl = A.weave($("#tryLoom"), { rows: 9, rowTime: 0.45 });
  track("tryon_start", p.handle);
  let i = 0; const iv = setInterval(() => { const el = $("#ld"); if (el) el.textContent = lines[Math.min(++i, lines.length - 1)]; }, 7000);
  const { status, data } = await fn({ photo: T.photo, handle: p.handle });
  clearInterval(iv); loomTl.kill?.();
  if (status === 401) return stepSignIn("Please sign in again.");
  if (data.error === "weekly_limit") return stepLimit({ limit: data.limit, used: data.limit, remaining: 0, reset_at: data.reset_at });
  if (!data.image) track("tryon_error", p.handle, { error: data.error || String(status) });
  else track("tryon_result", p.handle, { cached: !!data.cached });
  if (!data.image) return stepPhoto(MSG[data.error] || "Something went wrong. Please try again.");
  if (typeof data.remaining === "number") {
    const limit = data.limit ?? T.quota?.limit ?? CFG.weeklyLimit;
    T.quota = { ...T.quota, limit, remaining: data.remaining, used: limit - data.remaining };
  }
  tBody().innerHTML = `${header(p)}<div class="result"><img class="reveal-img" src="${data.image}" alt="You wearing ${esc(p.title)}">
    ${data.cached ? `<p class="note">You've tried this one before, so this didn't use a try-on.</p>` : quotaDots(T.quota)}
    <div class="row"><button class="btn red" data-add="${variantOf(p)}" data-from="tryon">Add to bag</button><a class="btn line" id="saveImg" href="${data.image}" download="nartha-${esc(p.handle)}.png" target="_blank" rel="noopener">Save image</a></div>
    <p class="note">AI preview. Handcrafted fabric may vary slightly in colour and print placement.</p>
    <div id="share"></div></div>`;
  $("#saveImg").onclick = () => track("image_saved", p.handle);
  renderShareBox(data.id).catch(() => {});
  window.gsap?.fromTo(".reveal-img", { clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)", duration: 1.2, ease: "power4.inOut" });
}
async function shrink(file, max = 1024) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}



/* ---------- boot ---------- */
(async () => {
  $$("[data-loom]").forEach((el) => { el.innerHTML = A.loomSVG(64, el.dataset.loom); A.weave($(`#${el.dataset.loom}`), { rows: 7, rowTime: 0.3 }); });
  bindCollection();
  bindProduct();
  bindCartPage();
  A.heroSlideshow($("#hero") || document.createElement("div"));
  A.beforeAfter($("#ba"));
  A.animatePage(document);
  finishLoader();
  try { sessionStorage.setItem("nartha_seen", "1"); } catch {}
  A.initCursor();
  // Private insights page (/pages/insights): loaded only there, and only admins get data.
  if ($("#insights")) (await import(window.NARTHA.insights)).default({ root: $("#insights"), getSb, esc });
  // Try-on page: saree picker with colour/type/collection filters. Its cards open try-on via [data-try].
  if ($("[data-picker]")) (await import(window.NARTHA.picker)).default({ root: $("[data-picker]") });
  if (/access_token=|error_description=/.test(location.hash)) {
    // Back from the sign-in email link: let Supabase read the session, then tidy the address bar.
    const sb = await getSb();
    await sb.auth.getSession();
    history.replaceState(null, "", location.pathname + location.search);
  }
})();
