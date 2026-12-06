-- Only EXAM private bucket. Preserve existing allowed types and size limit.
update storage.buckets
set allowed_mime_types = array(select distinct unnest(allowed_mime_types || array[
 'text/plain','application/x-tex','text/x-tex','text/csv',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel'
]::text[]))
where id='exam-files' and public=false and allowed_mime_types is not null;
