create table master_keys (
  id integer primary key,
  uuid text,
  name text,
  encryption_public_key blob,
  encryption_private_key_encrypted blob,
  signing_public_key blob,
  signing_private_key_encrypted blob,
  password_hash blob,
  password_hardness integer,
  password_salt blob
);
create unique index master_keys_uuid on master_keys (uuid);
create unique index master_keys_name on master_keys (name);
create unique index master_keys_password_hash on master_keys (password_hash);

create table streams (
  number integer primary key asc,
  name text unique
);
create unique index streams_name on streams (name);

create table stream_keys (
  id integer primary key asc,
  stream integer references streams (number),
  master_key integer references master_keys (id),
  encrypted_stream_key blob
);
create unique index stream_keys_stream_master_key on stream_keys (stream, master_key);

create table stream_events (
  id integer primary key asc,
  stream integer references streams (number),
  uuid text unique,
  data blob
);
create unique index stream_events_uuid on stream_events (uuid);
create index stream_events_stream on stream_events (stream);
