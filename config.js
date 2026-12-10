/* Configuração pública do app (nunca coloque chaves secretas aqui).
 * A chave anon é pública por design: a proteção dos dados vem das regras de acesso (RLS) no banco.
 * O modo servidor só liga nos endereços listados em remoteHosts; no preview (artefato) o app roda em modo local. */
window.BARBEROS_CONFIG = window.BARBEROS_CONFIG || {
  supabaseUrl: 'https://yaumdvixwgygvcnaqpgm.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlhdW1kdml4d2d5Z3ZjbmFxcGdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4NDE3MzEsImV4cCI6MjExMjQxNzczMX0.YsFxJ11Ue08z8nbI3JK8K77mlSRYt2KUBfJzTMtBR8Q',
  remoteHosts: ['vercel.app'],   // adicione aqui o seu domínio próprio quando tiver (ex.: 'agendcort.com.br')
  vapidPublicKey: '',
  publicBaseUrl: 'https://agendcort.vercel.app'   // endereço oficial: usado nos links que o barbeiro compartilha
};
