-- Price row for the model the try-on actually uses (OPENAI_IMAGE_MODEL = gpt-image-2.6-flare).
-- USD per 1M tokens, from OpenAI's model page (Dec 2026). Applied directly on 2026-12-01.
insert into public.model_prices (model, in_text_per_m, in_image_per_m, out_per_m, est_per_image)
values ('gpt-image-2.6-flare', 5, 8, 30, 0.076)
on conflict (model) do update set in_text_per_m = excluded.in_text_per_m, in_image_per_m = excluded.in_image_per_m,
  out_per_m = excluded.out_per_m, est_per_image = excluded.est_per_image, updated_at = now();
