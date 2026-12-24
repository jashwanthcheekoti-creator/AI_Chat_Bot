-- ============================================================================
-- NEXUS AI — Phase 11A.1 Migration (Backward-Compatible, Non-Destructive)
-- Image Intelligence Foundation:
--   1. Private Supabase Storage bucket: user-media
--   2. public.media_assets
--   3. public.message_media
--
-- SAFETY:
-- - Does NOT drop, alter, or truncate existing Phase 9 / Phase 10D tables.
-- - Safe to run multiple times (idempotent IF NOT EXISTS / ON CONFLICT guards).
-- - Explicitly revokes ALL (including REFERENCES, TRIGGER, TRUNCATE) from
--   PUBLIC, anon, and authenticated BEFORE granting only required CRUD ops.
-- - Enforces conversation ownership on media_assets INSERT/UPDATE.
-- - Enforces message ownership via Messages -> Conversations JOIN (since
--   public."Messages" has bigint id and no standalone user_id column).
-- - Enforces composite FK (media_id, user_id) -> media_assets(id, user_id).
-- - Restricts Storage bucket objects strictly to user's own UUID folder.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Private Supabase Storage Bucket: user-media
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'user-media',
  'user-media',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO NOTHING;

-- Folder-prefix RLS: objects must live under <auth.uid()>/<media_id>/<filename>
DROP POLICY IF EXISTS "Users can view own user-media objects" ON storage.objects;
CREATE POLICY "Users can view own user-media objects"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'user-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can upload own user-media objects" ON storage.objects;
CREATE POLICY "Users can upload own user-media objects"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'user-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can update own user-media objects" ON storage.objects;
CREATE POLICY "Users can update own user-media objects"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'user-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'user-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can delete own user-media objects" ON storage.objects;
CREATE POLICY "Users can delete own user-media objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'user-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- 2. public.media_assets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id bigint NULL REFERENCES public."Conversations"(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'image' CHECK (kind IN ('image', 'audio', 'video')),
  storage_path text NOT NULL UNIQUE CHECK (char_length(btrim(storage_path)) > 0 AND char_length(storage_path) <= 512),
  filename text NOT NULL CHECK (char_length(btrim(filename)) > 0 AND char_length(filename) <= 255),
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  width integer NULL CHECK (width IS NULL OR (width > 0 AND width <= 1536)),
  height integer NULL CHECK (height IS NULL OR (height > 0 AND height <= 1536)),
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('uploading', 'processing', 'ready', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_assets_id_user_id_key UNIQUE (id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_media_assets_user_created
  ON public.media_assets (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_assets_user_conversation
  ON public.media_assets (user_id, conversation_id);

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.media_assets FROM PUBLIC;
REVOKE ALL ON TABLE public.media_assets FROM anon;
REVOKE ALL ON TABLE public.media_assets FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.media_assets TO authenticated;

DROP POLICY IF EXISTS "Users can view own media assets" ON public.media_assets;
CREATE POLICY "Users can view own media assets"
  ON public.media_assets
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own media assets" ON public.media_assets;
CREATE POLICY "Users can create own media assets"
  ON public.media_assets
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (
      conversation_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public."Conversations" c
        WHERE c.id = media_assets.conversation_id
          AND c.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Users can update own media assets" ON public.media_assets;
CREATE POLICY "Users can update own media assets"
  ON public.media_assets
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (
      conversation_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public."Conversations" c
        WHERE c.id = media_assets.conversation_id
          AND c.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Users can delete own media assets" ON public.media_assets;
CREATE POLICY "Users can delete own media assets"
  ON public.media_assets
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 3. public.message_media (links Messages.id <-> media_assets(id, user_id))
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.message_media (
  message_id bigint NOT NULL REFERENCES public."Messages"(id) ON DELETE CASCADE,
  media_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0 AND sort_order <= 20),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, media_id),
  CONSTRAINT message_media_media_owner_fkey
    FOREIGN KEY (media_id, user_id)
    REFERENCES public.media_assets(id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_message_media_user_message
  ON public.message_media (user_id, message_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_message_media_media
  ON public.message_media (media_id);

ALTER TABLE public.message_media ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.message_media FROM PUBLIC;
REVOKE ALL ON TABLE public.message_media FROM anon;
REVOKE ALL ON TABLE public.message_media FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.message_media TO authenticated;

DROP POLICY IF EXISTS "Users can view own message media" ON public.message_media;
CREATE POLICY "Users can view own message media"
  ON public.message_media
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public."Messages" m
      INNER JOIN public."Conversations" c ON c.id = m.conversation_id
      WHERE m.id = message_media.message_id
        AND c.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.media_assets ma
      WHERE ma.id = message_media.media_id
        AND ma.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can create own message media" ON public.message_media;
CREATE POLICY "Users can create own message media"
  ON public.message_media
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public."Messages" m
      INNER JOIN public."Conversations" c ON c.id = m.conversation_id
      WHERE m.id = message_media.message_id
        AND c.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1
      FROM public.media_assets ma
      INNER JOIN public."Messages" m ON m.id = message_media.message_id
      WHERE ma.id = message_media.media_id
        AND ma.user_id = auth.uid()
        AND (ma.conversation_id IS NULL OR ma.conversation_id = m.conversation_id)
    )
  );

DROP POLICY IF EXISTS "Users can update own message media" ON public.message_media;
CREATE POLICY "Users can update own message media"
  ON public.message_media
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public."Messages" m
      INNER JOIN public."Conversations" c ON c.id = m.conversation_id
      WHERE m.id = message_media.message_id
        AND c.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.media_assets ma
      WHERE ma.id = message_media.media_id
        AND ma.user_id = auth.uid()
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public."Messages" m
      INNER JOIN public."Conversations" c ON c.id = m.conversation_id
      WHERE m.id = message_media.message_id
        AND c.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1
      FROM public.media_assets ma
      INNER JOIN public."Messages" m ON m.id = message_media.message_id
      WHERE ma.id = message_media.media_id
        AND ma.user_id = auth.uid()
        AND (ma.conversation_id IS NULL OR ma.conversation_id = m.conversation_id)
    )
  );

DROP POLICY IF EXISTS "Users can delete own message media" ON public.message_media;
CREATE POLICY "Users can delete own message media"
  ON public.message_media
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public."Messages" m
      INNER JOIN public."Conversations" c ON c.id = m.conversation_id
      WHERE m.id = message_media.message_id
        AND c.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.media_assets ma
      WHERE ma.id = message_media.media_id
        AND ma.user_id = auth.uid()
    )
  );
