/* Configuración de conexión con Supabase.
   Copia estos dos valores desde Supabase → Project Settings → API:
   - Project URL
   - anon public key (clave "anon" / "publishable")
   Esta clave es pública por diseño: tus datos los protege el inicio de
   sesión y las reglas de seguridad (RLS) de supabase/schema.sql.
   NUNCA pongas aquí la clave "service_role" ni la contraseña de la base de datos. */
window.MCF_CONFIG = {
  supabaseUrl: 'https://nghhgsppcgptvsuawuoy.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5naGhnc3BwY2dwdHZzdWF3dW95Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczNTI4NDEsImV4cCI6MjExMjkyODg0MX0.Q4mXRBfkhOfGL0F8otC3UamEzhKQXSpD1c8V_jwaBgs'
};
