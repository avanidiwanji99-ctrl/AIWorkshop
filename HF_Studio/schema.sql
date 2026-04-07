-- create the schema
create table public.chat_messages (
    id uuid default gen_random_uuid() primary key,
    session_id text not null,
    role text not null, -- 'user' or 'assistant'
    content text not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- set up row level security (RLS)
alter table public.chat_messages enable row level security;

-- create policy to allow anonymous inserts since we are using the anon key
create policy "Allow anonymous inserts" on public.chat_messages for insert to anon with check (true);

-- (optional) allow anonymous reads if you want to load data back
create policy "Allow anonymous reads" on public.chat_messages for select to anon using (true);
