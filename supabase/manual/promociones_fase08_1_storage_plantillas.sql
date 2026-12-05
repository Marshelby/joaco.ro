-- Ejecutar manualmente en el proyecto gxmkrerhuuzeeupjliap.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'plantillas-promociones', 'plantillas-promociones', false, 8388608,
  array['image/webp', 'image/png', 'image/jpeg']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists plantillas_promociones_lectura_admin on storage.objects;
create policy plantillas_promociones_lectura_admin on storage.objects
  for select to authenticated
  using (bucket_id = 'plantillas-promociones' and (select public.es_admin()));

-- Las políticas restrictivas aíslan el bucket de permisos permisivos de Storage.
drop policy if exists plantillas_promociones_lectura_autenticada on storage.objects;
create policy plantillas_promociones_lectura_autenticada on storage.objects
  as restrictive for select to authenticated
  using (bucket_id <> 'plantillas-promociones' or (select public.es_admin()));

drop policy if exists plantillas_promociones_lectura_anonima on storage.objects;
create policy plantillas_promociones_lectura_anonima on storage.objects
  as restrictive for select to anon
  using (bucket_id <> 'plantillas-promociones');

-- La carga y el mantenimiento se hacen con los permisos del dashboard.
drop policy if exists plantillas_promociones_insercion on storage.objects;
create policy plantillas_promociones_insercion on storage.objects
  as restrictive for insert to anon, authenticated
  with check (bucket_id <> 'plantillas-promociones');

drop policy if exists plantillas_promociones_actualizacion on storage.objects;
create policy plantillas_promociones_actualizacion on storage.objects
  as restrictive for update to anon, authenticated
  using (bucket_id <> 'plantillas-promociones')
  with check (bucket_id <> 'plantillas-promociones');

drop policy if exists plantillas_promociones_eliminacion on storage.objects;
create policy plantillas_promociones_eliminacion on storage.objects
  as restrictive for delete to anon, authenticated
  using (bucket_id <> 'plantillas-promociones');

commit;
