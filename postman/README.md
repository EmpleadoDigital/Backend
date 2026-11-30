# Suite de Pruebas Automatizadas en Postman (Empleado Digital Backend)

Esta carpeta contiene la coleccion completa de pruebas automatizadas de extremo a extremo para todos los modulos y endpoints actuales del backend (`BE-01` a `BE-24`), disenada para ejecutarse de forma secuencial y autonoma tanto en **Postman (Collection Runner)** como por linea de comandos con **Newman**.

---

## 1. Archivos incluidos

| Archivo / Carpeta | Proposito |
| --- | --- |
| `EmpleadoDigital.postman_collection.json` | Coleccion Postman v2.1 con **302 solicitudes** y **~821 aserciones (`pm.test`)** organizadas en **20 carpetas** (`00` a `99`). |
| `EmpleadoDigital.local.postman_environment.json` | Entorno preconfigurado para pruebas locales (`baseUrl = http://localhost:3000/api`) con cuentas semilla y banderas opcionales. No contiene secretos reales. |
| `assets/test-logo.png` | Imagen PNG 1x1 valida utilizada automaticamente en las pruebas positivas de subida de archivos (logos, imagenes de producto y `/storage/upload`). |
| `assets/not-an-image.txt` | Archivo de texto plano utilizado en las pruebas negativas de validacion MIME / magic bytes (`400 Bad Request`). |
| `build-collection.mjs` | Script generador en Node ESM que reconstruye los JSON y los archivos de `assets/`. |
| `cleanup.mjs` | Script de limpieza en PostgreSQL (Prisma) y Storage (Supabase o local) que elimina todos los registros de prueba con prefijo `PM-Test` y usuarios temporales `@test.local`. |

---

## 2. Configuracion inicial en Postman

### Paso 1: Levantar el servidor local y asegurarte de tener datos semilla

Desde la carpeta `empleado-digital-backend`:

```bash
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run start:dev
```

La API debe responder en `http://localhost:3000/api/health`.

### Paso 2: Importar coleccion y entorno

1. Abre **Postman** y haz clic en **Import**.
2. Arrastra o selecciona estos dos archivos:
   - `postman/EmpleadoDigital.postman_collection.json`
   - `postman/EmpleadoDigital.local.postman_environment.json`
3. En la esquina superior derecha de Postman, selecciona el entorno activo: **Empleado Digital - Local**.

### Paso 3: Configurar el Working Directory (para subida de archivos automatica)

Las pruebas `06.7`, `06.8`, `11.13`, `11.14`, `14.1`, `14.2`, `14.3` y `14.4` envian `multipart/form-data` usando rutas relativas (`assets/test-logo.png` y `assets/not-an-image.txt`).

Para que Postman las adjunte automaticamente sin pedirte elegir archivo uno por uno:

1. Ve a **Settings** (icono de engrane) -> **General**.
2. En **Working directory**, apunta a la carpeta:
   `.../empleado-digital-backend/postman`
3. Activa la opcion **Allow reading files outside working directory** si usas otra ruta base (recomendado dejar exactamente la carpeta `postman`).

### Paso 4: Secretos opcionales en el entorno (solo Current Value)

Por seguridad, `EmpleadoDigital.local.postman_environment.json` se entrega con los secretos vacios. Si deseas probar la verificacion HMAC real del webhook de WhatsApp (`18.1` y `18.6`):

1. Abre el entorno **Empleado Digital - Local** en Postman.
2. Copia desde tu `.env` local (pegando unicamente en **Current Value**, nunca en *Initial Value* ni en Git):
   - `META_VERIFY_TOKEN`
   - `META_APP_SECRET`
3. Si los dejas vacios, esas dos pruebas especificas se omiten de forma segura en lugar de fallar en falso, mientras el resto de la carpeta `18` (rechazo por firma ausente o invalida, challenge erroneo, payloads malformados) se ejecuta normalmente.

---

## 3. Como ejecutar toda la suite automaticamente

### Opcion A: Desde Postman Desktop / Web (Collection Runner)

1. Selecciona la coleccion **Empleado Digital - Pruebas automatizadas de API** en el panel izquierdo.
2. Haz clic en **Run** (o boton derecho -> **Run collection**).
3. Configuracion recomendada en el Runner:
   - **Environment:** `Empleado Digital - Local`
   - **Iterations:** `1`
   - **Delay:** `0 ms` si dejas `delayMs=700` en el entorno (el script `prerequest` de la coleccion ya espera `delayMs` ms entre peticiones para no saturar `@Throttle`), **o bien** pon `Delay = 650 ms` en el Runner y `delayMs = 0` en el entorno.
   - Mantener las solicitudes en el **orden por defecto** (no desordenar carpetas).
