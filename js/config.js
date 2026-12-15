/* Configuración de conexión con Supabase.
   Copia estos dos valores desde Supabase → Project Settings → API:
   - Project URL
   - anon public key (clave "anon" / "publishable")
   Esta clave es pública por diseño: tus datos los protege el inicio de
   sesión y las reglas de seguridad (RLS) de supabase/schema.sql.
   NUNCA pongas aquí la clave "service_role" ni la contraseña de la base de datos. */
window.MCF_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: ''
};
