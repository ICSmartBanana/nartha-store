// Private try-on insights for /pages/insights. Data comes from Supabase admin_stats(), which only
// answers for emails listed in the share_admins table; everyone else sees a sign-in form.
const CSS = `
.insights{padding-top:28px;padding-bottom:60px}
.insights .ins-head{display:flex;flex-wrap:wrap;align-items:end;justify-content:space-between;gap:12px;margin-bottom:18px}
.insights .seg{display:inline-flex;border:1px solid var(--line);border-radius:999px;overflow:hidden;background:var(--card)}
.insights .seg button{padding:7px 14px;font-size:13px;color:var(--ink-2)}
.insights .seg button.on{background:var(--ink);color:var(--paper)}
.insights .tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin:0 0 22px}
.insights .tile{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:14px 16px}
.insights .tile b{display:block;font-family:var(--serif);font-size:28px;font-weight:400;line-height:1.1;font-variant-numeric:tabular-nums}
.insights .tile span{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.insights .tile small{display:block;color:var(--ink-2);font-size:12px;margin-top:4px}
.insights .panel{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:16px 18px;margin-bottom:16px}
.insights .panel h2{font-size:20px;margin-bottom:4px}
.insights .panel .sub{color:var(--muted);font-size:12px;margin:0 0 12px}
.insights .grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
@media (max-width:820px){.insights .grid2{grid-template-columns:1fr}}
.insights .chart{position:relative}
.insights .chart svg{width:100%;height:auto;display:block;stroke:none;fill:initial}
.insights .chart .tip{position:absolute;pointer-events:none;background:var(--ink);color:var(--paper);font-size:12px;padding:6px 9px;border-radius:8px;white-space:nowrap;transform:translate(-50%,-110%);opacity:0;transition:opacity .12s}
.insights .funnel{display:grid;gap:8px}
.insights .frow{display:grid;grid-template-columns:150px 1fr 70px;align-items:center;gap:10px;font-size:13px}
.insights .fbar{height:14px;background:var(--paper-2);border-radius:4px;overflow:hidden}
.insights .fbar i{display:block;height:100%;background:var(--madder);border-radius:0 4px 4px 0}
.insights .frow em{font-style:normal;text-align:right;font-variant-numeric:tabular-nums;color:var(--ink-2)}
.insights table{width:100%;border-collapse:collapse;font-size:13px}
.insights th{text-align:left;font-weight:600;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.06em;padding:6px 8px;border-bottom:1px solid var(--line)}
.insights td{padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top;font-variant-numeric:tabular-nums}
.insights td.num,.insights th.num{text-align:right}
.insights .scroll{overflow-x:auto}
.insights .pill{display:inline-block;font-size:11px;padding:1px 8px;border-radius:999px;border:1px solid var(--line)}
.insights .pill.failed{border-color:var(--madder);color:var(--madder)}
.insights .warn{background:#fbecd0;border:1px solid var(--turmeric);border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:16px}
.insights .signin{max-width:380px;margin:30px auto}
.insights .muted{color:var(--muted)}
`;

