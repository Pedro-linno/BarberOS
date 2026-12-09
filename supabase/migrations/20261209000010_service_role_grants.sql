-- O papel service_role (usado só no servidor, pela Edge Function de push) precisa de acesso às tabelas.
-- Ele ignora RLS por definição e nunca é exposto ao navegador.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Funções internas do envio: nunca chamáveis pela API pública.
revoke execute on function public._jobs_kick() from public, anon, authenticated;
revoke execute on function public._kick_sender() from public, anon, authenticated;
