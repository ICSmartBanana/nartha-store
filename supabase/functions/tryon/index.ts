// NARTHA virtual try-on. Holds the image-API key server-side and enforces limits:
//  - a Supabase session is required (anonymous visitors included)
//  - WEEKLY_LIMIT try-ons per user per rolling 7 days (failed ones don't count)
//  - DAILY_CAP try-ons across the whole site per day (budget kill switch)
//  - same photo + same saree returns the saved result for free
//  - sharing a look (shares table) adds bonus try-ons for 7 days
import { createClient } from "npm:@supabase/supabase-js@2";

const STORE = Deno.env.get("STORE_URL") ?? "https://www.nartha.in";
const WEEKLY_LIMIT = Number(Deno.env.get("WEEKLY_LIMIT") ?? 3);
const DAILY_CAP = Number(Deno.env.get("DAILY_CAP") ?? 100);
const TRYON_ENABLED = (Deno.env.get("TRYON_ENABLED") ?? "true") !== "false";
const OPENAI_KEY = Deno.env.get("OPENAI_API_KEY");
const MODEL = Deno.env.get("OPENAI_IMAGE_MODEL") ?? "gpt-image-1";
const QUALITY = Deno.env.get("OPENAI_IMAGE_QUALITY") ?? "medium";
const MAX_PHOTO_BYTES = 2_500_000;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function prompt(title: string, type: string) {
  return `Virtual saree try-on of the saree "${title}"${type ? ` (${type})` : ""}. Image 1 is the customer. ` +
    `Image 2 shows a model wearing this exact saree and is the PRIMARY reference: copy how the saree looks when worn from it — which part of the fabric goes where, the drape, the colours, the scale of motifs and the proportions of body, border and pallu. Never copy the model herself, her face or her jewellery. ` +
    `If an image 3 is given, it is a fabric detail collage and is only a SUPPORTING close-up to keep the textile accurate (motif shapes, weave, colours). It has separate labelled or visually distinct panels for up to four parts: ` +
    `(a) the saree BODY fabric — always present; (b) the PALLU — always present, the decorative end piece; (c) the BORDER — optional, a narrow strip; (d) the BLOUSE fabric — optional. Identify each panel separately and never merge two panels into one part. ` +
    `Rules for each part: the body fabric covers the pleats, the skirt and the section wrapped around the waist. The border is ONLY a narrow edging that runs along the lengthwise edges of the saree — along the hem at the feet, up the pleat edges, and along the long edges of the pallu — with the same width relative to the saree as in image 2. ` +
    `The pallu's own field shows ONLY the pallu design; do NOT fill the pallu with the border pattern, do not tile or repeat the border across the pallu, and do not blend border and pallu motifs together. ` +
    `If a blouse panel is given, stitch a short-sleeve blouse from exactly that fabric; if not, take the blouse from image 2. If no border panel is given, take the border from image 2. ` +
    `Where image 2 and the collage seem to disagree about placement, follow image 2; use the collage only for fine fabric detail. Do not invent or simplify patterns. Dress the customer in Nivi style. ` +
    `Pleats tucked at the waist, slightly uneven and softly overlapping the way real handloom cotton falls, with small natural creases and a little volume at the hem — not stiff or perfectly symmetrical. ` +
    `The pallu goes over her left shoulder and is then brought forward and draped loosely over her left forearm, hanging in front of her body at her side so the full pallu design is clearly visible from the front. ` +
    `Keep her face, glasses, hair, skin tone, body shape and size, feet, the background and everything in the room exactly as in image 1; only her left arm bends slightly to hold the pallu. ` +
    `Photorealistic phone photo, full body head to toe.`;
}

