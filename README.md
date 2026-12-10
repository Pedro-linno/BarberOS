# AgendCort

Endereço oficial: https://agendcort.vercel.app

App web instalável (PWA) de agendamento para barbeiros e barbearias: painel, agenda em tempo real, catálogo de serviços, perfil público com link exclusivo, agendamento do cliente sem conta, clientes, financeiro e notificações.

## Estado atual (o que está pronto e o que falta)

| Área | Status |
|---|---|
| Interface completa (landing, login/cadastro, onboarding, painel, agenda dia/semana/mês, serviços, clientes, financeiro, notificações, ajustes, perfil público, fluxo do cliente, comprovante, gerenciar reserva, privacidade, 404) | Pronta, funcionando |
| Regras de negócio (`core.js`): slots por duração, intervalos, folgas, feriados, antecedência, buffer, conflito, políticas, faturamento | Pronta, com 13 testes |
| Banco Supabase (`supabase/migrations`, 8 migrações aplicadas no projeto BarberOS em São Paulo): tabelas, índices, constraints, RLS, `EXCLUDE` contra sobreposição, RPCs de reserva/cancelamento/reagendamento, finanças, fila de notificações | Pronto, 9 testes rodando em Postgres real (PGlite) |
| Persistência hoje | **Modo local** (`store.js` → localStorage + BroadcastChannel entre abas). Funciona só neste navegador. |
| Conectar a UI ao Supabase | **Pendente**: escrever `SupabaseAdapter` com a mesma interface do `Store` (cada método já tem a chamada equivalente comentada) |
| Recuperação de senha por e-mail | **Pendente**: depende do Supabase Auth. A tela avisa que não enviou nada; não simula sucesso. |
| Web Push | **Ativo no servidor.** Edge Function `send-notifications` (v2) + `pg_cron` a cada minuto + disparo imediato por trigger; chaves VAPID geradas no próprio servidor. No aparelho, funciona no site publicado (HTTPS). |
| Upload | Compressão e validação no navegador (WebP, máx. 10 MB). **Pendente**: trocar data URL pelo upload no bucket `media/<shop_id>/...` |
| Convite de profissional com conta própria | **Pendente** (Supabase Auth `inviteUserByEmail`). Hoje o dono gerencia a agenda dos profissionais. |
| Anti-abuso na reserva pública | **Recomendado** antes de produção: Cloudflare Turnstile/hCaptcha + rate limit na RPC `book_appointment`. |

## Login de teste

No modo local existe uma conta de teste criada automaticamente: **usuário `pedrolino`, senha `12345`** (com dados fictícios, marcada como "Conta de teste"). Ela está definida em `store.js` (`TEST`) e **deve ser removida antes de produção**. Contas reais continuam exigindo e-mail válido e senha de 8+ caracteres.

## Rodar localmente

```bash
npx serve .            # ou: python3 -m http.server
# abra http://localhost:3000
```

"Explorar demonstração" cria uma conta marcada como demonstração, com dados fictícios. Contas reais começam vazias.

## Testes
- `tests/core.test.js` — regras de agenda, políticas, faturamento (pela data do pagamento), formatos BR.
- `tests/db.test.mjs` — as 8 migrações num Postgres real (PGlite): RLS, reserva atômica, página pausada, LGPD.
- `tests/e2e/` — roteiros Playwright: `remote_flow.py` usa um Supabase simulado (`supabase-mock.js`) para testar a camada `remote.js` ponta a ponta sem rede.

```bash
npm i
node --test tests/core.test.js     # regras: conflitos, políticas, faturamento, isolamento, fuso
node --test tests/db.test.mjs      # migração real em Postgres (PGlite): RLS, reserva atômica, cancelamentos, finanças
```

## Configurar o Supabase

1. Crie o projeto em supabase.com (região São Paulo, `sa-east-1`).
2. Aplique as migrações em ordem:
   ```bash
   supabase link --project-ref <REF>
   supabase db push      # aplica supabase/migrations/*
   ```
   `20261209000009_push.sql` ativa `pg_cron` e `pg_net`, cria o segredo interno do agendador e o job de envio. Nada para configurar à mão.
3. Auth → URL Configuration: Site URL = seu domínio; adicione `https://seu-dominio/#recuperar` em Redirect URLs.
4. Preencha `config.js` com `supabaseUrl` e `supabaseAnonKey` (públicas; a proteção vem do RLS).
5. Realtime: a migração já adiciona `appointments`, `notifications` e `availability_versions` à publicação `supabase_realtime`.
   - Painel do barbeiro: escuta `appointments` filtrado por `shop_id` (RLS garante isolamento).
   - Página pública: escuta só `availability_versions` (sem dados pessoais) e rebusca `get_available_slots`.

## Web Push

Já funciona sem configuração manual:

1. `supabase functions deploy send-notifications --no-verify-jwt` (a função valida o cabeçalho `x-cron-secret`).
2. Na primeira execução a função gera o par VAPID e guarda em `public.app_secrets` (RLS sem políticas, sem acesso pela API pública). O app lê só a chave pública via `rpc('get_vapid_public_key')`.
3. Barbeiro: Notificações → **Ativar alertas neste aparelho** (inscreve e manda um teste). Cliente: marca "Quero lembretes" ao reservar.
4. Envios: novo agendamento, cancelamento, reagendamento, aviso 15 min antes (barbeiro); confirmação e lembretes 24h/1h (cliente, só com consentimento).

Opcional: `supabase secrets set VAPID_SUBJECT=mailto:voce@dominio.com.br`. No iPhone, o push só funciona com o app adicionado à Tela de Início (iOS 16.4+).

## Arquitetura

```
index.html        shell, fontes, ordem dos scripts
app.css           design system (tokens escuro/claro, componentes)
config.js         configuração pública
core.js           regras puras (mesmas do SQL) — testadas
store.js          camada de dados (LocalAdapter; trocar por SupabaseAdapter)
ui.js             componentes reutilizáveis (Sheet, Field, DateStrip, gráficos SVG, toasts)
screens.js        painel, agenda, serviços, clientes, financeiro, notificações
settings.js       ajustes: perfil público, horários, políticas, equipe, aparência, conta
public.js         landing, auth, onboarding, perfil público, agendamento, gerenciar reserva
main.js           rotas por hash, tema, shell, modais
sw.js, manifest   PWA
supabase/         migrações SQL e Edge Function de push
tests/            testes de regras e de banco
```

Datas são salvas em UTC e exibidas no fuso da barbearia (padrão `America/Sao_Paulo`). Valores em centavos (BRL). Telefones em E.164 (`+55…`).
