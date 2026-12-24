-- ============================================================================
-- NEXUS AI — Phase 10D.1 Migration (Backward-Compatible, Non-Destructive)
-- Document Processing Foundation: public.documents & public.document_chunks
--
-- SAFETY:
-- - Does NOT drop, alter, or truncate existing Phase 9 tables.
-- - Safe to run multiple times (idempotent IF NOT EXISTS guards).
-- - UUID primary keys, strict RLS ownership policies, least-privilege grants.
-- - SECURITY INVOKER RPC with empty search_path (no pg_catalog prefix on
--   coalesce/least/greatest syntax constructs).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. public.documents
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id bigint NULL REFERENCES public."Conversations"(id) ON DELETE SET NULL,
  filename text NOT NULL CHECK (char_length(btrim(filename)) > 0 AND char_length(filename) <= 255),
  extension text NOT NULL CHECK (extension IN ('.pdf', '.txt', '.md', '.csv', '.json')),
  mime_type text NOT NULL CHECK (char_length(mime_type) > 0 AND char_length(mime_type) <= 120),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  page_count integer NULL CHECK (page_count IS NULL OR (page_count >= 0 AND page_count <= 100)),
  row_count integer NULL CHECK (row_count IS NULL OR (row_count >= 0 AND row_count <= 5000)),
  chunk_count integer NOT NULL DEFAULT 0 CHECK (chunk_count >= 0 AND chunk_count <= 500),
  status text NOT NULL DEFAULT 'ready' CHECK (status IN ('processing', 'ready', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documents_id_user_id_key UNIQUE (id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_documents_user_created
  ON public.documents (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_user_conversation
  ON public.documents (user_id, conversation_id);

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.documents FROM PUBLIC;
REVOKE ALL ON TABLE public.documents FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.documents TO authenticated;

DROP POLICY IF EXISTS "Users can view own documents" ON public.documents;
CREATE POLICY "Users can view own documents"
  ON public.documents
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own documents" ON public.documents;
CREATE POLICY "Users can create own documents"
  ON public.documents
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (
      conversation_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public."Conversations" c
        WHERE c.id = documents.conversation_id
          AND c.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Users can update own documents" ON public.documents;
CREATE POLICY "Users can update own documents"
  ON public.documents
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (
      conversation_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public."Conversations" c
        WHERE c.id = documents.conversation_id
          AND c.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Users can delete own documents" ON public.documents;
CREATE POLICY "Users can delete own documents"
  ON public.documents
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 2. public.document_chunks (cascades on parent document delete)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.document_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  page_number integer NULL CHECK (page_number IS NULL OR page_number >= 1),
  token_estimate integer NOT NULL CHECK (token_estimate >= 0),
  content text NOT NULL CHECK (char_length(btrim(content)) > 0 AND char_length(content) <= 8000),
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(content, ''))) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_chunks_document_owner_fkey
    FOREIGN KEY (document_id, user_id)
    REFERENCES public.documents(id, user_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_document_chunks_doc_index
  ON public.document_chunks (document_id, chunk_index);

CREATE INDEX IF NOT EXISTS idx_document_chunks_user_doc
  ON public.document_chunks (user_id, document_id);

CREATE INDEX IF NOT EXISTS idx_document_chunks_search_vector
  ON public.document_chunks
  USING GIN (search_vector);

ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.document_chunks FROM PUBLIC;
REVOKE ALL ON TABLE public.document_chunks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.document_chunks TO authenticated;

DROP POLICY IF EXISTS "Users can view own document chunks" ON public.document_chunks;
CREATE POLICY "Users can view own document chunks"
  ON public.document_chunks
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can create own document chunks" ON public.document_chunks;
CREATE POLICY "Users can create own document chunks"
  ON public.document_chunks
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can update own document chunks" ON public.document_chunks;
CREATE POLICY "Users can update own document chunks"
  ON public.document_chunks
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can delete own document chunks" ON public.document_chunks;
CREATE POLICY "Users can delete own document chunks"
  ON public.document_chunks
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = document_chunks.document_id
        AND d.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Full-text search RPC across authenticated user's uploaded documents
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_user_document_chunks(
  query_text text,
  target_document_ids uuid[] DEFAULT NULL,
  match_limit integer DEFAULT 6
)
RETURNS TABLE (
  chunk_id uuid,
  document_id uuid,
  filename text,
  chunk_index integer,
  page_number integer,
  snippet text,
  rank real
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH parsed AS (
    SELECT pg_catalog.websearch_to_tsquery('english'::regconfig, coalesce(pg_catalog.btrim(query_text), '')) AS tsq
  )
  SELECT
    dc.id AS chunk_id,
    dc.document_id,
    d.filename,
    dc.chunk_index,
    dc.page_number,
    pg_catalog.ts_headline(
      'english'::regconfig,
      dc.content,
      parsed.tsq,
      'MaxWords=60, MinWords=15, MaxFragments=1, StartSel="", StopSel=""'
    ) AS snippet,
    pg_catalog.ts_rank_cd(dc.search_vector, parsed.tsq) AS rank
  FROM public.document_chunks dc
  INNER JOIN public.documents d ON d.id = dc.document_id
  CROSS JOIN parsed
  WHERE
    d.user_id = auth.uid()
    AND dc.user_id = auth.uid()
    AND (target_document_ids IS NULL OR dc.document_id = ANY(target_document_ids))
    AND parsed.tsq <> ''::pg_catalog.tsquery
    AND dc.search_vector @@ parsed.tsq
  ORDER BY rank DESC, dc.chunk_index ASC
  LIMIT least(greatest(match_limit, 1), 12);
$$;

REVOKE ALL ON FUNCTION public.search_user_document_chunks(text, uuid[], integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.search_user_document_chunks(text, uuid[], integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.search_user_document_chunks(text, uuid[], integer) TO authenticated;
