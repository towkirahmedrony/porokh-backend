-- Piku chat messages keep durable image references (Cloudinary secure URLs)
-- so a sent photo reappears when the chat thread is reopened or reloaded.
alter table public.ai_chat_messages
  add column if not exists images jsonb not null default '[]'::jsonb;

alter table public.ai_chat_messages
  drop constraint if exists ai_chat_messages_images_is_array;

alter table public.ai_chat_messages
  add constraint ai_chat_messages_images_is_array
  check (jsonb_typeof(images) = 'array');