4. Haz clic en **Run Empleado Digital - Pruebas automatizadas de API**.

> Nota sobre el Throttler (rate limit): el backend limita por defecto a 100 peticiones por minuto de forma global y 10-20 peticiones por minuto en endpoints sensibles (`/auth/register`, `/auth/login`, `/auth/2fa/*`). La pausa de `650-700 ms` evita recibir errores `429 Too Many Requests` en una corrida continua.

### Opcion B: Desde consola con Newman (recomendado para CI o verificacion rapida)

Desde la carpeta `empleado-digital-backend`:

```bash
npx newman run postman/EmpleadoDigital.postman_collection.json \
  -e postman/EmpleadoDigital.local.postman_environment.json \
  --working-dir postman \
  --delay-request 650 \
  --env-var "delayMs=0" \
  --env-var "META_VERIFY_TOKEN=TU_VERIFY_TOKEN" \
  --env-var "META_APP_SECRET=TU_APP_SECRET"
```

---

## 4. Como funciona la automatizacion interna y el encadenamiento de datos

La coleccion esta construida como una **maquina de flujo continuo**: ninguna prueba depende de IDs escritos a mano ni modifica cuentas semilla permanentes por defecto.

### 4.1 Inicializacion limpia (`00.1`)

El `Pre-request Script` de `00.1 Inicializar corrida + Health`:
1. Genera un identificador unico `runId` (timestamp + sufijo aleatorio).
2. Construye correos unicos para esa corrida (`pm.owner.<runId>@test.local`, `pm.tenantb.<runId>@test.local`, `pm.tfa.<runId>@test.local`, `pm.lock.<runId>@test.local`, `pmstaff.<runId>@test.local`).
3. Borra todas las variables de coleccion residuales de corridas previas (`tokenOwner`, `tenantId`, `resourceId`, `serviceId`, `customerId`, `appointmentId`, `productId`, `ruleId`, `saleId`, etc.).
4. Calcula dinamicamente las fechas futuras validas para citas y reglas en la zona horaria `America/Mexico_City`:
   - `apptDate`: primer dia habil (lunes a viernes) al menos 7 dias en el futuro.
   - `apptStart`, `apptStart2`, `apptReschedule`, `apptOutside`: horarios ISO con offset `-06:00`.
   - `sundayStart`: proximo domingo (para probar rechazo por dia no laboral).
   - `ruleStartsAt`, `ruleEndsAt`, `ruleFutureStartsAt`, `ruleFutureEndsAt`, `summaryFrom`, `summaryTo`.

### 4.2 Encadenamiento automatico de variables entre peticiones

Cada solicitud exitosa guarda en `pm.collectionVariables` los tokens e IDs que necesitan los pasos posteriores:

| Variable | Donde se genera | Quien la consume |
| --- | --- | --- |
| `tokenOwner`, `refreshOwner`, `tenantId`, `ownerUserId` | `01.4` (actualizada en `01.7`, `01.13`, `01.17`) | Todo el flujo principal del Negocio A (`02` a `16`, `99`). |
| `refreshOwnerOld` | `01.13` | `01.14` (prueba de deteccion de reuso y revocacion de familia de tokens) y `01.15`. |
| `tokenB`, `tenantBId` | `01.6` | Carpeta `15` (aislamiento multi-tenant: verifica que Negocio B no ve ni altera datos de A). |
| `token2fa`, `totpSecret`, `backupCode1`, `backupCode2`, `tempToken`, `tfaRefresh` | Carpeta `03` | Flujo completo 2FA (`setup` -> `enable` -> login en 2 pasos -> respaldo -> `disable`). |
| `resourceId`, `resourceId2` | `05.5` / `07.1`, `07.4` | Carpeta `07`, `10` (agenda y huecos libres), `15`, `99`. |
| `serviceId`, `serviceId2` | `05.5` / `08.1` | Carpeta `08`, `10`, `15`. |
| `customerId`, `customerId2` | `09.1`, `09.6` | Carpeta `09`, `10` (citas y timeline), `13` (ventas vinculadas), `15`, `99`. |
| `appointmentId`, `appointmentId2` | `10.4`, `10.17` | Carpeta `10` (maquina de estados), `13` (venta ligada a cita), `15`. |
| `productId`, `productId2` | `11.1`, `11.6` | Carpeta `11`, `13` (descuento atomico de stock y resumen), `15`. |
| `ruleId`, `ruleId2`, `ruleFutureId` | `12.4`, `12.6`, `12.7` | Carpeta `12`, `13` (aplicacion de cupon en venta), `15`. |
| `saleId` | `13.10` | `13.16`, `13.20`, `15.11`. |
| `uploadedPath`, `uploadedUrl` | `14.2` | `14.5` (URL firmada), `15.20` (bloqueo cross-tenant `403`). |
| `tokenPro`, `tokenAdmin` | `17.1`, `16.x` | Pruebas de RBAC `SUPER_ADMIN` y funciones PRO (`Google Calendar`, `WhatsApp`, `STAFF`). |

