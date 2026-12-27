create or replace function public.match_pdf_chunks(
  p_document_id uuid,
  p_query_embedding extensions.vector(768),
  p_match_count integer default 5
)
returns table (
  chunk_id bigint,
  chunk_index integer,
  page_number integer,
  content text,
  similarity double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  with candidates as materialized (
    select
      chunks.id as chunk_id,
      chunks.chunk_index,
      chunks.page_number,
      chunks.content,
      chunks.embedding OPERATOR(extensions.<=>) p_query_embedding as distance
    from public.pdf_chunks as chunks
    join public.pdf_documents as documents
      on documents.id = chunks.document_id
    where chunks.document_id = p_document_id
      and documents.status = 'completed'
  )
  select
    candidates.chunk_id,
    candidates.chunk_index,
    candidates.page_number,
    candidates.content,
    1 - candidates.distance as similarity
  from candidates
  order by candidates.distance
  limit greatest(1, least(coalesce(p_match_count, 5), 10));
$$;

revoke all on function public.match_pdf_chunks(uuid, extensions.vector, integer)
  from public, anon, authenticated;
grant execute on function public.match_pdf_chunks(uuid, extensions.vector, integer)
  to service_role;
