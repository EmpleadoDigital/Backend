# Empleado Digital - Backend

API REST, WebSockets (Socket.IO) y tareas programadas de la plataforma SaaS multi-tenant **Empleado Digital para Microempresas**, construida con **NestJS v12 (ESM)** y **Prisma ORM** sobre PostgreSQL en Supabase.

---

## 1. Requisitos previos

- **Node.js** `>= 22.12` (recomendado Node 22 o 24 LTS) y **npm**
- **Git**
- **Cloudflare Tunnel (`cloudflared`)** solo si vas a probar webhooks reales en tu maquina local (PayPal, Meta WhatsApp, Google Calendar Push)

> Nota en Windows PowerShell: si tienes restriccion de `ExecutionPolicy` para scripts `.ps1`, ejecuta `npm.cmd` y `npx.cmd` en lugar de `npm` o `npx`.

---

## 2. Clonar e instalar el proyecto (rama `develop`)

1. Clonar directamente la rama `develop`:

```bash
git clone -b develop https://github.com/EmpleadoDigital/Backend.git empleado-digital-backend
cd empleado-digital-backend
```

2. Instalar dependencias:

```bash
npm install
```

3. Crear tu archivo `.env` local a partir de `.env.example` (nunca subas `.env` a Git):

```bash
cp .env.example .env
```

En Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

---

## 3. Configuracion paso a paso de variables (`.env`)

### A. Secretos locales JWT y cifrado AES-256-GCM

Genera 4 cadenas aleatorias criptograficamente seguras (32 bytes = 64 caracteres hex) ejecutando este comando:

```bash
node -e "const c=require('crypto'); console.log('JWT_ACCESS_SECRET='+c.randomBytes(32).toString('hex')); console.log('JWT_REFRESH_SECRET='+c.randomBytes(32).toString('hex')); console.log('JWT_2FA_TEMP_SECRET='+c.randomBytes(32).toString('hex')); console.log('ENCRYPTION_KEY='+c.randomBytes(32).toString('hex')); console.log('META_VERIFY_TOKEN=ed_wa_verify_'+c.randomBytes(16).toString('hex'));"
```

Pega cada valor generado en tu `.env`.

### B. Base de datos PostgreSQL en Supabase (Prisma ORM)

Este proyecto usa **unicamemente la base de datos PostgreSQL** de Supabase (la autenticacion es 100% local con Argon2id y TOTP).

1. En el dashboard de Supabase ve a **Connect -> Connection string**.
2. Configura:
   - `DATABASE_URL`: URI del **Transaction pooler** (puerto `6543`, con `?pgbouncer=true`).
   - `DIRECT_URL`: URI del **Session pooler** o conexion directa (puerto `5432`, usada por `prisma migrate`).
   - Si tu contrasena tiene caracteres especiales (`#`, `,`, `&`, `@`, etc.), codificalos en URL (`%23`, `%2C`, `%26`, etc.).

### C. Almacenamiento de archivos (Local o Supabase Storage privado)

- **Modo desarrollo rapido (`STORAGE_DRIVER=local`):** guarda imagenes en `./uploads` sin configuracion adicional.
- **Modo bucket privado en Supabase (`STORAGE_DRIVER=supabase`):**
  1. En Supabase -> **Storage -> New bucket**, crea un bucket llamado `private-assets` con **Public bucket desactivado** (privado) y sin politicas publicas para `anon`.
  2. En **Project Settings -> Data API / API Keys**, toma la URL base (`https://<PROJECT_REF>.supabase.co`, sin `/rest/v1/`) y la clave secreta `service_role`.
  3. Configura en `.env`:
     ```env
     STORAGE_DRIVER=supabase
     SUPABASE_URL=https://<PROJECT_REF>.supabase.co
     SUPABASE_SERVICE_ROLE_KEY=<TU_SERVICE_ROLE_KEY>
     SUPABASE_STORAGE_BUCKET=private-assets
     SUPABASE_SIGNED_URL_TTL_SEC=604800
     ```
  4. El backend firma automaticamente URLs temporales (`createSignedUrl`) al subir imagenes y expone `GET /api/storage/signed-url?path=...` autenticado por tenant.

### D. Tunel HTTPS local con `cloudflared` (Webhooks reales)

Los webhooks externos de PayPal, Meta WhatsApp y Google Calendar Push necesitan una URL `https://` que apunte a tu `localhost`.

1. Instalar `cloudflared` una sola vez en Windows:
   ```powershell
   winget install --id Cloudflare.cloudflared
   ```
   *(Cierra y vuelve a abrir la terminal tras instalar.)*
2. Cada vez que vayas a recibir webhooks reales en local, abre una terminal aparte y levanta el tunel al puerto de `PORT` (`3000` por defecto):
   ```powershell
   cloudflared tunnel --url http://localhost:3000
   ```
3. Copia la URL temporal que imprime (por ejemplo `https://xxxxx.trycloudflare.com`, sin `/` al final) y colocala en `.env`:
   ```env
   PUBLIC_TUNNEL_URL=https://xxxxx.trycloudflare.com
   ```