### 4.3 Generador automatico de TOTP (RFC 6238) en carpeta `03`

Sin dependencias externas: el `Pre-request Script` implementa Base32 + `CryptoJS.HmacSHA1` sobre contador de 30 segundos (big-endian de 64 bits) dentro del sandbox de Postman para calcular `totpCode` justo antes de `03.6`, `03.10`, `03.13` y `03.16`. Ademas `03.5` captura los `backupCodes` generados al activar 2FA para probar login con codigo de respaldo y verificacion de codigo ya consumido (`401`).

### 4.4 Firma automatica HMAC-SHA256 (`X-Hub-Signature-256`) en carpeta `18`

En `18.6`, el `Pre-request Script` toma el cuerpo JSON exacto de la solicitud (`pm.request.body.raw`), calcula `sha256=<hmac>` usando `CryptoJS.HmacSHA256(rawBody, META_APP_SECRET)` e inyecta la cabecera `X-Hub-Signature-256` antes de enviarla al backend. En `18.3` y `18.4` prueba expresamente rechazo `401` ante firma faltante o invalida.

### 4.5 Banderas opcionales para integraciones externas o datos en cuenta semilla

En el entorno existen dos banderas en `false` por defecto:

| Bandera | Que activa cuando se pone en `'true'` |
| --- | --- |
| `RUN_PRO_STAFF_FLOW` | Ejecuta `17.5` a `17.11` sobre la cuenta semilla PRO (`barberia@empleadodigital.local`): crea un colaborador `STAFF`, verifica login del `STAFF` y comprueba restricciones RBAC (`STAFF` no puede crear productos, ver resumen ni editar reglas). |
| `RUN_REAL_META_CALLS` | Ejecuta `17.18` a `17.22`: valida guardado real del canal WhatsApp Business contra Meta Graph API, sincronizacion de plantillas y envio de mensaje real a `metaTestPhone` (requiere `metaPhoneNumberId`, `metaWabaId`, `metaAccessToken` y `metaTestPhone`). |

Cuando una bandera esta en `false` (o falta un secreto requerido), el script usa `pm.execution.skipRequest()` para omitir solo esas peticiones opcionales sin marcar falsos fallos.

---

## 5. Cobertura por carpeta (`00` a `99`)

