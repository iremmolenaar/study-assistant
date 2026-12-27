create extension if not exists vector with schema extensions;

create table public.pdf_documents (
  id uuid primary key default gen_random_uuid(),
  content_sha256 text not null unique
    check (content_sha256 ~ '^[a-f0-9]{64}$'),
  original_filename text not null,
  storage_path text not null unique,
  page_count integer not null check (page_count > 0),
  raw_text text not null,
  status text not null default 'processing'
    check (status in ('processing', 'completed', 'failed')),
  embedding_model text not null default 'gemini-embedding-2',
  embedding_dimensions integer not null default 768
    check (embedding_dimensions = 768),
  expected_chunk_count integer not null default 0 check (expected_chunk_count >= 0),
  last_error text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.pdf_chunks (
  id bigint generated always as identity primary key,
  document_id uuid not null
    references public.pdf_documents(id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  page_number integer not null check (page_number > 0),
  content text not null,
  embedding extensions.vector(768) not null,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create index pdf_chunks_document_page_idx
  on public.pdf_chunks (document_id, page_number, chunk_index);

create index pdf_chunks_embedding_hnsw_idx
  on public.pdf_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

alter table public.pdf_documents enable row level security;
alter table public.pdf_chunks enable row level security;

revoke all on public.pdf_documents from anon, authenticated;
revoke all on public.pdf_chunks from anon, authenticated;
grant select, insert, update, delete on public.pdf_documents to service_role;
grant select, insert, update, delete on public.pdf_chunks to service_role;

create or replace function public.claim_pdf_document(
  p_content_sha256 text,
  p_original_filename text,
  p_storage_path text,
  p_page_count integer,
  p_raw_text text,
  p_expected_chunk_count integer
)
returns table (document_id uuid, status text, claimed boolean)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return query
    insert into public.pdf_documents as current_doc (
      content_sha256,
      original_filename,
      storage_path,
      page_count,
      raw_text,
      status,
      expected_chunk_count,
      last_error,
      updated_at
    ) values (
      p_content_sha256,
      p_original_filename,
      p_storage_path,
      p_page_count,
      p_raw_text,
      'processing',
      p_expected_chunk_count,
      null,
      now()
    )
    on conflict (content_sha256) do update set
      original_filename = excluded.original_filename,
      storage_path = excluded.storage_path,
      page_count = excluded.page_count,
      raw_text = excluded.raw_text,
      status = 'processing',
      expected_chunk_count = excluded.expected_chunk_count,
      last_error = null,
      updated_at = now()
    where current_doc.status = 'failed'
       or (current_doc.status = 'processing' and current_doc.updated_at < now() - interval '5 minutes')
    returning current_doc.id, current_doc.status, true;

  if found then
    return;
  end if;

  return query
    select doc.id, doc.status, false
    from public.pdf_documents as doc
    where doc.content_sha256 = p_content_sha256;
end;
$$;

revoke all on function public.claim_pdf_document(text, text, text, integer, text, integer)
  from public, anon, authenticated;
grant execute on function public.claim_pdf_document(text, text, text, integer, text, integer)
  to service_role;