4. **Trabajo en equipo:** cada desarrollador que pruebe webhooks locales debe levantar su propio tunel en su PC. Quien no este probando webhooks puede dejar `PUBLIC_TUNNEL_URL` vacio y usar toda la API REST normalmente en `http://localhost:3000`.
5. **Al reiniciar `cloudflared`:** la URL temporal cambia; solo edita la URL del webhook ya creado en PayPal y Meta (asi mantienes el mismo `PAYPAL_WEBHOOK_ID`).

### E. PayPal Sandbox (`PAYPAL_*`)

1. Entra a https://developer.paypal.com/ -> **Dashboard -> Apps & Credentials** en modo **Sandbox**.
2. Crea o abre una App de tipo `Merchant` y copia **Client ID** y **Secret key** a `PAYPAL_CLIENT_ID` y `PAYPAL_CLIENT_SECRET` en `.env` (con `PAYPAL_MODE=sandbox`).
3. En la misma App, ve a **Webhooks -> Add Webhook**:
   - URL: `<PUBLIC_TUNNEL_URL>/api/webhooks/paypal`
   - Eventos recomendados: `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.REFUNDED`, `BILLING.SUBSCRIPTION.ACTIVATED`, `BILLING.SUBSCRIPTION.CANCELLED`, `BILLING.SUBSCRIPTION.SUSPENDED`, `BILLING.SUBSCRIPTION.PAYMENT.FAILED`.
4. Copia el **Webhook ID** de la tabla a `PAYPAL_WEBHOOK_ID` en `.env`.

### F. Meta WhatsApp Cloud API (`META_*`)

1. Entra a https://developers.facebook.com/ -> **Mis Apps -> Crear app** -> tipo **Negocios**.
2. En **Configuracion de la app -> Basica**, copia **Clave secreta de la app** a `META_APP_SECRET` en `.env`.
3. Agrega el producto **WhatsApp**. Si Meta pide un **Portafolio Comercial** y tu cuenta aun no tiene activos:
   - Crea una Pagina de Facebook basica desde https://www.facebook.com/pages/create.
   - Abre https://business.facebook.com/, crea tu portafolio comercial y selecciona tu Pagina.
   - Regresa a tu App -> **WhatsApp -> Paso 1. Pruebalo** para obtener el numero de prueba, `Phone Number ID`, `WABA ID` y token temporal de 24h, y autoriza tu telefono en **Para (To)**.
4. El webhook de Meta (`<PUBLIC_TUNNEL_URL>/api/webhooks/whatsapp` usando el `META_VERIFY_TOKEN` de `.env`) se verifica cuando el servidor y el tunel esten encendidos.

### G. Google Cloud (Maps Platform y Google Calendar OAuth2)

1. En https://console.cloud.google.com/ crea o selecciona tu proyecto:
   - Habilita **Places API**, **Geocoding API** y **Google Calendar API**.
   - Crea una clave de API restringida a Maps/Places/Geocoding -> `GOOGLE_MAPS_API_KEY`.
   - En **Google Auth Platform -> Clientes**, crea un cliente **OAuth 2.0 Web** con URI de redireccion autorizada:
     `http://localhost:3000/api/integrations/google-calendar/callback`
     y copia `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` a `.env`.

### H. Google Gemini API (Nivel Gratuito)

