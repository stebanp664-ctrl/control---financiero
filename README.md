# Mi Control Financiero

Aplicación web de contabilidad personal para registrar **ingresos y egresos** en pesos colombianos (COP), ver el **balance** al instante y sacar **informes**. Funciona en computador y celular, y se puede instalar como ícono en la pantalla de inicio.

- **Frontend:** HTML, CSS y JavaScript sin frameworks ni compilación, publicado con GitHub Pages.
- **Datos:** [Supabase](https://supabase.com) (PostgreSQL), con inicio de sesión y Row Level Security.
- **Sin datos en el repositorio:** el código no trae movimientos de ejemplo, y tus registros viven solo en tu base de datos de Supabase.

## Funciones

| Sección | Qué hace |
|---|---|
| **Panel** | Balance disponible (ingresos − egresos), total de ingresos y de egresos, resumen del mes con gráfica por día, últimos movimientos y gastos por categoría. |
| **Registrar** | Ingreso o egreso con fecha, descripción, categoría, cantidad y método de pago (efectivo, Nequi, Daviplata, transferencia, tarjetas…). |
| **Historial** | Todos los movimientos, con búsqueda por texto, rango de fechas, tipo y categoría. Permite corregir y eliminar (con opción de deshacer). |
| **Pagos y fiados** | Dos listas con alarma: **lo que debo pagar** (fecha, hora, anticipación y repetición mensual; al pagarlo se registra como egreso) y **me deben (fiados)**: persona, qué se le fió, valor, día en que paga, abonos parciales hasta saldar la deuda (cada abono puede registrarse como ingreso) y botón para recordarle por WhatsApp. Ambas muestran vencidos y próximos, avisan con alarma y se pueden agregar al calendario del celular. |
| **Estadísticas** | Total anual, gráfica mensual de ingresos y gastos, balance mensual y balance diario con saldo acumulado. |
| **Configuración** | Moneda COP, sesión privada (cerrar sesión) y exportación de informes en **Excel** con gráficas, o en CSV (todo, por año o por mes). |

## Estructura del proyecto

```
control---financiero/
├── index.html              # Estructura de la app
├── css/styles.css          # Estilos (modo claro y oscuro)
├── js/
│   ├── config.js           # URL y clave pública de Supabase (lo único que se configura)
│   ├── offline.js          # Copia local de los datos y cola de cambios para usarla sin internet
│   ├── app.js              # Lógica: sesión, registros, historial, estadísticas, exportación
│   ├── pagos.js            # Pagos por hacer y fiados por cobrar, con alarmas
│   ├── informe-excel.js    # Genera el informe .xlsx con formato, fórmulas y gráficas
│   └── vendor/             # Librerías incluidas para funcionar sin internet: supabase-js 2.45.4 y JSZip 3.10.1 (MIT)
├── sw.js                   # Service worker: guarda la app para abrirla sin internet y muestra las alarmas
├── supabase/schema.sql     # Tablas "movimientos" y "recordatorios" + reglas de seguridad (RLS)
├── assets/                 # Íconos de la app
├── manifest.webmanifest    # Permite instalarla en el celular
├── .nojekyll               # GitHub Pages sirve los archivos tal cual
└── .gitignore              # Evita subir secretos y exportaciones con datos
```

## Puesta en marcha

### 1. Base de datos en Supabase

1. Abre tu proyecto en Supabase y entra a **SQL Editor → New query**.
2. Pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**.
3. Ve a **Authentication → URL Configuration** y en **Site URL** pon la dirección de GitHub Pages (paso 3), por ejemplo `https://stebanp664-ctrl.github.io/control---financiero/`. Agrégala también en **Redirect URLs**. Así funcionan los correos de confirmación y de "olvidé mi contraseña".

### 2. Conectar la app

En Supabase ve a **Project Settings → API** y copia los dos valores en [`js/config.js`](js/config.js):

```js
window.MCF_CONFIG = {
  supabaseUrl: 'https://xxxxxxxx.supabase.co',
  supabaseAnonKey: 'eyJhbGciOi...'   // clave "anon public"
};
```

La clave **anon** es pública por diseño y puede ir en el repositorio: quien la tenga no puede leer nada sin iniciar sesión, y las reglas RLS solo le entregan a cada usuario sus propios registros.

> ⚠️ Nunca pongas en el código la clave **service_role** ni la contraseña de la base de datos.

### 3. Publicar con GitHub Pages

1. En el repositorio, entra a **Settings → Pages**.
2. En **Source** elige **Deploy from a branch**, rama `main`, carpeta `/ (root)`, y guarda.
3. En uno o dos minutos la app queda en `https://stebanp664-ctrl.github.io/control---financiero/`.

### 4. Registro abierto

Cualquier persona con el enlace puede crear su propia cuenta desde **Crear mi cuenta**, sin que tengas que agregarla. Cada usuario ve únicamente sus propios movimientos (lo garantizan las reglas RLS).

Recomendado: en Supabase → **Authentication → Sign In / Providers → Email**, apaga **Confirm email**. El correo integrado de Supabase envía muy pocos mensajes por hora y solo a miembros de tu equipo, así que a los usuarios nuevos no les llegaría la confirmación. Con la confirmación apagada, entran apenas crean su cuenta.

Si más adelante muchas personas usan la app, configura un SMTP propio (por ejemplo Brevo o Resend) en **Authentication → Emails → SMTP Settings** para que lleguen los correos de confirmación y de "olvidé mi contraseña" a cualquier usuario.

## Con y sin internet

La app guarda tus datos en la nube (Supabase) **y** una copia en el dispositivo:

- **Con internet:** cada cambio se sube al instante y se descarga lo que hayas hecho desde otros dispositivos.
- **Sin internet:** la app abre igual (si ya habías entrado antes en ese dispositivo) y puedes registrar, corregir y eliminar movimientos, pagos y fiados, y exportar el Excel. Los cambios quedan guardados en el dispositivo y arriba aparece *«Sin internet · N cambios guardados en este dispositivo»*.
- **Al volver la conexión:** los cambios pendientes se suben solos y el aviso cambia a *«Sincronizado»*. También puedes usar **Configuración → Sincronizar ahora**.
- No se puede cerrar sesión mientras haya cambios sin subir, para no perderlos.
- Si editas el mismo registro en dos dispositivos sin conexión, queda la última versión que se suba.

## Alarmas de pagos y fiados

- **Con la app abierta:** cuando llega la hora de la alarma suena un aviso y aparece un mensaje. Si activas las alarmas del dispositivo (en *Pagos → Cómo funcionan las alarmas*), también llega como notificación.
- **Con la app cerrada:** un sitio web no puede sonar una alarma por sí solo cuando está cerrado. Para eso, cada pago tiene **Agregar al calendario** (archivo .ics con su alarma, sirve para iPhone, Android y Outlook) y **Google Calendar**. El calendario del celular se encarga de sonar a tiempo.
- En iPhone, las notificaciones web solo funcionan si la app está instalada en la pantalla de inicio (iOS 16.4 o superior).

## Informe en Excel

Desde **Configuración → Exportar informes → Descargar Excel** se genera un `.xlsx` con tres hojas:

- **Resumen:** totales de ingresos, egresos y balance, tabla por mes y gráfica de columnas de ingresos contra egresos.
- **Categorías:** tablas de egresos e ingresos por categoría (total, % y número de movimientos), cada una con su gráfica de barras.
- **Movimientos:** el detalle con fecha, tipo, descripción, categoría, método de pago, ingreso, egreso y saldo acumulado; encabezado fijo, filtros y totales que respetan el filtro.

Los totales son fórmulas de Excel, así que se recalculan si corriges un valor en el archivo.

## Usarla en el celular

Abre la dirección de GitHub Pages en el celular e inicia sesión. Luego:
- **Android (Chrome):** menú ⋮ → *Agregar a pantalla principal*.
- **iPhone (Safari):** Compartir → *Agregar a inicio*.

La sesión queda guardada en ese dispositivo y los datos son los mismos que en el computador.

## Privacidad y respaldo

- Los movimientos solo existen en tu proyecto de Supabase, nunca en este repositorio. El `.gitignore` bloquea los `.csv` exportados y los archivos `.env`.
- Exporta un CSV de vez en cuando desde **Configuración → Exportar informes** como copia de respaldo.
- En el plan gratuito, Supabase pausa los proyectos con muy poca actividad durante una semana. Usarla al menos una vez por semana lo evita. Si se pausa, los datos no se pierden: se reactiva desde el panel de Supabase con **Resume project**.

## Desarrollo local

No necesita instalación. Sirve la carpeta con cualquier servidor estático, por ejemplo:

```bash
python -m http.server 8080
# abre http://localhost:8080
```

Si vas a probar el inicio de sesión en local, agrega `http://localhost:8080` a las **Redirect URLs** de Supabase.