const nf = (n, d = 0) => Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d });
const sareeName = (h = "") => {
  let s = h; try { s = decodeURIComponent(h); } catch {}
  s = s.replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/-nartha.*$/i, "").replace(/-/g, " ").trim();
  return s.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) || h;
};
const when = (t) => new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default async function insights({ root, getSb, esc }) {
  const style = document.createElement("style"); style.textContent = CSS; document.head.appendChild(style);
  const sb = await getSb();
  let days = 30, email = "";

  const signIn = (msg = "", step = "email") => {
    root.innerHTML = `<div class="signin panel"><h2>Try-on insights</h2>
      <p class="sub">Private. Sign in with an admin email.</p>
      ${msg ? `<div class="err">${esc(msg)}</div>` : ""}
      ${step === "email"
        ? `<form id="insEmail"><div class="field"><label for="insEm">Email</label><input id="insEm" type="email" required value="${esc(email)}" autocomplete="email"></div><button class="btn dark block">Send me a code</button></form>`
        : `<form id="insCode"><div class="field"><label for="insC">Code from the email</label><input id="insC" class="otp" inputmode="numeric" maxlength="8" required autocomplete="one-time-code"></div><button class="btn dark block">Verify</button></form>`}
    </div>`;
    const f1 = root.querySelector("#insEmail"), f2 = root.querySelector("#insCode");
    if (f1) f1.onsubmit = async (e) => {
      e.preventDefault(); email = root.querySelector("#insEm").value.trim();
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.href } });
      if (error) return signIn(error.message.includes("rate") ? "Too many emails just now. Please wait a minute." : "Couldn't send a code to that email.");
      signIn("", "code");
    };
    if (f2) f2.onsubmit = async (e) => {
      e.preventDefault();
      const { error } = await sb.auth.verifyOtp({ email, token: root.querySelector("#insC").value.trim(), type: "email" });
      if (error) return signIn("That code didn't work. Check the latest email.", "code");
      load();
    };
  };

  async function load() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session || session.user?.is_anonymous) return signIn();
    root.innerHTML = `<p class="note">Loading…</p>`;
    const { data, error } = await sb.rpc("admin_stats", { p_days: days });
    if (error) {
      if (/not allowed/.test(error.message)) {
        root.innerHTML = `<div class="signin panel"><h2>Not an admin</h2><p class="sub">${esc(session.user.email || "This account")} isn't on the admin list (Supabase → share_admins).</p><button class="btn line block" id="insOut">Sign in with another email</button></div>`;
        root.querySelector("#insOut").onclick = async () => { await sb.auth.signOut(); signIn(); };
        return;
      }
      root.innerHTML = `<div class="err">Couldn't load insights: ${esc(error.message)}</div>`; return;
    }
    render(data);
  }

  function render(d) {
    const t = d.totals, f = d.funnel, rate = Number(d.usd_inr) || 85;
    const inrOf = (usd) => "₹" + nf(Number(usd) * rate, Number(usd) * rate < 100 ? 1 : 0);
    const est = t.estimated_count > 0;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "–");

    root.innerHTML = `
      <div class="ins-head">
        <div><div class="eyebrow">Private</div><h1 class="page-title">Try-on insights</h1>
          <p class="muted" style="margin:4px 0 0;font-size:13px">Since ${new Date(d.from).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · times in your local time · all-time: ${nf(d.all_time.tryons)} try-ons by ${nf(d.all_time.visitors)} visitors</p></div>
        <div class="seg" role="group" aria-label="Period">${[7, 30, 90].map((n) => `<button data-days="${n}" class="${n === days ? "on" : ""}">${n} days</button>`).join("")}</div>
      </div>
      ${t.unpriced_models?.length ? `<div class="warn">No price row for ${t.unpriced_models.map(esc).join(", ")}: cost uses gpt-image-1 prices. Add a row in Supabase → model_prices for exact numbers.</div>` : ""}
      <div class="tiles">
        <div class="tile"><span>Try-ons</span><b>${nf(t.tryons)}</b><small>${nf(t.failed)} failed · ${nf(t.products)} sarees</small></div>
        <div class="tile"><span>Visitors</span><b>${nf(t.visitors)}</b><small>${nf(t.anon_visitors)} no sign-in · ${nf(t.email_visitors)} email</small></div>
        <div class="tile"><span>AI spend${est ? " (part est.)" : ""}</span><b>${inrOf(t.cost_usd)}</b><small>$${nf(t.cost_usd, 2)} · ${inrOf(t.avg_cost_usd || 0)} per try-on</small></div>
        <div class="tile"><span>Added to bag after try-on</span><b>${nf(f.added_to_bag)}</b><small>${pct(f.added_to_bag, f.got_result)} of visitors who saw a result</small></div>
        <div class="tile"><span>Marketing opt-ins</span><b>${nf(d.contacts.opted_in)}</b><small>of ${nf(d.contacts.total)} contacts · ${nf(d.contacts.with_phone)} with mobile</small></div>
        <div class="tile"><span>Avg. time to drape</span><b>${t.avg_seconds != null ? nf(t.avg_seconds, 0) + "s" : "–"}</b><small>${esc((t.models || []).join(", ") || "–")}</small></div>
      </div>
      <div class="grid2">
        <div class="panel"><h2>Try-ons per day</h2><p class="sub">Successful try-ons. Hover a bar for details.</p><div class="chart" id="chTry"></div></div>
        <div class="panel"><h2>AI spend per day</h2><p class="sub">In ₹, at ₹${nf(rate)} per US$1${est ? ". Older try-ons use an estimated cost" : ""}.</p><div class="chart" id="chCost"></div></div>
      </div>
      <div class="grid2">
        <div class="panel"><h2>Try-on funnel</h2><p class="sub">Unique visitors at each step (tracking started 29 Nov 2026).</p><div class="funnel" id="funnel"></div>
          <p class="sub" style="margin-top:10px">${nf(f.hit_limit)} hit the weekly limit · ${nf(f.repeat_views)} free repeat views · ${nf(f.saved_image)} saved their image</p></div>
        <div class="panel"><h2>Most tried sarees</h2><p class="sub">In this period.</p><div class="scroll"><table><thead><tr><th>Saree</th><th class="num">Try-ons</th><th class="num">Visitors</th><th class="num">Failed</th></tr></thead><tbody>
          ${d.top_products.map((p) => `<tr><td><a href="/products/${encodeURIComponent(p.handle)}" style="text-decoration:underline">${esc(sareeName(p.handle))}</a></td><td class="num">${nf(p.tryons)}</td><td class="num">${nf(p.visitors)}</td><td class="num">${nf(p.failed)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">No try-ons yet.</td></tr>`}
        </tbody></table></div></div>
      </div>
      <div class="panel"><h2>Recent try-ons</h2><p class="sub">Last 25. Visitor = first 8 characters of their private ID.</p><div class="scroll"><table><thead><tr><th>When</th><th>Saree</th><th>Visitor</th><th>Status</th><th class="num">Time</th><th class="num">Cost</th></tr></thead><tbody>
        ${d.recent.map((r) => `<tr><td>${when(r.at)}</td><td>${esc(sareeName(r.handle))}</td><td><code>${esc(r.visitor)}</code> ${r.anon ? '<span class="pill">no sign-in</span>' : '<span class="pill">email</span>'}</td>
          <td><span class="pill ${r.status}">${esc(r.status)}</span>${r.error ? `<div class="muted" style="font-size:11px">${esc(r.error)}</div>` : ""}</td>
          <td class="num">${r.seconds != null ? nf(r.seconds, 0) + "s" : "–"}</td><td class="num">${r.status === "done" ? inrOf(r.cost_usd) + (r.estimated ? " <span class='muted'>est.</span>" : "") : "–"}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">Nothing yet.</td></tr>`}
      </tbody></table></div></div>
      ${d.errors.length ? `<div class="panel"><h2>Errors</h2><p class="sub">Failed try-ons don't count against the customer's limit.</p><table><thead><tr><th>Error</th><th class="num">Count</th><th>Last</th></tr></thead><tbody>
        ${d.errors.map((e) => `<tr><td>${esc(e.error || "unknown")}</td><td class="num">${nf(e.count)}</td><td>${when(e.last)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <div class="panel"><h2>Contacts &amp; sharing</h2><p class="sub">Consent changes are in this period; contact totals are all-time.</p>
        <table><tbody>
          <tr><td>Contacts saved</td><td class="num">${nf(d.contacts.total)} <span class="muted">(${nf(d.contacts.new_in_period)} new)</span></td></tr>
          <tr><td>With email / with mobile</td><td class="num">${nf(d.contacts.with_email)} / ${nf(d.contacts.with_phone)}</td></tr>
          <tr><td>Opt-ins / opt-outs this period</td><td class="num">${nf(d.consent.granted)} / ${nf(d.consent.withdrawn)}</td></tr>
          <tr><td>Shared looks (feature is "coming soon")</td><td class="num">${Object.entries(d.shares).map(([k, v]) => `${esc(k)} ${nf(v)}`).join(" · ") || "0"}</td></tr>
        </tbody></table></div>`;

    root.querySelectorAll("[data-days]").forEach((b) => (b.onclick = () => { days = Number(b.dataset.days); load(); }));
    bars(root.querySelector("#chTry"), d.daily.map((x) => ({ day: x.day, v: x.done, tip: `${nf(x.done)} try-ons · ${nf(x.visitors)} visitors${x.failed ? ` · ${x.failed} failed` : ""}` })), "var(--madder)", (v) => nf(v), 1);
    bars(root.querySelector("#chCost"), d.daily.map((x) => ({ day: x.day, v: x.cost_usd * rate, tip: `${inrOf(x.cost_usd)} ($${nf(x.cost_usd, 2)})` })), "var(--indigo)", (v) => "₹" + nf(v));

    const steps = [["Opened try-on", f.opened], ["Added a photo", f.photo_added], ["Tapped drape", f.draped], ["Saw a result", f.got_result], ["Added to bag", f.added_to_bag]];
    const top = Math.max(1, steps[0][1]);
    root.querySelector("#funnel").innerHTML = steps.map(([label, n]) =>
      `<div class="frow"><span>${label}</span><div class="fbar"><i style="width:${Math.max(n ? 2 : 0, (n / top) * 100)}%"></i></div><em>${nf(n)}${steps[0][1] ? ` · ${pct(n, steps[0][1])}` : ""}</em></div>`).join("");
  }

  // Single-series daily bar chart: thin bars rounded at the top, anchored to the baseline, recessive grid, hover tooltip.
  function bars(el, rows, color, fmt, minStep = 0) {
    const W = 640, H = 220, L = 44, Rt = 8, T = 10, B = 26;
    const max = Math.max(1, ...rows.map((r) => r.v));
    const step = Math.max(minStep, niceStep(max / 4)), top = Math.ceil(max / step) * step;
    const cw = (W - L - Rt) / Math.max(1, rows.length), bw = Math.max(2, Math.min(18, cw - 2));
    const y = (v) => T + (H - T - B) * (1 - v / top);
    let g = "";
    for (let v = 0; v <= top + 1e-9; v += step) g += `<line x1="${L}" x2="${W - Rt}" y1="${y(v)}" y2="${y(v)}" style="stroke:var(--line);stroke-width:1"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" style="fill:var(--muted)">${fmt(v)}</text>`;
    const every = Math.ceil(rows.length / 8);
    const marks = rows.map((r, i) => {
      const x = L + i * cw + (cw - bw) / 2, h = (H - T - B) - (y(r.v) - T), r4 = Math.min(4, bw / 2, h);
      const bar = r.v > 0 ? `<path d="M${x},${H - B} V${y(r.v) + r4} q0,-${r4} ${r4},-${r4} h${bw - 2 * r4} q${r4},0 ${r4},${r4} V${H - B} Z" style="fill:${color}"/>` : "";
      const lab = i % every === 0 ? `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="11" style="fill:var(--muted)">${new Date(r.day + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</text>` : "";
      return `${bar}${lab}<rect x="${L + i * cw}" y="${T}" width="${cw}" height="${H - T - B}" fill="transparent" data-i="${i}"/>`;
    }).join("");
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily chart">${g}<line x1="${L}" x2="${W - Rt}" y1="${H - B}" y2="${H - B}" style="stroke:var(--ink-2);stroke-width:1"/>${marks}</svg><div class="tip"></div>`;
    const tip = el.querySelector(".tip"), svg = el.querySelector("svg");
    svg.addEventListener("pointermove", (e) => {
      const i = e.target.dataset?.i; if (i == null) { tip.style.opacity = 0; return; }
      const r = rows[i], box = el.getBoundingClientRect();
      tip.innerHTML = `<b>${new Date(r.day + "T00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</b> · ${r.tip}`;
      tip.style.left = Math.min(Math.max(e.clientX - box.left, 90), box.width - 90) + "px"; tip.style.top = (e.clientY - box.top) + "px"; tip.style.opacity = 1;
    });
    svg.addEventListener("pointerleave", () => (tip.style.opacity = 0));
  }
  function niceStep(x) { const p = 10 ** Math.floor(Math.log10(x || 1)), n = x / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }

  load();
}