async function sha256(buf: ArrayBuffer) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function signed(path: string) {
  const { data } = await admin.storage.from("tryons").createSignedUrl(path, 60 * 60 * 24 * 7);
  return data?.signedUrl;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  // Who is asking?
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const { data: auth } = await admin.auth.getUser(token);
  const user = auth?.user;
  // Anonymous sessions are allowed: try-on works without an email sign-in. Limits still apply per visitor and per day.
  if (!user) return json({ error: "sign_in_required" }, 401);

  const body = await req.json().catch(() => null) as { action?: string; photo?: string; handle?: string } | null;

  // Extra try-ons earned by sharing a look (see shares table), valid for 7 days.
  const { count: bonus } = await admin.from("shares").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).eq("bonus_granted", true).gt("created_at", new Date(Date.now() - 7 * 864e5).toISOString());
  const limit = WEEKLY_LIMIT + (bonus ?? 0);

  // Quota check only
  if (body?.action === "status") {
    const { data } = await admin.from("tryons").select("created_at").eq("user_id", user.id)
      .neq("status", "failed").gt("created_at", new Date(Date.now() - 7 * 864e5).toISOString())
      .order("created_at", { ascending: true });
    const used = data?.length ?? 0;
    const reset = data?.[0] ? new Date(new Date(data[0].created_at).getTime() + 7 * 864e5).toISOString() : null;
    return json({ limit, bonus: bonus ?? 0, used, remaining: Math.max(0, limit - used), reset_at: reset, enabled: TRYON_ENABLED && !!OPENAI_KEY });
  }

  if (!TRYON_ENABLED) return json({ error: "paused" }, 503);
  if (!OPENAI_KEY) return json({ error: "not_configured" }, 503);
  // Shopify handles can contain emoji and other symbols (e.g. "🌿-dhumra-valli-…"), so only block
  // characters that could change the store URL. Accept raw or percent-encoded handles.
  if (body?.handle) { try { body.handle = decodeURIComponent(body.handle); } catch { /* keep as sent */ } }
  if (!body?.photo || !body?.handle || body.handle.length > 255 || /[\/\\?#\s]|\.\./.test(body.handle)) return json({ error: "bad_request" }, 400);

  const photo = Uint8Array.from(atob(body.photo.replace(/^data:image\/\w+;base64,/, "")), (c) => c.charCodeAt(0));
  if (photo.byteLength > MAX_PHOTO_BYTES) return json({ error: "photo_too_large" }, 413);

  // Product comes from the store itself, never from the browser.
  const pr = await fetch(`${STORE}/products/${encodeURIComponent(body.handle)}.js`);
  if (!pr.ok) return json({ error: "unknown_product" }, 404);
  const product = await pr.json();
  if (!product.available) return json({ error: "out_of_stock" }, 409);
  // Image 1 of every product is the worn shot, image 2 the body/pallu/blouse detail collage.
  const refUrls = ((product.images ?? []) as string[]).slice(0, 2).map((u) => u.replace(/^\/\//, "https://"));
  if (!refUrls.length) return json({ error: "no_product_image" }, 422);

  const tag = new TextEncoder().encode("|" + body.handle + "|v5");
  const hashInput = new Uint8Array(photo.byteLength + tag.byteLength);
  hashInput.set(photo, 0); hashInput.set(tag, photo.byteLength);
  const hash = await sha256(hashInput.buffer);

  // Same photo + same saree = free repeat.
  const { data: cached } = await admin.from("tryons").select("id,result_path").eq("user_id", user.id)
    .eq("input_hash", hash).eq("status", "done").limit(1).maybeSingle();
  if (cached?.result_path) return json({ id: cached.id, image: await signed(cached.result_path), cached: true });

  const { data: r, error: rErr } = await admin.rpc("reserve_tryon", {
    p_user: user.id, p_handle: body.handle, p_hash: hash, p_weekly: limit, p_daily: DAILY_CAP,
  }).single();
  if (rErr) return json({ error: "server" }, 500);
  if (!r.ok) return json({ error: r.reason, reset_at: r.reset_at, limit }, 429);

  const t0 = Date.now();
  try {
    const refs = await Promise.all(refUrls.map(async (u) =>
      (await fetch(u.includes("?") ? u + "&width=2048" : u + "?width=2048")).blob()));
    const form = new FormData();
    form.append("model", MODEL);
    form.append("prompt", prompt(product.title, product.type));
    form.append("image[]", new Blob([photo], { type: "image/jpeg" }), "customer.jpg");
    refs.forEach((b, i) => form.append("image[]", b, i === 0 ? "saree-worn.jpg" : "saree-detail.jpg"));
    // "auto" keeps the customer photo's shape; a forced 2:3 canvas made the model re-frame and redraw the face.
    form.append("size", "auto");
    form.append("quality", QUALITY);
    const ai = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST", headers: { Authorization: `Bearer ${OPENAI_KEY}` }, body: form,
    });
    const out = await ai.json();
    const b64 = out?.data?.[0]?.b64_json;
    if (!ai.ok || !b64) throw new Error(out?.error?.message ?? `image api ${ai.status}`);

    const path = `${user.id}/${r.tryon_id}.png`;
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await admin.storage.from("tryons").upload(path, bytes, { contentType: "image/png" });
    // Usage numbers let the insights page show the real cost of each try-on (prices in model_prices).
    const u = out?.usage;
    await admin.from("tryons").update({
      status: "done", result_path: path, model: MODEL, quality: QUALITY, ms: Date.now() - t0,
      input_text_tokens: u?.input_tokens_details?.text_tokens ?? null,
      input_image_tokens: u?.input_tokens_details?.image_tokens ?? (u ? u.input_tokens : null),
      output_tokens: u?.output_tokens ?? null,
    }).eq("id", r.tryon_id);
    return json({ id: r.tryon_id, image: await signed(path), limit, remaining: Math.max(0, limit - r.used), reset_at: r.reset_at });
  } catch (e) {
    // Failed attempts are refunded (they don't count toward the limit).
    await admin.from("tryons").update({ status: "failed", error: String(e).slice(0, 500), model: MODEL, quality: QUALITY, ms: Date.now() - t0 }).eq("id", r.tryon_id);
    return json({ error: "generation_failed" }, 502);
  }
});