1. Si tu proyecto por defecto tiene facturacion prepago en `$0`, devolvera error `402`. Para usar **Nivel Gratuito (Free Tier)**:
   - Crea un proyecto limpio en Google Cloud (https://console.cloud.google.com/projectcreate).
   - En **Facturacion -> Tus proyectos**, si se vinculo facturacion automaticamente, selecciona **Inhabilitar facturacion** solo para ese proyecto de Gemini.
   - Entra a https://aistudio.google.com/api-keys -> **Importar proyectos** -> importa ese proyecto -> **Crear clave de API** verificando que aparezca como **Nivel gratuito**.
   - Configura `GEMINI_API_KEY` y `GEMINI_MODEL=gemini-3.1-flash-lite` en `.env`.

---

## 4. Base de datos (Prisma) y arranque local

1. Generar el cliente Prisma, aplicar migraciones y ejecutar el seed inicial (planes `FREE`, `BASIC`, `PRO` y cuentas demo):

```bash
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
```

*(Nota: si la base de datos compartida en Supabase ya tiene las tablas migradas y el seed cargado, `prisma:migrate` validara el estado sin errores y `prisma:seed` es idempotente.)*

2. Arrancar el backend en modo desarrollo:

```bash
npm run start:dev
```

3. Verificar en el navegador:
   - Healthcheck: `http://localhost:3000/api/health`
   - Documentacion Swagger OpenAPI: `http://localhost:3000/api/docs`

### Cuentas semilla locales (Seed)

- `SUPER_ADMIN`: `admin@empleadodigital.local` / `Admin123456!`
- `OWNER` Barberia (Plan Pro): `barberia@empleadodigital.local` / `Demo123456!`
- `OWNER` Consultorio (Plan Basico): `consultorio@empleadodigital.local` / `Demo123456!`
- `OWNER` Restaurante (Plan Gratis): `restaurante@empleadodigital.local` / `Demo123456!`

---

## 5. Arquitectura modular implementada

```text
postman/                # Suite automatizada end-to-end (302 solicitudes / Newman + cleanup)
prisma/
  migrations/           # Migraciones SQL versionadas
  schema.prisma         # 24 modelos multi-tenant y 18 enums
  seed.ts               # Seed idempotente (planes + 3 giros demo)
src/
  core/
    config/             # Esquema Zod (.env) y AppConfigService
    decorators/         # @Public, @Roles, @CurrentUser
    filters/            # GlobalHttpExceptionFilter
    guards/             # JwtAuthGuard y RolesGuard
    interceptors/       # Contexto de ejecucion
    prisma/             # PrismaService + aislamiento por tenantId ($extends)
    realtime/           # Gateway Socket.IO autenticado por sala tenant:{id}
    security/           # EncryptionService (AES-256-GCM) y TenantGuard
    storage/            # StorageService (local / Supabase bucket privado con Signed URLs)
  modules/
    admin/              # Portal SuperAdmin SaaS (MRR, consumo, override tenants y auditoria)
    appointments/       # Citas, prevencion de empalmes, maquina de estados y huecos libres
    audit-log/          # Bitacora SecurityAuditLog
    auth/               # Registro/login Argon2id, JWT, refresh rotativo y 2FA TOTP
    copilot/            # Agente Copiloto Gemini (@google/genai), tools, chat y ejecutor de planes
    customers/          # Mini-CRM E.164, etiquetas, cuotas y timeline unificado
    discount-rules/     # Reglas de descuento con vigencia y alcance
    google-calendar/    # Sincronizacion bidireccional OAuth2 + Push Webhooks
    health/             # Estado operativo y conectividad BD
    onboarding/         # Plantillas por giro y wizard atomico
    payments/           # Adeudos, pago manual, PayPal Sandbox REST v2, checkout publico y recordatorios
    plans/              # Planes FREE/BASIC/PRO, PlanGuard, @CheckQuota, @RequiresFeature
    products/           # Catalogo de productos, margenes y alertas de stock minimo
    promotions/         # Promociones manuales, segmentacion de audiencia y envio por WhatsApp
    reports/            # Reporte operativo en 4 vistas y KPIs de validacion 30 dias
    resources/          # Recursos reservables, horarios semanales y cuentas STAFF
    sales/              # Ventas atomicas, decremento de stock, margen y resumen por periodo
    scheduler/          # Cron local @nestjs/schedule (recordatorios 24h y Google Watch)
    services/           # Catalogo de servicios (duracion, buffer, precio, anticipo)
    subscriptions/      # Suscripciones SaaS con PayPal Sandbox, webhooks y cancelacion a FREE
    tenant/             # Perfil del negocio, Google Maps Places/Geocoding, CLABE cifrada y logo
    whatsapp/           # Cliente Meta Cloud API, canal cifrado, plantillas, inbox y webhook HMAC
```

---

## 6. Comandos utiles de desarrollo y pruebas

```bash
npm run start:dev       # Servidor NestJS con recarga en vivo
npm run lint            # Linter oxlint con type-checking
npm run build           # Compilacion TypeScript en dist/
npm run test            # Pruebas unitarias (Vitest)
npm run test:e2e        # Pruebas end-to-end (Vitest + Supertest)
npm run prisma:generate # Regenerar Prisma Client tras cambios en schema.prisma
npm run prisma:migrate  # Crear o aplicar migraciones Prisma
npm run prisma:seed     # Poblar planes y tenants de demostracion
npm run prisma:studio   # Interfaz visual de Prisma Studio
npm run postman:cleanup # Limpiar tenants/archivos temporales PM-Test creados por Postman
npm run postman:build   # Regenerar coleccion y entorno en postman/
```

### Pruebas automatizadas en Postman / Newman

La guia completa esta en [postman/README.md](./postman/README.md). Flujo rapido:

1. Importa en Postman [EmpleadoDigital.postman_collection.json](./postman/EmpleadoDigital.postman_collection.json) y [EmpleadoDigital.local.postman_environment.json](./postman/EmpleadoDigital.local.postman_environment.json) y selecciona el entorno **Empleado Digital - Local**.
2. Configura **Settings -> General -> Working directory** apuntando a `empleado-digital-backend/postman` (necesario para adjuntar automaticamente `assets/test-logo.png` y `assets/not-an-image.txt`).
3. Ejecuta **Run collection** manteniendo el orden de carpetas (`00` a `99`) o correlo por CLI con `npx newman run postman/EmpleadoDigital.postman_collection.json -e postman/EmpleadoDigital.local.postman_environment.json --working-dir postman --delay-request 650 --env-var "delayMs=0"`.
4. Al terminar, ejecuta `npm run postman:cleanup` para borrar los negocios temporales `PM-Test*`.