| Carpeta | Modulo / Issues | Que valida |
| --- | --- | --- |
| `00` | Salud, Docs y Planes | `/health`, `/docs-json` OpenAPI, 404 uniforme y catalogo publico `/plans` (`FREE`, `BASIC`, `PRO`). |
| `01` | Auth local (`BE-03`) | Registro valido/invalido/duplicado, login valido/invalido, `/auth/me`, rotacion de refresh token, deteccion de reuso con revocacion de familia, logout, lockout tras 5 fallos (`423 ACCOUNT_LOCKED`). |
| `02` | Seguridad (`BE-05`) | Sesiones activas (`/security/sessions`), revocacion por ID, auditoria (`/security/audit-logs`) paginada y filtrada por `LOGIN_SUCCESS`/`LOGIN_FAILED`. |
| `03` | 2FA TOTP (`BE-04`) | `setup` (QR + secreto), `enable`, `verify` en login de 2 pasos (TOTP y codigo de respaldo), deteccion de codigo usado/invalido, regeneracion de codigos, `disable` con contrasena y TOTP. |
| `04` | Planes y consumo (`BE-06`) | Cuotas iniciales y uso en `/plans/usage` para cuenta `FREE`. |
| `05` | Onboarding (`BE-08`) | Plantillas por giro (`/onboarding/templates`), validacion de horarios invalidos (`400`), carga atomica inicial (`/onboarding/complete`). |
| `06` | Perfil del negocio (`BE-09`) | Consulta y actualizacion de `/tenant/profile`, cifrado de CLABE (solo devuelta enmascarada con `••••7897`), subida de `/tenant/logo` (PNG valido vs archivo falso `400`). |
| `07` | Recursos (`BE-10`) | CRUD de `/resources`, horarios semanales (`/resources/:id/hours`), cuota del plan `FREE` (tope 2 -> `403`), bloqueo de creacion de `STAFF` en plan `FREE` (`403`). |
| `08` | Servicios (`BE-11`) | CRUD de `/services`, validaciones de precio/anticipo/color, filtros por activo. |
| `09` | Clientes (`BE-12`, `BE-13`) | Validacion de telefono E.164, unicidad por negocio (`409`), busqueda/paginacion, etiquetas, actualizacion, baja y `/customers/:id/timeline`. |
| `10` | Agenda (`BE-14`, `BE-15`) | `/appointments/free-slots`, rechazo fuera de horario o en domingo, deteccion de empalmes (`409`), maquina de estados (`SCHEDULED -> CONFIRMED -> COMPLETED`, cancelacion, transicion invalida), bloqueo al intentar desactivar servicio con cita activa (`409`), impacto en timeline. |
| `11` | Inventario (`BE-18`) | CRUD de `/products`, SKU unico por tenant (`409`), calculo de margen unitario y porcentual, `/products/low-stock`, subida de imagen (`/products/:id/image` valido vs invalido). |
| `12` | Descuentos (`BE-20`) | CRUD de `/discount-rules`, validacion de fechas (`endsAt > startsAt`), normalizacion de codigo a mayusculas, unicidad (`409`), reglas futuras vs activas (`/discount-rules/active`). |
| `13` | Ventas y resumen (`BE-19`, `BE-21`) | Venta con cupon de descuento (`10%`), descuento atomico de stock (`10 -> 2`), disparo de alerta `low-stock`, rechazo por stock insuficiente (`400`), consolidacion de lineas repetidas, filtros, `/sales/summary` (ingresos netos, costos, utilidad bruta, margen, desglose por metodo de pago y top productos), validacion en timeline. |
| `14` | Storage (`BE-07`) | `/storage/upload` (PNG valido vs TXT invalido vs sin archivo), `/storage/signed-url` para bucket privado (`private-assets` o local). |
| `15` | Aislamiento multi-tenant (`BE-05`) | Negocio B autenticado intenta leer, modificar o eliminar clientes, productos, ventas, citas, servicios, recursos, descuentos y archivos firmados del Negocio A -> `404` / `403` / listas vacias. |
| `16` | Autorizacion: JWT, planes y roles | Rechazo sin token (`401`) en endpoints protegidos, bloqueo de funciones `PRO` en plan `FREE` (`403`), bloqueo de `SUPER_ADMIN` operando datos de un negocio (`403`). |
| `17` | Plan PRO e integraciones (`BE-16`, `BE-17`) | Login PRO semilla, flujo Google Calendar (`auth-url`, `connections`, `sync` sin conexion -> `400`), flujo WhatsApp channel (`GET`/`PUT`, validacion de credenciales, flags opcionales para `STAFF` y llamadas reales a Meta). |
| `18` | Webhooks publicos (`BE-17`, `BE-24`) | Handshake `GET /webhooks/whatsapp`, rechazo por token erroneo (`403`), rechazo por firma HMAC faltante/invalida (`401`), envio firmado `POST /webhooks/whatsapp` con `X-Hub-Signature-256`, callback y webhook de Google Calendar (`400`/`404`). |
| `99` | Cierre | Verificacion final de cuotas consumidas en `/plans/usage`. |

---

## 6. Limpieza y regeneracion

### Limpiar datos creados por las corridas de prueba

Cada corrida crea tenants con prefijo `PM-Test` (y cuentas temporales `@test.local`). Al terminar tus pruebas puedes borrar todo de forma segura sin tocar tus cuentas semilla ejecutando:

```bash
npm run postman:cleanup
```

El script elimina en orden seguro de claves foraneas los `SaleItem`, `PaymentRecord`, `Sale`, `Appointment` y `Tenant` de prueba (lo que cascada el resto de tablas) y borra las imagenes subidas durante las pruebas en Supabase Storage o `./uploads`.

### Regenerar los JSON tras editar `build-collection.mjs`

```bash
npm run postman:build
```
