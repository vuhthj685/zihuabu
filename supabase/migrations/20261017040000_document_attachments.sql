-- PDF, Word and Excel attachments belong to the document that holds them.
-- Use the existing 10 MB bucket so quotas and deletion still cover them.
update storage.buckets
set allowed_mime_types = allowed_mime_types || array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]
where id = 'media-images';

create or replace function private.media_document(p_bucket_id text, p_name text)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  v_extensions text;
  v_document_id uuid;
begin
  v_extensions := case p_bucket_id
    when 'media-images' then 'png|jpg|webp|gif|avif|pdf|docx|xlsx'
    when 'media-videos' then 'mp4|webm|mov'
  end;
  if v_extensions is null
     or p_name !~ format('^%1$s/%1$s/%1$s/%1$s\.(%2$s)$', v_uuid, v_extensions) then
    return null;
  end if;

  select d.id into v_document_id
  from public.documents d
  where d.id = split_part(p_name, '/', 3)::uuid
    and d.org_id = split_part(p_name, '/', 1)::uuid
    and d.project_id = split_part(p_name, '/', 2)::uuid;
  return v_document_id;
end;
$$;
