// Generador de la coleccion Postman de Empleado Digital.
// Uso: node postman/build-collection.mjs
// Produce: EmpleadoDigital.postman_collection.json, EmpleadoDigital.local.postman_environment.json
// y los archivos de ejemplo en postman/assets (PNG valido y TXT para pruebas de upload).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Utilidades de construccion
// ---------------------------------------------------------------------------

const AUTH = {
  owner: 'tokenOwner',
  b: 'tokenB',
  pro: 'tokenPro',
  staff: 'tokenStaff',
  tfa: 'token2fa',
  admin: 'tokenAdmin',
};

const lines = (...parts) => parts.flat().filter((p) => p !== undefined && p !== null && p !== '').join('\n');

const PRELUDE = lines(
  "const json = () => { try { return pm.response.json(); } catch (e) { return {}; } };",
  "const setVar = (k, v) => pm.collectionVariables.set(k, v);",
  "const getVar = (k) => pm.variables.get(k);",
  "const isIso = (s) => typeof s === 'string' && !isNaN(Date.parse(s));",
);

// Fragmentos de pruebas reutilizables
const T = {
  status: (c) => `pm.test('HTTP ${c}', () => pm.response.to.have.status(${c}));`,
  statusIn: (arr) =>
    `pm.test('HTTP en [${arr.join(', ')}]', () => pm.expect([${arr.join(',')}]).to.include(pm.response.code));`,
  fast: (ms) =>
    `pm.test('Tiempo de respuesta < ${ms} ms', () => pm.expect(pm.response.responseTime).to.be.below(${ms}));`,
  jsonCT: () =>
    "pm.test('Content-Type es application/json', () => pm.expect(pm.response.headers.get('Content-Type') || '').to.include('application/json'));",
  errShape: () =>
    lines(
      "pm.test('Error con formato uniforme (statusCode, error, message, path, timestamp)', () => {",
      '  const b = json();',
      "  pm.expect(b).to.have.property('statusCode');",
      "  pm.expect(b).to.have.property('error');",
      "  pm.expect(b).to.have.property('message');",
      "  pm.expect(b).to.have.property('path');",
      "  pm.expect(b).to.have.property('timestamp');",
      '});',
    ),
  planLimit: () =>
    lines(
      "pm.test('Error PLAN_LIMIT_REACHED con detalle de plan', () => {",
      '  const b = json();',
      "  pm.expect(b.code).to.eql('PLAN_LIMIT_REACHED');",
      "  pm.expect(b).to.have.property('feature');",
      "  pm.expect(b).to.have.property('currentPlan');",
      "  pm.expect(b).to.have.property('requiredPlan');",
      '});',
    ),
  save: (name, expr) =>
    lines(
      '{',
      `  const v = ${expr};`,
      `  if (v !== undefined && v !== null) { setVar('${name}', v); }`,
      `  pm.test('Se guardo ${name} para las siguientes pruebas', () => pm.expect(v, '${name} no encontrado en la respuesta').to.not.be.undefined);`,
      '}',
    ),
  check: (name, body) => lines(`pm.test(${JSON.stringify(name)}, () => {`, body, '});'),
};

const skipUnless = (flagExpr, reason) =>
  lines(
    `if (!(${flagExpr})) {`,
    `  console.log(${JSON.stringify('Solicitud omitida: ' + reason)});`,
    '  pm.execution.skipRequest();',
    '}',
  );

function R(name, method, path, o = {}) {
  const headers = [];
  if (o.as && AUTH[o.as]) {
    headers.push({ key: 'Authorization', value: `Bearer {{${AUTH[o.as]}}}`, type: 'text' });
  }
  for (const h of o.headers ?? []) headers.push({ ...h, type: 'text' });

  const query = o.query ?? [];
  const qs = query.length ? '?' + query.map((q) => `${q.key}=${q.value}`).join('&') : '';
  const url = {
    raw: `{{baseUrl}}${path}${qs}`,
    host: ['{{baseUrl}}'],
    path: path.split('/').filter(Boolean),
    ...(query.length ? { query: query.map((q) => ({ key: q.key, value: q.value })) } : {}),
  };

  const request = { method, header: headers, url };
  if (o.json !== undefined) {
    headers.push({ key: 'Content-Type', value: 'application/json', type: 'text' });
    request.body = {
      mode: 'raw',
      raw: typeof o.json === 'string' ? o.json : JSON.stringify(o.json, null, 2),
      options: { raw: { language: 'json' } },
    };
  }
  if (o.formdata) {
    request.body = { mode: 'formdata', formdata: o.formdata };
  }
  if (o.description) request.description = o.description;

  const maxMs = o.maxMs ?? 60000;
  const tests = [PRELUDE, T.fast(maxMs), ...(o.tests ?? [])];
  const event = [{ listen: 'test', script: { type: 'text/javascript', exec: lines(tests).split('\n') } }];
  if (o.pre) {
    event.unshift({
      listen: 'prerequest',
      script: { type: 'text/javascript', exec: lines(PRELUDE, o.pre).split('\n') },
    });
  }
  return { name, event, request };
}

const F = (name, description, item) => ({ name, description, item });

// ---------------------------------------------------------------------------
// Scripts auxiliares (se ejecutan dentro del sandbox de Postman)
// ---------------------------------------------------------------------------

const TOTP_JS = lines(
  'function base32ToWordArray(b32) {',
  "  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';",
  "  let bits = '';",
  "  b32.replace(/=+$/, '').toUpperCase().split('').forEach((c) => { bits += alphabet.indexOf(c).toString(2).padStart(5, '0'); });",
  '  const bytes = [];',
  '  for (let i = 0; i + 8 <= bits.length; i += 8) { bytes.push(parseInt(bits.substr(i, 8), 2)); }',
  '  const words = [];',
  '  for (let i = 0; i < bytes.length; i++) { words[i >>> 2] = (words[i >>> 2] || 0) | (bytes[i] << (24 - (i % 4) * 8)); }',
  '  return CryptoJS.lib.WordArray.create(words, bytes.length);',
  '}',
  'function totp(secret) {',
  '  const key = base32ToWordArray(secret);',
  '  const counter = Math.floor(Date.now() / 1000 / 30);',
  '  const hi = Math.floor(counter / 4294967296);',
  '  const lo = counter >>> 0;',
  '  const msg = CryptoJS.lib.WordArray.create([hi, lo], 8);',
  '  const w = CryptoJS.HmacSHA1(msg, key).words;',
  '  const b = [];',
  '  for (let i = 0; i < 20; i++) { b.push((w[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff); }',
  '  const off = b[19] & 0xf;',
  '  const bin = ((b[off] & 0x7f) << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3];',
  "  return String(bin % 1000000).padStart(6, '0');",
  '}',
);

const WEEK = {
  monday: [{ start: '09:00', end: '18:00' }],
  tuesday: [{ start: '09:00', end: '18:00' }],
  wednesday: [{ start: '09:00', end: '18:00' }],
  thursday: [{ start: '09:00', end: '18:00' }],
  friday: [{ start: '09:00', end: '18:00' }],
  saturday: [],
  sunday: [],
};

// ---------------------------------------------------------------------------
// 00 - Inicializacion y salud
// ---------------------------------------------------------------------------

const INIT_PRE = lines(
  '// Reinicia el estado de la corrida: nuevo runId, credenciales unicas y fechas dinamicas.',
  'const runId = Date.now().toString() + Math.floor(Math.random() * 1000).toString();',
  "setVar('runId', runId);",
  "const pwd = getVar('testPassword') || 'PostmanPass123';",
  "setVar('ownerEmail', 'pm.owner.' + runId + '@test.local');",
  "setVar('ownerPassword', pwd);",
  "setVar('tenantBEmail', 'pm.tenantb.' + runId + '@test.local');",
  "setVar('tfaEmail', 'pm.tfa.' + runId + '@test.local');",
  "setVar('lockEmail', 'pm.lock.' + runId + '@test.local');",
  "setVar('staffEmail', 'pmstaff.' + runId + '@test.local');",
  '',
  '// Limpia variables de corridas anteriores',
  "['tokenOwner','refreshOwner','refreshOwnerOld','tokenB','token2fa','tokenPro','tokenStaff','tokenAdmin','tenantId','tenantBId','ownerUserId',",
  " 'resourceId','resourceId2','serviceId','serviceId2','customerId','customerId2','appointmentId','appointmentId2','productId','productId2',",
  " 'ruleId','ruleId2','ruleFutureId','saleId','otherSessionId','uploadedPath','uploadedUrl','totpSecret','totpCode','backupCode1','backupCode2',",
  " 'tempToken','tfaRefresh','proResourceId','staffUserId'].forEach((k) => pm.collectionVariables.unset(k));",
  '',
  '// Fechas: primer dia habil (lun-vie) a 7+ dias; horario de negocio America/Mexico_City (UTC-6)',
  'const now = new Date();',
  'const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12, 0, 0));',
  'base.setUTCDate(base.getUTCDate() + 7);',
  'while (base.getUTCDay() === 0 || base.getUTCDay() === 6) { base.setUTCDate(base.getUTCDate() + 1); }',
  'const iso = (d) => d.toISOString().slice(0, 10);',
  "setVar('apptDate', iso(base));",
  "setVar('apptStart', iso(base) + 'T10:00:00-06:00');",
  "setVar('apptStart2', iso(base) + 'T14:00:00-06:00');",
  "setVar('apptReschedule', iso(base) + 'T12:00:00-06:00');",
  "setVar('apptOutside', iso(base) + 'T22:00:00-06:00');",
  'const sun = new Date(base);',
  'while (sun.getUTCDay() !== 0) { sun.setUTCDate(sun.getUTCDate() + 1); }',
  "setVar('sundayStart', iso(sun) + 'T10:00:00-06:00');",
  '',
  '// Vigencias para reglas de descuento y rangos de resumen de ventas',
  'const day = 86400000;',
  "setVar('ruleStartsAt', new Date(now.getTime() - day).toISOString());",
  "setVar('ruleEndsAt', new Date(now.getTime() + 30 * day).toISOString());",
  "setVar('ruleFutureStartsAt', new Date(now.getTime() + 10 * day).toISOString());",
  "setVar('ruleFutureEndsAt', new Date(now.getTime() + 20 * day).toISOString());",
  "setVar('summaryFrom', new Date(now.getTime() - day).toISOString());",
  "setVar('summaryTo', new Date(now.getTime() + day).toISOString());",
  "console.log('runId de esta corrida: ' + runId);",
);

const folderSetup = F(
  '00 - Inicializacion y salud',
  'Reinicia el estado de la corrida (runId, credenciales unicas, fechas) y valida la disponibilidad basica de la API.',
  [
    R('00.1 Inicializar corrida + Health', 'GET', '/health', {
      pre: INIT_PRE,
      description: 'Genera runId, correos unicos, fechas y limpia variables. Debe ser SIEMPRE la primera solicitud.',
      tests: [
        T.status(200),
        T.jsonCT(),
        T.check('Reporta estado operativo', "  const b = json();\n  pm.expect(b).to.be.an('object');\n  pm.expect(JSON.stringify(b).toLowerCase()).to.match(/ok|up|healthy|connected/);"),
        T.check('runId generado', "  pm.expect(getVar('runId')).to.be.a('string').and.not.empty;"),
      ],
    }),
    R('00.2 Swagger JSON publico', 'GET', '/docs-json', {
      tests: [
        T.status(200),
        T.check('Es un documento OpenAPI valido', "  const b = json();\n  pm.expect(b.openapi || b.swagger).to.exist;\n  pm.expect(b.paths).to.be.an('object');\n  pm.expect(Object.keys(b.paths).length).to.be.above(20);"),
      ],
    }),
    R('00.3 Ruta inexistente devuelve error uniforme 404', 'GET', '/ruta-que-no-existe', {
      tests: [T.status(404), T.errShape()],
    }),
    R('00.4 Catalogo publico de planes (FREE, BASIC, PRO)', 'GET', '/plans', {
      tests: [
        T.status(200),
        T.check('Devuelve los 3 planes con limites y features', "  const b = json();\n  const arr = Array.isArray(b) ? b : b.data;\n  const codes = arr.map((p) => p.code).sort();\n  pm.expect(codes).to.eql(['BASIC', 'FREE', 'PRO']);\n  arr.forEach((p) => { pm.expect(p).to.have.property('maxResources'); pm.expect(p.features).to.be.an('object'); });\n  const free = arr.find((p) => p.code === 'FREE');\n  pm.expect(free.maxResources).to.eql(2);"),
      ],
    }),
  ],
);

// ---------------------------------------------------------------------------
// 01 - Autenticacion
// ---------------------------------------------------------------------------

const registerBody = (nameExpr, emailVar) => ({
  businessName: nameExpr,
  fullName: 'Usuario Postman',
  email: `{{${emailVar}}}`,
  password: '{{ownerPassword}}',
});

const folderAuth = F(
  '01 - Autenticacion local (BE-03)',
  'Registro, login, JWT, refresh rotativo con deteccion de reuso, logout y bloqueo de cuenta tras 5 intentos fallidos.',
  [
    R('01.1 Registro: correo invalido -> 400', 'POST', '/auth/register', {
      json: { businessName: 'PM-Test Invalido', fullName: 'Usuario Postman', email: 'no-es-correo', password: 'PostmanPass123' },
      maxMs: 25000,
      tests: [T.status(400), T.errShape()],
    }),
    R('01.2 Registro: contrasena debil -> 400', 'POST', '/auth/register', {
      json: { businessName: 'PM-Test Debil', fullName: 'Usuario Postman', email: 'debil@test.local', password: 'sinmayusculas1' },
      maxMs: 25000,
      tests: [T.status(400), T.errShape()],
    }),
    R('01.3 Registro: cuerpo vacio -> 400', 'POST', '/auth/register', {
      json: {},
      maxMs: 25000,
      tests: [T.status(400), T.errShape()],
    }),
    R('01.4 Registro OK: negocio A (OWNER, plan FREE) -> 201', 'POST', '/auth/register', {
      json: registerBody('PM-Test Barberia {{runId}}', 'ownerEmail'),
      maxMs: 25000,
      tests: [
        T.status(201),
        T.check('Respuesta authenticated con tokens y usuario', "  const b = json();\n  pm.expect(b.status).to.eql('authenticated');\n  pm.expect(b.accessToken).to.be.a('string').and.not.empty;\n  pm.expect(b.refreshToken).to.be.a('string').and.not.empty;\n  pm.expect(b.user.role).to.eql('OWNER');\n  pm.expect(b.user.tenant.planCode).to.eql('FREE');\n  pm.expect(b.user.tenant.onboardingCompleted).to.eql(false);\n  pm.expect(b.user).to.not.have.property('passwordHash');"),
        T.save('tokenOwner', 'json().accessToken'),
        T.save('refreshOwner', 'json().refreshToken'),
        T.save('tenantId', 'json().user && json().user.tenant && json().user.tenant.id'),
        T.save('ownerUserId', 'json().user && json().user.id'),
      ],
    }),
    R('01.5 Registro duplicado -> 409', 'POST', '/auth/register', {
      json: registerBody('PM-Test Duplicado {{runId}}', 'ownerEmail'),
      maxMs: 25000,
      tests: [T.status(409), T.errShape()],
    }),
    R('01.6 Registro OK: negocio B (para pruebas de aislamiento) -> 201', 'POST', '/auth/register', {
      json: registerBody('PM-Test Negocio B {{runId}}', 'tenantBEmail'),
      maxMs: 25000,
      tests: [
        T.status(201),
        T.save('tokenB', 'json().accessToken'),
        T.save('tenantBId', 'json().user && json().user.tenant && json().user.tenant.id'),
        T.check('Tenant B distinto de Tenant A', "  pm.expect(getVar('tenantBId')).to.not.eql(getVar('tenantId'));"),
      ],
    }),
    R('01.7 Login OK -> 200', 'POST', '/auth/login', {
      json: { email: '{{ownerEmail}}', password: '{{ownerPassword}}' },
      maxMs: 25000,
      tests: [
        T.status(200),
        T.check('Login authenticated', "  const b = json();\n  pm.expect(b.status).to.eql('authenticated');\n  pm.expect(b.expiresIn).to.be.a('number');"),
        T.save('tokenOwner', 'json().accessToken'),
        T.save('refreshOwner', 'json().refreshToken'),
      ],
    }),
    R('01.8 Login: contrasena incorrecta -> 401', 'POST', '/auth/login', {
      json: { email: '{{ownerEmail}}', password: 'ContrasenaIncorrecta9' },
      maxMs: 25000,
      tests: [T.status(401), T.errShape()],
    }),
    R('01.9 Login: usuario inexistente -> 401 (sin revelar existencia)', 'POST', '/auth/login', {
      json: { email: 'noexiste.{{runId}}@test.local', password: 'PostmanPass123' },
      maxMs: 25000,
      tests: [T.status(401), T.errShape()],
    }),
    R('01.10 GET /auth/me sin token -> 401', 'GET', '/auth/me', { tests: [T.status(401), T.errShape()] }),
    R('01.11 GET /auth/me con token invalido -> 401', 'GET', '/auth/me', {
      headers: [{ key: 'Authorization', value: 'Bearer token.invalido.firmado' }],
      tests: [T.status(401)],
    }),
    R('01.12 GET /auth/me OK -> 200', 'GET', '/auth/me', {
      as: 'owner',
      tests: [
        T.status(200),
        T.check('Perfil del usuario autenticado', "  const b = json();\n  pm.expect(b.email).to.eql(getVar('ownerEmail'));\n  pm.expect(b.role).to.eql('OWNER');\n  pm.expect(b.tenant.id).to.eql(getVar('tenantId'));\n  pm.expect(b).to.not.have.property('passwordHash');"),
      ],
    }),
    R('01.13 Refresh: rotacion de token -> 200', 'POST', '/auth/refresh', {
      json: { refreshToken: '{{refreshOwner}}' },
      pre: "setVar('refreshOwnerOld', getVar('refreshOwner'));",
      maxMs: 25000,
      tests: [
        T.status(200),
        T.check('Entrega un refresh token nuevo y distinto', "  const b = json();\n  pm.expect(b.refreshToken).to.be.a('string');\n  pm.expect(b.refreshToken).to.not.eql(getVar('refreshOwnerOld'));\n  pm.expect(b.accessToken).to.be.a('string');"),
        T.save('refreshOwner', 'json().refreshToken'),
        T.save('tokenOwner', 'json().accessToken'),
      ],
    }),
    R('01.14 Refresh: reuso del token anterior -> 401 (revoca la familia)', 'POST', '/auth/refresh', {
      json: { refreshToken: '{{refreshOwnerOld}}' },
      tests: [T.status(401), T.errShape()],
    }),
    R('01.15 Refresh: el token vigente de la familia ya quedo revocado -> 401', 'POST', '/auth/refresh', {
      json: { refreshToken: '{{refreshOwner}}' },
      tests: [T.status(401)],
    }),
    R('01.16 Refresh: cuerpo vacio -> 400', 'POST', '/auth/refresh', { json: {}, tests: [T.status(400), T.errShape()] }),
    R('01.17 Login (nueva sesion para pruebas de logout)', 'POST', '/auth/login', {
      json: { email: '{{ownerEmail}}', password: '{{ownerPassword}}' },
      maxMs: 25000,
      tests: [
        T.status(200),
        T.save('tokenOwner', 'json().accessToken'),
        T.save('refreshOwner', 'json().refreshToken'),
      ],
    }),
    R('01.18 Logout de la sesion actual -> 200', 'POST', '/auth/logout', {
      as: 'owner',
      json: { refreshToken: '{{refreshOwner}}' },
      tests: [
        T.status(200),
        T.check('Sesion revocada', "  const b = json();\n  pm.expect(b.success).to.eql(true);\n  pm.expect(b.revokedSessions).to.be.at.least(1);"),
      ],
    }),
    R('01.19 Refresh con token revocado por logout -> 401', 'POST', '/auth/refresh', {
      json: { refreshToken: '{{refreshOwner}}' },
      tests: [T.status(401)],
    }),
    R('01.20 Login final (sesion de trabajo para el resto de la coleccion)', 'POST', '/auth/login', {
      json: { email: '{{ownerEmail}}', password: '{{ownerPassword}}' },
      maxMs: 25000,
      tests: [
        T.status(200),
        T.save('tokenOwner', 'json().accessToken'),
        T.save('refreshOwner', 'json().refreshToken'),
      ],
    }),
    R('01.21 Lockout: registrar usuario desechable', 'POST', '/auth/register', {
      json: registerBody('PM-Test Lockout {{runId}}', 'lockEmail'),
      maxMs: 25000,
      tests: [T.status(201)],
    }),
    ...[1, 2, 3, 4].map((n) =>
      R(`01.${21 + n} Lockout: intento fallido ${n} -> 401`, 'POST', '/auth/login', {
        json: { email: '{{lockEmail}}', password: 'ContrasenaMala' + n },
        maxMs: 25000,
        tests: [T.status(401)],
      }),
    ),
    R('01.26 Lockout: quinto intento fallido -> 423 ACCOUNT_LOCKED', 'POST', '/auth/login', {
      json: { email: '{{lockEmail}}', password: 'ContrasenaMala5' },
      maxMs: 25000,
      tests: [T.status(423), T.check('Codigo ACCOUNT_LOCKED', "  pm.expect(json().code).to.eql('ACCOUNT_LOCKED');")],
    }),
    R('01.27 Lockout: aun con contrasena correcta sigue bloqueada -> 423', 'POST', '/auth/login', {
      json: { email: '{{lockEmail}}', password: '{{ownerPassword}}' },
      maxMs: 25000,
      tests: [T.status(423), T.check('Codigo ACCOUNT_LOCKED', "  pm.expect(json().code).to.eql('ACCOUNT_LOCKED');")],
    }),
  ],
);

// ---------------------------------------------------------------------------
// 02 - Seguridad: sesiones y bitacora de auditoria
// ---------------------------------------------------------------------------

const folderSecurity = F(
  '02 - Seguridad: sesiones y auditoria (BE-05)',
  'Sesiones activas por refresh token y bitacora inmutable SecurityAuditLog.',
  [
    R('02.1 Listar sesiones activas', 'GET', '/security/sessions', {
      as: 'owner',
      tests: [
        T.status(200),
        T.check('Arreglo con al menos 1 sesion', "  const b = json();\n  pm.expect(b).to.be.an('array').that.is.not.empty;\n  b.forEach((s) => { pm.expect(s).to.have.property('id'); pm.expect(s).to.have.property('isCurrent'); });"),
        'const other = (json() || []).find ? json().find((s) => !s.isCurrent) : undefined;\nif (other) { setVar("otherSessionId", other.id); }',
      ],
    }),
    R('02.2 Revocar una sesion que no existe -> 200 (revokedCount: 0)', 'DELETE', '/security/sessions/sesion-inexistente-123', {
      as: 'owner',
      tests: [
        T.status(200),
        T.check('Reporta success=false y revokedCount=0', "  const b = json();\n  pm.expect(b.success).to.eql(false);\n  pm.expect(b.revokedCount).to.eql(0);"),
      ],
    }),
    R('02.3 Revocar otra sesion por id (si existe)', 'DELETE', '/security/sessions/{{otherSessionId}}', {
      as: 'owner',
      pre: skipUnless("getVar('otherSessionId')", 'No hay otra sesion distinta de la actual para revocar'),
      tests: [T.status(200), T.check('Sesion revocada', "  pm.expect(json().success).to.eql(true);")],
    }),
    R('02.4 Bitacora de auditoria paginada', 'GET', '/security/audit-logs', {
      as: 'owner',
      query: [{ key: 'page', value: '1' }, { key: 'limit', value: '5' }],
      tests: [
        T.status(200),
        T.check('Estructura paginada con eventos de seguridad', "  const b = json();\n  pm.expect(b.data).to.be.an('array').that.is.not.empty;\n  pm.expect(b.data.length).to.be.at.most(5);\n  pm.expect(b.total).to.be.at.least(1);\n  pm.expect(b.page).to.eql(1);\n  b.data.forEach((e) => { pm.expect(e).to.have.property('eventType'); pm.expect(isIso(e.createdAt)).to.eql(true); });"),
      ],
    }),
    R('02.5 Bitacora filtrada por LOGIN_SUCCESS', 'GET', '/security/audit-logs', {
      as: 'owner',
      query: [{ key: 'eventType', value: 'LOGIN_SUCCESS' }],
      tests: [
        T.status(200),
        T.check('Todos los eventos son LOGIN_SUCCESS', "  const b = json();\n  pm.expect(b.data).to.be.an('array').that.is.not.empty;\n  b.data.forEach((e) => pm.expect(e.eventType).to.eql('LOGIN_SUCCESS'));"),
      ],
    }),
    R('02.6 Bitacora filtrada por LOGIN_FAILED (registrado por el intento fallido)', 'GET', '/security/audit-logs', {
      as: 'owner',
      query: [{ key: 'eventType', value: 'LOGIN_FAILED' }],
      tests: [
        T.status(200),
        T.check('Los eventos devueltos son LOGIN_FAILED', "  json().data.forEach((e) => pm.expect(e.eventType).to.eql('LOGIN_FAILED'));"),
      ],
    }),
    R('02.7 Bitacora con eventType invalido -> 400', 'GET', '/security/audit-logs', {
      as: 'owner',
      query: [{ key: 'eventType', value: 'EVENTO_INEXISTENTE' }],
      tests: [T.status(400), T.errShape()],
    }),
    R('02.8 Bitacora sin token -> 401', 'GET', '/security/audit-logs', { tests: [T.status(401)] }),
  ],
);

// ---------------------------------------------------------------------------
// 03 - 2FA TOTP
// ---------------------------------------------------------------------------

const folderTfa = F(
  '03 - Autenticacion de dos factores TOTP (BE-04)',
  'Flujo completo con un usuario propio: setup, enable, login en 2 pasos (TOTP y codigo de respaldo), regeneracion y disable. El codigo TOTP se calcula automaticamente en un pre-request script.',
  [
    R('03.1 Registrar usuario para 2FA', 'POST', '/auth/register', {
      json: registerBody('PM-Test 2FA {{runId}}', 'tfaEmail'),
      maxMs: 25000,
      tests: [T.status(201), T.save('token2fa', 'json().accessToken')],
    }),
    R('03.2 Setup 2FA sin token -> 401', 'POST', '/auth/2fa/setup', { tests: [T.status(401)] }),
    R('03.3 Setup 2FA: secreto, otpauth y QR -> 200', 'POST', '/auth/2fa/setup', {
      as: 'tfa',
      tests: [
        T.status(200),
        T.check('Secreto base32, URL otpauth y QR PNG base64', "  const b = json();\n  pm.expect(b.secret).to.match(/^[A-Z2-7]+$/);\n  pm.expect(b.otpauthUrl).to.include('otpauth://totp/');\n  pm.expect(b.qrCodeDataUrl).to.match(/^data:image\\/png;base64,/);"),
        T.save('totpSecret', 'json().secret'),
      ],
    }),
    R('03.4 Enable con codigo invalido -> 400', 'POST', '/auth/2fa/enable', {
      as: 'tfa',
      json: { secret: '{{totpSecret}}', code: '000000' },
      tests: [T.status(400), T.errShape()],
    }),
    R('03.5 Enable con formato de codigo incorrecto -> 400', 'POST', '/auth/2fa/enable', {
      as: 'tfa',
      json: { secret: '{{totpSecret}}', code: 'abc' },
      tests: [T.status(400)],
    }),
    R('03.6 Enable con codigo TOTP valido -> 201 + 8 codigos de respaldo', 'POST', '/auth/2fa/enable', {
      as: 'tfa',
      json: { secret: '{{totpSecret}}', code: '{{totpCode}}' },
      pre: lines(TOTP_JS, "setVar('totpCode', totp(getVar('totpSecret')));"),
      tests: [
        T.status(201),
        T.check('Devuelve 8 codigos de respaldo', "  const b = json();\n  pm.expect(b.success).to.eql(true);\n  pm.expect(b.backupCodes).to.have.length(8);"),
        T.save('backupCode1', 'json().backupCodes && json().backupCodes[0]'),
        T.save('backupCode2', 'json().backupCodes && json().backupCodes[1]'),
      ],
    }),
    R('03.7 Login con 2FA activo -> 2fa_pending + tempToken', 'POST', '/auth/login', {
      json: { email: '{{tfaEmail}}', password: '{{ownerPassword}}' },
      maxMs: 25000,
      tests: [
        T.status(200),
        T.check('No entrega tokens finales, solo tempToken', "  const b = json();\n  pm.expect(b.status).to.eql('2fa_pending');\n  pm.expect(b.tempToken).to.be.a('string');\n  pm.expect(b.expiresIn).to.eql(300);\n  pm.expect(b).to.not.have.property('accessToken');"),
        T.save('tempToken', 'json().tempToken'),
      ],
    }),
    R('03.8 Verify con codigo TOTP incorrecto -> 401', 'POST', '/auth/2fa/verify', {
      json: { tempToken: '{{tempToken}}', code: '000000' },
      tests: [T.status(401), T.errShape()],
    }),
    R('03.9 Verify con tempToken invalido -> 401', 'POST', '/auth/2fa/verify', {
      json: { tempToken: 'temp.token.invalido', code: '123456' },
      tests: [T.status(401)],
    }),
    R('03.10 Verify con TOTP valido -> 200 authenticated', 'POST', '/auth/2fa/verify', {
      json: { tempToken: '{{tempToken}}', code: '{{totpCode}}' },
      pre: lines(TOTP_JS, "setVar('totpCode', totp(getVar('totpSecret')));"),
      maxMs: 25000,
      tests: [
        T.status(200),
        T.check('Tokens emitidos y twoFactorEnabled', "  const b = json();\n  pm.expect(b.status).to.eql('authenticated');\n  pm.expect(b.accessToken).to.be.a('string');\n  pm.expect(b.user.twoFactorEnabled).to.eql(true);"),
        T.save('token2fa', 'json().accessToken'),
      ],
    }),
    R('03.11 Login (2o paso con codigo de respaldo): obtener tempToken', 'POST', '/auth/login', {
      json: { email: '{{tfaEmail}}', password: '{{ownerPassword}}' },
      maxMs: 25000,
      tests: [T.status(200), T.save('tempToken', 'json().tempToken')],
    }),
    R('03.12 Verify con codigo de respaldo -> 200', 'POST', '/auth/2fa/verify', {
      json: { tempToken: '{{tempToken}}', code: '{{backupCode1}}' },
      maxMs: 25000,
      tests: [T.status(200), T.check('authenticated', "  pm.expect(json().status).to.eql('authenticated');"), T.save('token2fa', 'json().accessToken')],
    }),
    R('03.13 Login de nuevo para reutilizar el codigo de respaldo', 'POST', '/auth/login', {
      json: { email: '{{tfaEmail}}', password: '{{ownerPassword}}' },
      maxMs: 25000,
      tests: [T.status(200), T.save('tempToken', 'json().tempToken')],
    }),
    R('03.14 Codigo de respaldo ya usado no se puede reutilizar -> 401', 'POST', '/auth/2fa/verify', {
      json: { tempToken: '{{tempToken}}', code: '{{backupCode1}}' },
      maxMs: 25000,
      tests: [T.status(401)],
    }),
    R('03.15 Regenerar codigos de respaldo con TOTP valido -> 200', 'POST', '/auth/2fa/backup-codes', {
      as: 'tfa',
      json: { code: '{{totpCode}}' },
      pre: lines(TOTP_JS, "setVar('totpCode', totp(getVar('totpSecret')));"),
      tests: [
        T.status(200),
        T.check('Nuevos 8 codigos distintos a los anteriores', "  const b = json();\n  pm.expect(b.backupCodes).to.have.length(8);\n  pm.expect(b.backupCodes).to.not.include(getVar('backupCode2'));"),
      ],
    }),
    R('03.16 Regenerar codigos con TOTP invalido -> 400/401', 'POST', '/auth/2fa/backup-codes', {
      as: 'tfa',
      json: { code: '000000' },
      tests: [T.statusIn([400, 401])],
    }),
    R('03.17 Disable con contrasena incorrecta -> 401', 'POST', '/auth/2fa/disable', {
      as: 'tfa',
      json: { password: 'ContrasenaIncorrecta9' },
      tests: [T.status(401)],
    }),
    R('03.18 Disable con contrasena correcta -> 200', 'POST', '/auth/2fa/disable', {
      as: 'tfa',
      json: { password: '{{ownerPassword}}' },
      tests: [T.status(200), T.check('2FA desactivado', "  pm.expect(json().success).to.eql(true);")],
    }),
    R('03.19 Login directo tras desactivar 2FA -> authenticated', 'POST', '/auth/login', {
      json: { email: '{{tfaEmail}}', password: '{{ownerPassword}}' },
      maxMs: 25000,
      tests: [
        T.status(200),
        T.check('Login sin segundo paso', "  const b = json();\n  pm.expect(b.status).to.eql('authenticated');\n  pm.expect(b.user.twoFactorEnabled).to.eql(false);"),
      ],
    }),
  ],
);

// ---------------------------------------------------------------------------
// 04 - Planes
// ---------------------------------------------------------------------------

const folderPlans = F('04 - Planes y consumo (BE-06)', 'Consumo real de cuotas del periodo actual.', [
  R('04.1 Uso del plan sin token -> 401', 'GET', '/plans/usage', { tests: [T.status(401)] }),
  R('04.2 Uso del plan FREE del negocio A', 'GET', '/plans/usage', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Plan FREE y cuotas con limites', "  const b = json();\n  pm.expect(b.plan.code).to.eql('FREE');\n  pm.expect(b.tenantId).to.eql(getVar('tenantId'));\n  ['resources','customers','products','appointmentsMonth','aiRequestsMonth','users'].forEach((k) => pm.expect(b.quotas).to.have.property(k));\n  pm.expect(b.quotas.resources.limit).to.eql(2);\n  pm.expect(b.quotas.customers.limit).to.eql(100);\n  pm.expect(b.features).to.be.an('object');"),
    ],
  }),
]);

// ---------------------------------------------------------------------------
// 05 - Onboarding
// ---------------------------------------------------------------------------

const folderOnboarding = F('05 - Onboarding por giro (BE-08)', 'Plantillas por giro y asistente atomico de configuracion inicial.', [
  R('05.1 Plantillas sin token -> 401', 'GET', '/onboarding/templates', { tests: [T.status(401)] }),
  R('05.2 Listar plantillas por giro', 'GET', '/onboarding/templates', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Catalogo multi-giro con etiquetas', "  const b = json();\n  pm.expect(b).to.be.an('array').with.length.at.least(5);\n  const clinic = b.find((t) => t.businessType === 'CLINIC');\n  pm.expect(clinic).to.exist;\n  pm.expect(clinic.customerLabel).to.eql('Paciente');"),
    ],
  }),
  R('05.3 Completar onboarding con giro invalido -> 400', 'POST', '/onboarding/complete', {
    as: 'owner',
    json: { businessType: 'GIRO_INEXISTENTE' },
    tests: [T.status(400), T.errShape()],
  }),
  R('05.4 Completar onboarding: horario con formato invalido -> 400', 'POST', '/onboarding/complete', {
    as: 'owner',
    json: { businessType: 'BARBERSHOP', workingHours: { ...WEEK, monday: [{ start: '25:99', end: '18:00' }] } },
    tests: [T.status(400)],
  }),
  R('05.5 Completar onboarding OK (BARBERSHOP, 1 recurso, 1 servicio) -> 200', 'POST', '/onboarding/complete', {
    as: 'owner',
    json: {
      businessType: 'BARBERSHOP',
      customerLabel: 'Cliente',
      resourceLabel: 'Silla',
      workingHours: WEEK,
      resources: [{ name: 'Silla Principal', color: '#FFC93C' }],
      services: [{ name: 'Corte Clasico', durationMin: 30, bufferMin: 0, price: 250, depositAmount: 50, color: '#2B2D31' }],
    },
    tests: [
      T.status(200),
      T.check('Onboarding atomico completado', "  const b = json();\n  pm.expect(b.onboardingCompleted).to.eql(true);\n  pm.expect(b.resourcesCreated).to.eql(1);\n  pm.expect(b.servicesCreated).to.eql(1);\n  pm.expect(b.tenantId).to.eql(getVar('tenantId'));"),
    ],
  }),
  R('05.6 Completar onboarding de nuevo -> 409', 'POST', '/onboarding/complete', {
    as: 'owner',
    json: { businessType: 'BARBERSHOP' },
    tests: [T.status(409), T.errShape()],
  }),
]);

// ---------------------------------------------------------------------------
// 06 - Perfil del negocio
// ---------------------------------------------------------------------------

const folderTenant = F('06 - Perfil del negocio (BE-09)', 'Perfil, CLABE cifrada (solo se devuelve enmascarada) y logo.', [
  R('06.1 Perfil sin token -> 401', 'GET', '/tenant/profile', { tests: [T.status(401)] }),
  R('06.2 Obtener perfil del negocio', 'GET', '/tenant/profile', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Perfil con etiquetas del onboarding y sin CLABE', "  const b = json();\n  pm.expect(b.id).to.eql(getVar('tenantId'));\n  pm.expect(b.businessType).to.eql('BARBERSHOP');\n  pm.expect(b.resourceLabel).to.eql('Silla');\n  pm.expect(b.onboardingCompleted).to.eql(true);\n  pm.expect(b.hasBankClabe).to.eql(false);\n  pm.expect(b).to.not.have.property('bankClabeEnc');"),
    ],
  }),
  R('06.3 Actualizar perfil (sin Google Maps) con CLABE valida', 'PATCH', '/tenant/profile', {
    as: 'owner',
    json: {
      name: 'PM-Test Barberia {{runId}} Actualizada',
      address: 'Av. Reforma 100, CDMX',
      arrivalNotes: 'Tocar el timbre azul',
      lat: 19.4326,
      lng: -99.1332,
      bankClabe: '012180001234567897',
      verifyWithGoogleMaps: false,
    },
    tests: [
      T.status(200),
      T.check('CLABE solo enmascarada, nunca en claro', "  const b = json();\n  pm.expect(b.hasBankClabe).to.eql(true);\n  pm.expect(b.bankClabeMasked).to.match(/[*•]+7897$/);\n  pm.expect(JSON.stringify(b)).to.not.include('012180001234567897');\n  pm.expect(b.arrivalNotes).to.eql('Tocar el timbre azul');\n  pm.expect(b.lat).to.eql(19.4326);"),
    ],
  }),
  R('06.4 CLABE con formato invalido -> 400', 'PATCH', '/tenant/profile', {
    as: 'owner',
    json: { bankClabe: '123', verifyWithGoogleMaps: false },
    tests: [T.status(400), T.errShape()],
  }),
  R('06.5 Latitud fuera de rango -> 400', 'PATCH', '/tenant/profile', {
    as: 'owner',
    json: { lat: 200, verifyWithGoogleMaps: false },
    tests: [T.status(400)],
  }),
  R('06.6 La CLABE persiste cifrada: nuevo GET sigue enmascarada', 'GET', '/tenant/profile', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Persistencia y enmascarado', "  const b = json();\n  pm.expect(b.hasBankClabe).to.eql(true);\n  pm.expect(b.bankClabeMasked).to.match(/7897$/);"),
    ],
  }),
  R('06.7 Subir logo (PNG) -> 201', 'POST', '/tenant/logo', {
    as: 'owner',
    description: 'Requiere ejecutar con directorio de trabajo postman/ (newman: --working-dir postman). En la app de Postman selecciona postman/assets/test-logo.png.',
    formdata: [{ key: 'file', type: 'file', src: 'assets/test-logo.png' }],
    maxMs: 20000,
    tests: [
      T.status(201),
      T.check('logoUrl actualizada', "  const b = json();\n  pm.expect(b.logoUrl).to.be.a('string').and.not.empty;"),
    ],
  }),
  R('06.8 Subir logo con archivo no imagen -> 400', 'POST', '/tenant/logo', {
    as: 'owner',
    formdata: [{ key: 'file', type: 'file', src: 'assets/not-an-image.txt' }],
    tests: [T.status(400), T.errShape()],
  }),
  R('06.9 Subir logo sin archivo -> 400', 'POST', '/tenant/logo', {
    as: 'owner',
    formdata: [{ key: 'otro', type: 'text', value: 'x' }],
    tests: [T.status(400)],
  }),
]);

// ---------------------------------------------------------------------------
// 07 - Recursos
// ---------------------------------------------------------------------------

const folderResources = F('07 - Recursos reservables (BE-10)', 'CRUD, horarios semanales, cuota por plan (FREE = 2) y restriccion de colaboradores STAFF al plan PRO.', [
  R('07.1 Listar recursos (el del onboarding)', 'GET', '/resources', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Existe Silla Principal', "  const b = json();\n  const arr = Array.isArray(b) ? b : b.data;\n  pm.expect(arr).to.have.length(1);\n  pm.expect(arr[0].name).to.eql('Silla Principal');"),
      T.save('resourceId', '(Array.isArray(json()) ? json() : json().data)[0].id'),
    ],
  }),
  R('07.2 Crear recurso con nombre corto -> 400', 'POST', '/resources', {
    as: 'owner',
    json: { name: 'A' },
    tests: [T.status(400), T.errShape()],
  }),
  R('07.3 Crear segundo recurso -> 201', 'POST', '/resources', {
    as: 'owner',
    json: { name: 'Silla Secundaria', typeLabel: 'Silla', color: '#33AAFF' },
    tests: [
      T.status(201),
      T.check('Recurso creado con horario estandar', "  const b = json();\n  pm.expect(b.name).to.eql('Silla Secundaria');\n  pm.expect(b.isActive).to.eql(true);\n  pm.expect(b.workingHoursJson).to.be.an('object');"),
      T.save('resourceId2', 'json().id'),
    ],
  }),
  R('07.4 Tercer recurso excede cuota FREE -> 403 PLAN_LIMIT_REACHED', 'POST', '/resources', {
    as: 'owner',
    json: { name: 'Silla Extra' },
    tests: [T.status(403), T.planLimit()],
  }),
  R('07.5 Actualizar recurso', 'PATCH', '/resources/{{resourceId2}}', {
    as: 'owner',
    json: { name: 'Silla Secundaria Renombrada', color: '#00FF88' },
    tests: [
      T.status(200),
      T.check('Nombre actualizado', "  pm.expect(json().name).to.eql('Silla Secundaria Renombrada');"),
    ],
  }),
  R('07.6 Actualizar recurso inexistente -> 404', 'PATCH', '/resources/recurso-inexistente', {
    as: 'owner',
    json: { name: 'Fantasma' },
    tests: [T.status(404)],
  }),
  R('07.7 Horario semanal valido (lunes 09-14 y 15-19)', 'PUT', '/resources/{{resourceId2}}/hours', {
    as: 'owner',
    json: { workingHours: { ...WEEK, monday: [{ start: '09:00', end: '14:00' }, { start: '15:00', end: '19:00' }] } },
    tests: [
      T.status(200),
      T.check('Horario persistido', "  const h = json().workingHoursJson;\n  pm.expect(h.monday).to.have.length(2);\n  pm.expect(h.monday[0].start).to.eql('09:00');"),
    ],
  }),
  R('07.8 Horario con rangos traslapados -> 400', 'PUT', '/resources/{{resourceId2}}/hours', {
    as: 'owner',
    json: { workingHours: { ...WEEK, monday: [{ start: '09:00', end: '14:00' }, { start: '13:00', end: '18:00' }] } },
    tests: [T.status(400), T.errShape()],
  }),
  R('07.9 Horario con fin anterior al inicio -> 400', 'PUT', '/resources/{{resourceId2}}/hours', {
    as: 'owner',
    json: { workingHours: { ...WEEK, monday: [{ start: '18:00', end: '09:00' }] } },
    tests: [T.status(400)],
  }),
  R('07.10 Horario con formato de hora invalido -> 400', 'PUT', '/resources/{{resourceId2}}/hours', {
    as: 'owner',
    json: { workingHours: { ...WEEK, monday: [{ start: '9am', end: '6pm' }] } },
    tests: [T.status(400)],
  }),
  R('07.11 Desactivar segundo recurso (baja logica)', 'DELETE', '/resources/{{resourceId2}}', {
    as: 'owner',
    tests: [T.status(200), T.check('isActive false', "  pm.expect(json().isActive).to.eql(false);")],
  }),
  R('07.12 Colaboradores STAFF requieren plan PRO -> 403', 'POST', '/resources/staff', {
    as: 'owner',
    json: { fullName: 'Staff Postman', email: 'staff.{{runId}}@test.local', password: 'StaffPass123' },
    tests: [T.status(403), T.planLimit(), T.check('Feature multi_user', "  pm.expect(json().feature).to.eql('multi_user');")],
  }),
  R('07.13 Listar STAFF en plan FREE -> 403', 'GET', '/resources/staff', {
    as: 'owner',
    tests: [T.status(403), T.planLimit()],
  }),
]);

// ---------------------------------------------------------------------------
// 08 - Servicios
// ---------------------------------------------------------------------------

const folderServices = F('08 - Catalogo de servicios (BE-11)', 'CRUD, validacion de precio/anticipo/color y baja logica.', [
  R('08.1 Listar servicios activos (el del onboarding)', 'GET', '/services', {
    as: 'owner',
    query: [{ key: 'active', value: 'true' }],
    tests: [
      T.status(200),
      T.check('Existe Corte Clasico', "  const b = json();\n  const arr = Array.isArray(b) ? b : b.data;\n  const s = arr.find((x) => x.name === 'Corte Clasico');\n  pm.expect(s).to.exist;\n  pm.expect(s.price).to.eql(250);\n  pm.expect(s.depositAmount).to.eql(50);"),
      T.save('serviceId', "(Array.isArray(json()) ? json() : json().data).find((x) => x.name === 'Corte Clasico').id"),
    ],
  }),
  R('08.2 Crear servicio con duracion 0 -> 400', 'POST', '/services', {
    as: 'owner',
    json: { name: 'Servicio Invalido', durationMin: 0, price: 100 },
    tests: [T.status(400), T.errShape()],
  }),
  R('08.3 Crear servicio con precio negativo -> 400', 'POST', '/services', {
    as: 'owner',
    json: { name: 'Servicio Invalido', durationMin: 30, price: -5 },
    tests: [T.status(400)],
  }),
  R('08.4 Crear servicio con anticipo mayor al precio -> 400', 'POST', '/services', {
    as: 'owner',
    json: { name: 'Servicio Invalido', durationMin: 30, price: 100, depositAmount: 150 },
    tests: [T.status(400)],
  }),
  R('08.5 Crear servicio con color invalido -> 400', 'POST', '/services', {
    as: 'owner',
    json: { name: 'Servicio Invalido', durationMin: 30, price: 100, color: 'rojo' },
    tests: [T.status(400)],
  }),
  R('08.6 Crear servicio valido -> 201', 'POST', '/services', {
    as: 'owner',
    json: { name: 'Barba Premium', description: 'Perfilado y toalla caliente', durationMin: 45, bufferMin: 5, price: 180, depositAmount: 30, color: '#AA33FF' },
    tests: [
      T.status(201),
      T.check('Servicio creado activo', "  const b = json();\n  pm.expect(b.durationMin).to.eql(45);\n  pm.expect(b.bufferMin).to.eql(5);\n  pm.expect(b.isActive).to.eql(true);"),
      T.save('serviceId2', 'json().id'),
    ],
  }),
  R('08.7 Obtener servicio por id', 'GET', '/services/{{serviceId2}}', {
    as: 'owner',
    tests: [T.status(200), T.check('Mismo id', "  pm.expect(json().id).to.eql(getVar('serviceId2'));")],
  }),
  R('08.8 Obtener servicio inexistente -> 404', 'GET', '/services/servicio-inexistente', { as: 'owner', tests: [T.status(404)] }),
  R('08.9 Actualizar precio del servicio', 'PATCH', '/services/{{serviceId2}}', {
    as: 'owner',
    json: { price: 200, depositAmount: 40 },
    tests: [T.status(200), T.check('Precio actualizado', "  pm.expect(json().price).to.eql(200);")],
  }),
  R('08.10 Desactivar servicio sin citas futuras -> 200', 'DELETE', '/services/{{serviceId2}}', {
    as: 'owner',
    tests: [T.status(200), T.check('Baja logica', "  pm.expect(json().isActive).to.eql(false);")],
  }),
  R('08.11 Filtro active=true ya no lo incluye', 'GET', '/services', {
    as: 'owner',
    query: [{ key: 'active', value: 'true' }],
    tests: [
      T.status(200),
      T.check('Servicio inactivo oculto', "  const b = json();\n  const arr = Array.isArray(b) ? b : b.data;\n  pm.expect(arr.map((s) => s.id)).to.not.include(getVar('serviceId2'));"),
    ],
  }),
]);

// ---------------------------------------------------------------------------
// 09 - Clientes
// ---------------------------------------------------------------------------

const folderCustomers = F('09 - Clientes y mini-CRM (BE-12, BE-13)', 'Telefonos E.164, unicidad por negocio, busqueda, etiquetas, paginacion y timeline.', [
  R('09.1 Crear cliente con nombre corto -> 400', 'POST', '/customers', {
    as: 'owner',
    json: { fullName: 'A', phone: '5512345678' },
    tests: [T.status(400), T.errShape()],
  }),
  R('09.2 Crear cliente con telefono invalido -> 400', 'POST', '/customers', {
    as: 'owner',
    json: { fullName: 'Cliente Invalido', phone: '12ab34cd56' },
    tests: [T.status(400)],
  }),
  R('09.3 Crear cliente: telefono local se normaliza a E.164 -> 201', 'POST', '/customers', {
    as: 'owner',
    json: { fullName: 'Ana Perez', phone: '55 1234-5678', email: 'ana.perez@test.local', tags: ['VIP', 'FRECUENTE'], notes: 'Prefiere citas por la tarde' },
    tests: [
      T.status(201),
      T.check('Telefono E.164 (+52)', "  const b = json();\n  pm.expect(b.phone).to.eql('+525512345678');\n  pm.expect(b.tags).to.include.members(['VIP', 'FRECUENTE']);\n  pm.expect(b.totalVisits).to.eql(0);"),
      T.save('customerId', 'json().id'),
    ],
  }),
  R('09.4 Crear cliente con el mismo telefono (otro formato) -> 409', 'POST', '/customers', {
    as: 'owner',
    json: { fullName: 'Ana Duplicada', phone: '+52 5512345678' },
    tests: [T.status(409), T.errShape()],
  }),
  R('09.5 Crear segundo cliente -> 201', 'POST', '/customers', {
    as: 'owner',
    json: { fullName: 'Luis Gomez', phone: '5598765432', tags: ['ADEUDO'] },
    tests: [T.status(201), T.save('customerId2', 'json().id')],
  }),
  R('09.6 Listar clientes paginado', 'GET', '/customers', {
    as: 'owner',
    query: [{ key: 'page', value: '1' }, { key: 'limit', value: '10' }],
    tests: [
      T.status(200),
      T.check('Estructura paginada con 2 clientes', "  const b = json();\n  pm.expect(b.data).to.be.an('array');\n  pm.expect(b.total).to.eql(2);\n  pm.expect(b.page).to.eql(1);\n  pm.expect(b.limit).to.eql(10);"),
    ],
  }),
  R('09.7 Buscar por nombre (insensible a mayusculas)', 'GET', '/customers', {
    as: 'owner',
    query: [{ key: 'search', value: 'aNa' }],
    tests: [T.status(200), T.check('Solo Ana', "  const b = json();\n  pm.expect(b.data).to.have.length(1);\n  pm.expect(b.data[0].fullName).to.eql('Ana Perez');")],
  }),
  R('09.8 Buscar por telefono parcial', 'GET', '/customers', {
    as: 'owner',
    query: [{ key: 'search', value: '98765432' }],
    tests: [T.status(200), T.check('Solo Luis', "  const b = json();\n  pm.expect(b.data).to.have.length(1);\n  pm.expect(b.data[0].fullName).to.eql('Luis Gomez');")],
  }),
  R('09.9 Filtrar por etiqueta VIP', 'GET', '/customers', {
    as: 'owner',
    query: [{ key: 'tag', value: 'VIP' }],
    tests: [T.status(200), T.check('Solo clientes VIP', "  const b = json();\n  pm.expect(b.data).to.have.length(1);\n  b.data.forEach((c) => pm.expect(c.tags).to.include('VIP'));")],
  }),
  R('09.10 limit fuera de rango -> 400', 'GET', '/customers', {
    as: 'owner',
    query: [{ key: 'limit', value: '1000' }],
    tests: [T.status(400)],
  }),
  R('09.11 Obtener cliente por id', 'GET', '/customers/{{customerId}}', {
    as: 'owner',
    tests: [T.status(200), T.check('Datos del cliente', "  const b = json();\n  pm.expect(b.id).to.eql(getVar('customerId'));\n  pm.expect(b.email).to.eql('ana.perez@test.local');")],
  }),
  R('09.12 Cliente inexistente -> 404', 'GET', '/customers/cliente-inexistente', { as: 'owner', tests: [T.status(404), T.errShape()] }),
  R('09.13 Actualizar cliente (etiquetas y notas)', 'PATCH', '/customers/{{customerId}}', {
    as: 'owner',
    json: { notes: 'Cliente actualizado desde Postman', tags: ['VIP'] },
    tests: [T.status(200), T.check('Cambios aplicados', "  const b = json();\n  pm.expect(b.notes).to.eql('Cliente actualizado desde Postman');\n  pm.expect(b.tags).to.eql(['VIP']);")],
  }),
  R('09.14 Actualizar telefono a uno ya existente -> 409', 'PATCH', '/customers/{{customerId}}', {
    as: 'owner',
    json: { phone: '5598765432' },
    tests: [T.status(409)],
  }),
  R('09.15 Timeline de cliente sin actividad', 'GET', '/customers/{{customerId}}/timeline', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Resumen en cero y timeline vacio', "  const b = json();\n  pm.expect(b.customer.id).to.eql(getVar('customerId'));\n  pm.expect(b.summary.totalSpent).to.eql(0);\n  pm.expect(b.summary.pendingBalance).to.eql(0);\n  pm.expect(b.timeline).to.be.an('array').with.length(0);"),
    ],
  }),
  R('09.16 Timeline de cliente inexistente -> 404', 'GET', '/customers/cliente-inexistente/timeline', { as: 'owner', tests: [T.status(404)] }),
  R('09.17 Eliminar cliente (Luis) -> 200', 'DELETE', '/customers/{{customerId2}}', {
    as: 'owner',
    tests: [T.status(200), T.check('deleted true', "  pm.expect(json().deleted).to.eql(true);")],
  }),
  R('09.18 Cliente eliminado ya no existe -> 404', 'GET', '/customers/{{customerId2}}', { as: 'owner', tests: [T.status(404)] }),
]);

// ---------------------------------------------------------------------------
// 10 - Citas
// ---------------------------------------------------------------------------

const folderAppointments = F('10 - Agenda: citas y huecos libres (BE-14, BE-15)', 'Anti-empalmes, horario laboral, maquina de estados y calculo de huecos libres. Las fechas se calculan automaticamente (dia habil a 7+ dias).', [
  R('10.1 Huecos libres antes de agendar (incluye 10:00 y 14:00)', 'GET', '/appointments/free-slots', {
    as: 'owner',
    query: [{ key: 'date', value: '{{apptDate}}' }, { key: 'serviceId', value: '{{serviceId}}' }, { key: 'resourceId', value: '{{resourceId}}' }],
    tests: [
      T.status(200),
      T.check('Intervalos exactos dentro de 09:00-18:00', "  const b = json();\n  pm.expect(b.date).to.eql(getVar('apptDate'));\n  pm.expect(b.slots).to.be.an('array').that.is.not.empty;\n  const starts = b.slots.map((s) => s.startTimeLocal);\n  pm.expect(starts).to.include('10:00');\n  pm.expect(starts).to.include('14:00');\n  pm.expect(starts[0]).to.eql('09:00');\n  pm.expect(starts).to.not.include('18:00');"),
    ],
  }),
  R('10.2 Huecos libres con fecha invalida -> 400', 'GET', '/appointments/free-slots', {
    as: 'owner',
    query: [{ key: 'date', value: '01-12-2026' }, { key: 'serviceId', value: '{{serviceId}}' }],
    tests: [T.status(400)],
  }),
  R('10.3 Huecos libres con servicio inexistente -> 404', 'GET', '/appointments/free-slots', {
    as: 'owner',
    query: [{ key: 'date', value: '{{apptDate}}' }, { key: 'serviceId', value: 'servicio-inexistente' }],
    tests: [T.status(404)],
  }),
  R('10.4 Crear cita 10:00 -> 201 (estado SCHEDULED)', 'POST', '/appointments', {
    as: 'owner',
    json: { customerId: '{{customerId}}', resourceId: '{{resourceId}}', serviceId: '{{serviceId}}', startAt: '{{apptStart}}', notes: 'Cita creada desde Postman' },
    tests: [
      T.status(201),
      T.check('Cita con precio del servicio y fin calculado', "  const b = json();\n  pm.expect(b.status).to.eql('SCHEDULED');\n  pm.expect(b.paymentStatus).to.eql('UNPAID');\n  pm.expect(b.priceTotal).to.eql(250);\n  pm.expect(new Date(b.endAt) - new Date(b.startAt)).to.eql(30 * 60 * 1000);"),
      T.save('appointmentId', 'json().id'),
    ],
  }),
  R('10.5 Cita empalmada en el mismo horario -> 409', 'POST', '/appointments', {
    as: 'owner',
    json: { customerId: '{{customerId}}', resourceId: '{{resourceId}}', serviceId: '{{serviceId}}', startAt: '{{apptStart}}' },
    tests: [T.status(409), T.errShape()],
  }),
  R('10.6 Cita fuera del horario laboral (22:00) -> 400', 'POST', '/appointments', {
    as: 'owner',
    json: { customerId: '{{customerId}}', resourceId: '{{resourceId}}', serviceId: '{{serviceId}}', startAt: '{{apptOutside}}' },
    tests: [T.status(400)],
  }),
  R('10.7 Cita en dia de descanso (domingo) -> 400', 'POST', '/appointments', {
    as: 'owner',
    json: { customerId: '{{customerId}}', resourceId: '{{resourceId}}', serviceId: '{{serviceId}}', startAt: '{{sundayStart}}' },
    tests: [T.status(400)],
  }),
  R('10.8 Cita con cliente inexistente -> 404', 'POST', '/appointments', {
    as: 'owner',
    json: { customerId: 'cliente-inexistente', resourceId: '{{resourceId}}', serviceId: '{{serviceId}}', startAt: '{{apptStart2}}' },
    tests: [T.status(404)],
  }),
  R('10.9 Cita con fecha mal formada -> 400', 'POST', '/appointments', {
    as: 'owner',
    json: { customerId: '{{customerId}}', resourceId: '{{resourceId}}', serviceId: '{{serviceId}}', startAt: 'manana por la tarde' },
    tests: [T.status(400), T.errShape()],
  }),
  R('10.10 Huecos libres tras agendar: 10:00 ya no esta disponible', 'GET', '/appointments/free-slots', {
    as: 'owner',
    query: [{ key: 'date', value: '{{apptDate}}' }, { key: 'serviceId', value: '{{serviceId}}' }, { key: 'resourceId', value: '{{resourceId}}' }],
    tests: [
      T.status(200),
      T.check('10:00 ocupado, 10:30 y 14:00 libres', "  const starts = json().slots.map((s) => s.startTimeLocal);\n  pm.expect(starts).to.not.include('10:00');\n  pm.expect(starts).to.include('10:30');\n  pm.expect(starts).to.include('14:00');"),
    ],
  }),
  R('10.11 Crear segunda cita 14:00 -> 201', 'POST', '/appointments', {
    as: 'owner',
    json: { customerId: '{{customerId}}', resourceId: '{{resourceId}}', serviceId: '{{serviceId}}', startAt: '{{apptStart2}}' },
    tests: [T.status(201), T.save('appointmentId2', 'json().id')],
  }),
  R('10.12 Cancelar la segunda cita -> 200', 'PATCH', '/appointments/{{appointmentId2}}/status', {
    as: 'owner',
    json: { status: 'CANCELLED' },
    tests: [T.status(200), T.check('Estado CANCELLED', "  pm.expect(json().status).to.eql('CANCELLED');")],
  }),
  R('10.13 El hueco de 14:00 vuelve a quedar libre tras cancelar', 'GET', '/appointments/free-slots', {
    as: 'owner',
    query: [{ key: 'date', value: '{{apptDate}}' }, { key: 'serviceId', value: '{{serviceId}}' }, { key: 'resourceId', value: '{{resourceId}}' }],
    tests: [T.status(200), T.check('14:00 disponible', "  pm.expect(json().slots.map((s) => s.startTimeLocal)).to.include('14:00');")],
  }),
  R('10.14 Reprogramar cita a las 12:00 -> 200', 'PATCH', '/appointments/{{appointmentId}}', {
    as: 'owner',
    json: { startAt: '{{apptReschedule}}' },
    tests: [T.status(200), T.check('Nuevo horario 12:00 (hora local)', "  const b = json();\n  pm.expect(new Date(b.startAt).toISOString()).to.eql(new Date(getVar('apptReschedule')).toISOString());")],
  }),
  R('10.15 Reprogramar una cita cancelada -> 400', 'PATCH', '/appointments/{{appointmentId2}}', {
    as: 'owner',
    json: { startAt: '{{apptReschedule}}' },
    tests: [T.status(400)],
  }),
  R('10.16 Obtener cita por id (con cliente, recurso y servicio)', 'GET', '/appointments/{{appointmentId}}', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Relaciones incluidas', "  const b = json();\n  pm.expect(b.id).to.eql(getVar('appointmentId'));\n  pm.expect(b.customer.fullName).to.eql('Ana Perez');\n  pm.expect(b.service.name).to.eql('Corte Clasico');\n  pm.expect(b.resource.name).to.eql('Silla Principal');"),
    ],
  }),
  R('10.17 Obtener cita inexistente -> 404', 'GET', '/appointments/cita-inexistente', { as: 'owner', tests: [T.status(404)] }),
  R('10.18 Listar citas con filtros de rango, recurso y estado', 'GET', '/appointments', {
    as: 'owner',
    query: [{ key: 'resourceId', value: '{{resourceId}}' }, { key: 'status', value: 'SCHEDULED' }, { key: 'page', value: '1' }, { key: 'limit', value: '10' }],
    tests: [
      T.status(200),
      T.check('Solo citas SCHEDULED del recurso', "  const b = json();\n  pm.expect(b.data).to.be.an('array').that.is.not.empty;\n  b.data.forEach((a) => { pm.expect(a.status).to.eql('SCHEDULED'); pm.expect(a.resourceId).to.eql(getVar('resourceId')); });\n  pm.expect(b.meta.total).to.be.at.least(1);"),
    ],
  }),
  R('10.19 Listar con status invalido -> 400', 'GET', '/appointments', { as: 'owner', query: [{ key: 'status', value: 'INVENTADO' }], tests: [T.status(400)] }),
  R('10.20 Desactivar servicio con cita futura activa -> 409', 'DELETE', '/services/{{serviceId}}', {
    as: 'owner',
    tests: [T.status(409), T.errShape()],
  }),
  R('10.21 Maquina de estados: SCHEDULED -> CONFIRMED -> 200', 'PATCH', '/appointments/{{appointmentId}}/status', {
    as: 'owner',
    json: { status: 'CONFIRMED' },
    tests: [T.status(200), T.check('CONFIRMED', "  pm.expect(json().status).to.eql('CONFIRMED');")],
  }),
  R('10.22 Transicion invalida CONFIRMED -> SCHEDULED -> 400', 'PATCH', '/appointments/{{appointmentId}}/status', {
    as: 'owner',
    json: { status: 'SCHEDULED' },
    tests: [T.status(400), T.errShape()],
  }),
  R('10.23 Estado inexistente -> 400', 'PATCH', '/appointments/{{appointmentId}}/status', {
    as: 'owner',
    json: { status: 'EN_CAMINO' },
    tests: [T.status(400)],
  }),
  R('10.24 CONFIRMED -> COMPLETED -> 200', 'PATCH', '/appointments/{{appointmentId}}/status', {
    as: 'owner',
    json: { status: 'COMPLETED' },
    tests: [T.status(200), T.check('COMPLETED', "  pm.expect(json().status).to.eql('COMPLETED');")],
  }),
  R('10.25 Estado terminal: COMPLETED -> CANCELLED -> 400', 'PATCH', '/appointments/{{appointmentId}}/status', {
    as: 'owner',
    json: { status: 'CANCELLED' },
    tests: [T.status(400)],
  }),
  R('10.26 Completar cita incrementa visitas del cliente', 'GET', '/customers/{{customerId}}', {
    as: 'owner',
    tests: [T.status(200), T.check('totalVisits = 1 y lastVisitAt', "  const b = json();\n  pm.expect(b.totalVisits).to.eql(1);\n  pm.expect(isIso(b.lastVisitAt)).to.eql(true);")],
  }),
  R('10.27 Timeline del cliente refleja la cita completada', 'GET', '/customers/{{customerId}}/timeline', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Resumen y evento APPOINTMENT', "  const b = json();\n  pm.expect(b.summary.completedAppointments).to.eql(1);\n  pm.expect(b.summary.totalAppointments).to.be.at.least(1);\n  pm.expect(b.timeline.some((e) => e.kind === 'APPOINTMENT')).to.eql(true);"),
    ],
  }),
]);

// ---------------------------------------------------------------------------
// 11 - Productos
// ---------------------------------------------------------------------------

const folderProducts = F('11 - Productos e inventario (BE-18)', 'CRUD, SKU unico por negocio, margen calculado, stock minimo e imagen.', [
  R('11.1 Crear producto con precio negativo -> 400', 'POST', '/products', {
    as: 'owner',
    json: { name: 'Producto Invalido', salePrice: -1, costPrice: 10, stock: 5, minStock: 1 },
    tests: [T.status(400), T.errShape()],
  }),
  R('11.2 Crear producto con stock decimal -> 400', 'POST', '/products', {
    as: 'owner',
    json: { name: 'Producto Invalido', salePrice: 10, costPrice: 5, stock: 1.5, minStock: 1 },
    tests: [T.status(400)],
  }),
  R('11.3 Crear producto A (stock 10, minimo 3) -> 201 con margen', 'POST', '/products', {
    as: 'owner',
    json: { sku: 'PM-{{runId}}-A', name: 'Pomada Mate', category: 'Estilizado', salePrice: 100, costPrice: 40, stock: 10, minStock: 3 },
    tests: [
      T.status(201),
      T.check('Margen unitario 60 y 60%', "  const b = json();\n  pm.expect(b.unitMargin).to.eql(60);\n  pm.expect(b.marginPercent).to.eql(60);\n  pm.expect(b.isLowStock).to.eql(false);\n  pm.expect(b.isActive).to.eql(true);"),
      T.save('productId', 'json().id'),
    ],
  }),
  R('11.4 SKU duplicado en el negocio -> 409', 'POST', '/products', {
    as: 'owner',
    json: { sku: 'PM-{{runId}}-A', name: 'Duplicado', salePrice: 50, costPrice: 20, stock: 1, minStock: 0 },
    tests: [T.status(409), T.errShape()],
  }),
  R('11.5 Crear producto B bajo en stock (2 <= minimo 5)', 'POST', '/products', {
    as: 'owner',
    json: { sku: 'PM-{{runId}}-B', name: 'Shampoo Barba', category: 'Cuidado', salePrice: 80, costPrice: 30, stock: 2, minStock: 5 },
    tests: [T.status(201), T.check('Marcado como low stock', "  pm.expect(json().isLowStock).to.eql(true);"), T.save('productId2', 'json().id')],
  }),
  R('11.6 Listar productos con busqueda por SKU', 'GET', '/products', {
    as: 'owner',
    query: [{ key: 'search', value: 'PM-{{runId}}-A' }],
    tests: [T.status(200), T.check('Solo el producto A', "  const b = json();\n  pm.expect(b.data).to.have.length(1);\n  pm.expect(b.data[0].id).to.eql(getVar('productId'));\n  pm.expect(b.meta.total).to.eql(1);")],
  }),
  R('11.7 Listar productos filtrando por categoria', 'GET', '/products', {
    as: 'owner',
    query: [{ key: 'category', value: 'cuidado' }],
    tests: [T.status(200), T.check('Solo categoria Cuidado', "  const b = json();\n  pm.expect(b.data).to.have.length(1);\n  pm.expect(b.data[0].category).to.eql('Cuidado');")],
  }),
  R('11.8 Productos con stock bajo (GET /products/low-stock)', 'GET', '/products/low-stock', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Incluye B y no A', "  const ids = json().map((p) => p.id);\n  pm.expect(ids).to.include(getVar('productId2'));\n  pm.expect(ids).to.not.include(getVar('productId'));\n  json().forEach((p) => pm.expect(p.stock).to.be.at.most(p.minStock));"),
    ],
  }),
  R('11.9 Obtener producto por id', 'GET', '/products/{{productId}}', {
    as: 'owner',
    tests: [T.status(200), T.check('Stock inicial 10', "  pm.expect(json().stock).to.eql(10);")],
  }),
  R('11.10 Producto inexistente -> 404', 'GET', '/products/producto-inexistente', { as: 'owner', tests: [T.status(404)] }),
  R('11.11 Actualizar producto (precio y minimo de stock)', 'PATCH', '/products/{{productId}}', {
    as: 'owner',
    json: { salePrice: 120, minStock: 4 },
    tests: [T.status(200), T.check('Margen recalculado', "  const b = json();\n  pm.expect(b.salePrice).to.eql(120);\n  pm.expect(b.unitMargin).to.eql(80);\n  pm.expect(b.minStock).to.eql(4);")],
  }),
  R('11.12 Actualizar SKU a uno existente -> 409', 'PATCH', '/products/{{productId}}', {
    as: 'owner',
    json: { sku: 'PM-{{runId}}-B' },
    tests: [T.status(409)],
  }),
  R('11.13 Subir imagen de producto (PNG) -> 201', 'POST', '/products/{{productId}}/image', {
    as: 'owner',
    formdata: [{ key: 'file', type: 'file', src: 'assets/test-logo.png' }],
    maxMs: 20000,
    tests: [T.status(201), T.check('imageUrl guardada', "  pm.expect(json().imageUrl).to.be.a('string').and.not.empty;")],
  }),
  R('11.14 Subir imagen invalida -> 400', 'POST', '/products/{{productId}}/image', {
    as: 'owner',
    formdata: [{ key: 'file', type: 'file', src: 'assets/not-an-image.txt' }],
    tests: [T.status(400)],
  }),
  R('11.15 Ajustar stock del producto A a 10 y precio a 100 para el modulo de ventas', 'PATCH', '/products/{{productId}}', {
    as: 'owner',
    json: { salePrice: 100, minStock: 3, stock: 10 },
    tests: [T.status(200), T.check('Valores base restaurados', "  const b = json();\n  pm.expect(b.salePrice).to.eql(100);\n  pm.expect(b.stock).to.eql(10);")],
  }),
]);

// ---------------------------------------------------------------------------
// 12 - Reglas de descuento
// ---------------------------------------------------------------------------

const ruleBody = (extra) => ({
  name: 'Promo Postman {{runId}}',
  code: 'PM{{runId}}',
  type: 'PERCENTAGE',
  value: 10,
  startsAt: '{{ruleStartsAt}}',
  endsAt: '{{ruleEndsAt}}',
  applicableScope: 'ALL',
  ...extra,
});

const folderRules = F('12 - Reglas de descuento (BE-20)', 'Vigencia, alcance, validacion de porcentaje y codigo unico.', [
  R('12.1 Porcentaje fuera de rango (150) -> 400', 'POST', '/discount-rules', {
    as: 'owner',
    json: ruleBody({ code: 'BAD{{runId}}', value: 150 }),
    tests: [T.status(400), T.errShape()],
  }),
  R('12.2 Monto fijo en cero -> 400', 'POST', '/discount-rules', {
    as: 'owner',
    json: ruleBody({ code: 'BAD2{{runId}}', type: 'FIXED', value: 0 }),
    tests: [T.status(400)],
  }),
  R('12.3 Fecha fin anterior a inicio -> 400', 'POST', '/discount-rules', {
    as: 'owner',
    json: ruleBody({ code: 'BAD3{{runId}}', startsAt: '{{ruleEndsAt}}', endsAt: '{{ruleStartsAt}}' }),
    tests: [T.status(400)],
  }),
  R('12.4 Crear regla vigente 10% -> 201 (codigo en mayusculas)', 'POST', '/discount-rules', {
    as: 'owner',
    json: ruleBody({}),
    tests: [
      T.status(201),
      T.check('Regla activa y codigo normalizado', "  const b = json();\n  pm.expect(b.isActive).to.eql(true);\n  pm.expect(b.type).to.eql('PERCENTAGE');\n  pm.expect(b.value).to.eql(10);\n  pm.expect(b.code).to.eql(b.code.toUpperCase());"),
      T.save('ruleId', 'json().id'),
    ],
  }),
  R('12.5 Codigo duplicado -> 409', 'POST', '/discount-rules', { as: 'owner', json: ruleBody({}), tests: [T.status(409), T.errShape()] }),
  R('12.6 Crear regla futura (aun no vigente) -> 201', 'POST', '/discount-rules', {
    as: 'owner',
    json: ruleBody({ name: 'Promo Futura', code: 'FUT{{runId}}', startsAt: '{{ruleFutureStartsAt}}', endsAt: '{{ruleFutureEndsAt}}' }),
    tests: [T.status(201), T.save('ruleFutureId', 'json().id')],
  }),
  R('12.7 Crear regla de monto fijo solo para servicios -> 201', 'POST', '/discount-rules', {
    as: 'owner',
    json: ruleBody({ name: 'Descuento servicios', code: 'SRV{{runId}}', type: 'FIXED', value: 25, applicableScope: 'SERVICES' }),
    tests: [T.status(201), T.save('ruleId2', 'json().id')],
  }),
  R('12.8 Reglas vigentes ahora (/active): incluye la vigente y excluye la futura', 'GET', '/discount-rules/active', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Filtrado por vigencia', "  const ids = json().map((r) => r.id);\n  pm.expect(ids).to.include(getVar('ruleId'));\n  pm.expect(ids).to.not.include(getVar('ruleFutureId'));"),
    ],
  }),
  R('12.9 Reglas vigentes para alcance PRODUCTS excluyen las de SERVICES', 'GET', '/discount-rules/active', {
    as: 'owner',
    query: [{ key: 'scope', value: 'PRODUCTS' }],
    tests: [T.status(200), T.check('Sin regla SERVICES', "  const ids = json().map((r) => r.id);\n  pm.expect(ids).to.include(getVar('ruleId'));\n  pm.expect(ids).to.not.include(getVar('ruleId2'));")],
  }),
  R('12.10 Listar reglas (todas)', 'GET', '/discount-rules', {
    as: 'owner',
    tests: [T.status(200), T.check('Contiene las 3 reglas creadas', "  pm.expect(json().length).to.be.at.least(3);")],
  }),
  R('12.11 Obtener regla por id', 'GET', '/discount-rules/{{ruleId}}', { as: 'owner', tests: [T.status(200), T.check('Mismo id', "  pm.expect(json().id).to.eql(getVar('ruleId'));")] }),
  R('12.12 Regla inexistente -> 404', 'GET', '/discount-rules/regla-inexistente', { as: 'owner', tests: [T.status(404)] }),
  R('12.13 Actualizar regla (valor 15%)', 'PATCH', '/discount-rules/{{ruleId2}}', {
    as: 'owner',
    json: { type: 'PERCENTAGE', value: 15 },
    tests: [T.status(200), T.check('Valor y tipo actualizados', "  const b = json();\n  pm.expect(b.type).to.eql('PERCENTAGE');\n  pm.expect(b.value).to.eql(15);")],
  }),
  R('12.14 Actualizar con porcentaje invalido -> 400', 'PATCH', '/discount-rules/{{ruleId2}}', {
    as: 'owner',
    json: { value: 500 },
    tests: [T.status(400)],
  }),
]);

// ---------------------------------------------------------------------------
// 13 - Ventas
// ---------------------------------------------------------------------------

const folderSales = F('13 - Ventas, stock y resumen (BE-19, BE-21)', 'Venta atomica con descuento de stock, regla de descuento, margen y resumen por periodo.', [
  R('13.1 Venta sin items ni cita -> 400', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'CASH', items: [] },
    tests: [T.status(400), T.errShape()],
  }),
  R('13.2 Venta con metodo de pago invalido -> 400', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'BITCOIN', items: [{ productId: '{{productId}}', quantity: 1 }] },
    tests: [T.status(400)],
  }),
  R('13.3 Venta con producto inexistente -> 404', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'CASH', items: [{ productId: 'producto-inexistente', quantity: 1 }] },
    tests: [T.status(404)],
  }),
  R('13.4 Venta con cantidad 0 -> 400', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'CASH', items: [{ productId: '{{productId}}', quantity: 0 }] },
    tests: [T.status(400)],
  }),
  R('13.5 Stock insuficiente (pide 50, hay 10) -> 400 sin modificar inventario', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'CASH', items: [{ productId: '{{productId}}', quantity: 50 }] },
    tests: [T.status(400), T.errShape()],
  }),
  R('13.6 Producto sigue con stock 10 tras el rechazo (atomicidad)', 'GET', '/products/{{productId}}', {
    as: 'owner',
    tests: [T.status(200), T.check('Stock intacto', "  pm.expect(json().stock).to.eql(10);")],
  }),
  R('13.7 Venta con regla futura (no vigente) -> 400', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'CASH', discountRuleId: '{{ruleFutureId}}', items: [{ productId: '{{productId}}', quantity: 1 }] },
    tests: [T.status(400)],
  }),
  R('13.8 Venta con regla de alcance SERVICES sobre productos -> 400', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'CASH', discountRuleId: '{{ruleId2}}', items: [{ productId: '{{productId}}', quantity: 1 }] },
    tests: [T.status(400)],
  }),
  R('13.9 Venta con regla inexistente -> 404', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'CASH', discountRuleId: 'regla-inexistente', items: [{ productId: '{{productId}}', quantity: 1 }] },
    tests: [T.status(404)],
  }),
  R('13.10 Venta OK: 8 x $100, descuento 10% -> total 720 y utilidad 400', 'POST', '/sales', {
    as: 'owner',
    json: { customerId: '{{customerId}}', paymentMethod: 'CASH', discountRuleId: '{{ruleId}}', items: [{ productId: '{{productId}}', quantity: 8 }] },
    tests: [
      T.status(201),
      T.check('Calculos financieros correctos', "  const b = json();\n  pm.expect(b.subtotal).to.eql(800);\n  pm.expect(b.discountTotal).to.eql(80);\n  pm.expect(b.total).to.eql(720);\n  pm.expect(b.profitMargin).to.eql(400);\n  pm.expect(b.items).to.have.length(1);\n  pm.expect(b.items[0].unitCost).to.eql(40);\n  pm.expect(b.items[0].lineTotal).to.eql(800);\n  pm.expect(b.discountRuleId).to.eql(getVar('ruleId'));"),
      T.save('saleId', 'json().id'),
    ],
  }),
  R('13.11 El stock se descontó de forma atomica (10 -> 2) y queda en alerta', 'GET', '/products/{{productId}}', {
    as: 'owner',
    tests: [T.status(200), T.check('Stock 2 <= minimo 3', "  const b = json();\n  pm.expect(b.stock).to.eql(2);\n  pm.expect(b.isLowStock).to.eql(true);")],
  }),
  R('13.12 /products/low-stock ahora incluye el producto vendido', 'GET', '/products/low-stock', {
    as: 'owner',
    tests: [T.status(200), T.check('Incluye A', "  pm.expect(json().map((p) => p.id)).to.include(getVar('productId'));")],
  }),
  R('13.13 Segunda venta: stock restante insuficiente (pide 5, hay 2) -> 400', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'TRANSFER', items: [{ productId: '{{productId}}', quantity: 5 }] },
    tests: [T.status(400)],
  }),
  R('13.14 Venta sin descuento con 2 productos distintos (consolida cantidades) -> 201', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'TRANSFER', items: [{ productId: '{{productId2}}', quantity: 1 }, { productId: '{{productId2}}', quantity: 1 }] },
    tests: [
      T.status(201),
      T.check('Cantidades consolidadas 2 x $80 = $160', "  const b = json();\n  pm.expect(b.items).to.have.length(1);\n  pm.expect(b.items[0].quantity).to.eql(2);\n  pm.expect(b.subtotal).to.eql(160);\n  pm.expect(b.discountTotal).to.eql(0);\n  pm.expect(b.total).to.eql(160);\n  pm.expect(b.profitMargin).to.eql(100);"),
    ],
  }),
  R('13.15 Listar ventas con filtro por metodo de pago', 'GET', '/sales', {
    as: 'owner',
    query: [{ key: 'paymentMethod', value: 'CASH' }],
    tests: [
      T.status(200),
      T.check('Solo ventas CASH', "  const b = json();\n  pm.expect(b.data).to.be.an('array').that.is.not.empty;\n  b.data.forEach((s) => pm.expect(s.paymentMethod).to.eql('CASH'));\n  pm.expect(b.meta.total).to.be.at.least(1);"),
    ],
  }),
  R('13.16 Obtener venta por id', 'GET', '/sales/{{saleId}}', {
    as: 'owner',
    tests: [T.status(200), T.check('Detalle con items y producto', "  const b = json();\n  pm.expect(b.id).to.eql(getVar('saleId'));\n  pm.expect(b.items[0].productName).to.eql('Pomada Mate');")],
  }),
  R('13.17 Venta inexistente -> 404', 'GET', '/sales/venta-inexistente', { as: 'owner', tests: [T.status(404)] }),
  R('13.18 Resumen de ventas: periodo con datos', 'GET', '/sales/summary', {
    as: 'owner',
    query: [{ key: 'from', value: '{{summaryFrom}}' }, { key: 'to', value: '{{summaryTo}}' }],
    tests: [
      T.status(200),
      T.check('Totales consistentes (720 + 160)', "  const b = json();\n  pm.expect(b.salesCount).to.eql(2);\n  pm.expect(b.netRevenue).to.eql(880);\n  pm.expect(b.discountTotal).to.eql(80);\n  pm.expect(b.totalCost).to.eql(320 + 60);\n  pm.expect(b.grossProfit).to.eql(500);\n  pm.expect(b.marginPercent).to.be.closeTo(56.82, 0.05);\n  pm.expect(b.productsRevenue).to.eql(960);"),
      T.check('Desglose por metodo de pago y top de productos', "  const b = json();\n  const methods = b.byPaymentMethod.map((m) => m.paymentMethod).sort();\n  pm.expect(methods).to.eql(['CASH', 'TRANSFER']);\n  pm.expect(b.topProducts[0].name).to.eql('Pomada Mate');\n  pm.expect(b.topProducts[0].unitsSold).to.eql(8);"),
    ],
  }),
  R('13.19 Resumen de periodo sin ventas devuelve ceros limpios (sin NaN)', 'GET', '/sales/summary', {
    as: 'owner',
    query: [{ key: 'from', value: '2020-01-01T00:00:00Z' }, { key: 'to', value: '2020-01-02T00:00:00Z' }],
    tests: [
      T.status(200),
      T.check('Todo en cero', "  const b = json();\n  ['salesCount','grossRevenue','productsRevenue','servicesRevenue','discountTotal','netRevenue','totalCost','grossProfit','marginPercent'].forEach((k) => pm.expect(b[k], k).to.eql(0));\n  pm.expect(b.byPaymentMethod).to.eql([]);\n  pm.expect(b.topProducts).to.eql([]);"),
    ],
  }),
  R('13.20 Resumen con from posterior a to -> 400', 'GET', '/sales/summary', {
    as: 'owner',
    query: [{ key: 'from', value: '{{summaryTo}}' }, { key: 'to', value: '{{summaryFrom}}' }],
    tests: [T.status(400)],
  }),
  R('13.21 Resumen sin parametros -> 400', 'GET', '/sales/summary', { as: 'owner', tests: [T.status(400), T.errShape()] }),
  R('13.22 Timeline del cliente ahora incluye la venta y el total gastado', 'GET', '/customers/{{customerId}}/timeline', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Evento SALE y totalSpent > 0', "  const b = json();\n  pm.expect(b.summary.totalSpent).to.be.above(0);\n  pm.expect(b.timeline.some((e) => e.kind === 'SALE')).to.eql(true);"),
    ],
  }),
  R('13.23 Desactivar regla vigente (baja logica)', 'DELETE', '/discount-rules/{{ruleId}}', {
    as: 'owner',
    tests: [T.status(200), T.check('isActive false', "  pm.expect(json().isActive).to.eql(false);")],
  }),
  R('13.24 Venta con regla desactivada -> 400', 'POST', '/sales', {
    as: 'owner',
    json: { paymentMethod: 'CASH', discountRuleId: '{{ruleId}}', items: [{ productId: '{{productId2}}', quantity: 1 }] },
    tests: [T.status(400)],
  }),
  R('13.25 Eliminar (desactivar) producto A -> 200', 'DELETE', '/products/{{productId}}', {
    as: 'owner',
    tests: [T.status(200), T.check('isActive false', "  pm.expect(json().isActive).to.eql(false);")],
  }),
]);

// ---------------------------------------------------------------------------
// 14 - Almacenamiento
// ---------------------------------------------------------------------------

const folderStorage = F('14 - Almacenamiento (BE-07)', 'Subida de imagenes validada (MIME, extension y magic bytes) y URLs firmadas aisladas por negocio.', [
  R('14.1 Upload sin token -> 401', 'POST', '/storage/upload', {
    formdata: [{ key: 'file', type: 'file', src: 'assets/test-logo.png' }],
    tests: [T.status(401)],
  }),
  R('14.2 Upload PNG valido -> 201', 'POST', '/storage/upload', {
    as: 'owner',
    formdata: [{ key: 'file', type: 'file', src: 'assets/test-logo.png' }, { key: 'folder', type: 'text', value: 'postman' }],
    maxMs: 20000,
    tests: [
      T.status(201),
      T.check('Metadatos del archivo', "  const b = json();\n  pm.expect(b.mimeType).to.eql('image/png');\n  pm.expect(b.path).to.include(getVar('tenantId') + '/postman/');\n  pm.expect(b.sizeBytes).to.be.above(0);\n  pm.expect(['local', 'supabase']).to.include(b.driver);"),
      T.save('uploadedPath', 'json().path'),
      T.save('uploadedUrl', 'json().url'),
    ],
  }),
  R('14.3 Upload de archivo no imagen -> 400', 'POST', '/storage/upload', {
    as: 'owner',
    formdata: [{ key: 'file', type: 'file', src: 'assets/not-an-image.txt' }],
    tests: [T.status(400), T.errShape()],
  }),
  R('14.4 Upload sin archivo -> 400', 'POST', '/storage/upload', {
    as: 'owner',
    formdata: [{ key: 'folder', type: 'text', value: 'postman' }],
    tests: [T.status(400)],
  }),
  R('14.5 URL firmada de un archivo propio -> 200', 'GET', '/storage/signed-url', {
    as: 'owner',
    query: [{ key: 'path', value: '{{uploadedPath}}' }],
    tests: [
      T.status(200),
      T.check('URL y vigencia', "  const b = json();\n  pm.expect(b.url).to.be.a('string').and.not.empty;\n  pm.expect(b.path).to.eql(getVar('uploadedPath'));\n  pm.expect(b.expiresInSec).to.be.above(0);"),
    ],
  }),
  R('14.6 URL firmada sin parametro path -> 400', 'GET', '/storage/signed-url', { as: 'owner', tests: [T.status(400)] }),
  R('14.7 URL firmada de una ruta de otro negocio -> 403', 'GET', '/storage/signed-url', {
    as: 'owner',
    query: [{ key: 'path', value: '{{tenantBId}}/postman/archivo-ajeno.png' }],
    tests: [T.status(403), T.errShape()],
  }),
  R('14.8 URL firmada sin token -> 401', 'GET', '/storage/signed-url', { query: [{ key: 'path', value: 'x/y.png' }], tests: [T.status(401)] }),
  R('14.9 Archivo local inexistente -> 404', 'GET', '/storage/files/tenant-x/carpeta/inexistente.png', { tests: [T.status(404)] }),
]);

// ---------------------------------------------------------------------------
// 15 - Aislamiento multi-tenant (Negocio B intenta acceder a datos de A)
// ---------------------------------------------------------------------------

const isolation = (name, method, path, extra = {}) =>
  R(name, method, path, {
    as: 'b',
    tests: [T.status(404), T.errShape()],
    ...extra,
  });

const folderIsolation = F('15 - Aislamiento multi-tenant (BE-05)', 'El Negocio B autenticado no puede ver ni modificar recursos del Negocio A: debe recibir 404 o listas vacias.', [
  R('15.1 B lista clientes: no ve los de A', 'GET', '/customers', {
    as: 'b',
    tests: [T.status(200), T.check('Lista vacia', "  const b = json();\n  pm.expect(b.total).to.eql(0);\n  pm.expect(b.data).to.have.length(0);")],
  }),
  R('15.2 B lista productos: no ve los de A', 'GET', '/products', {
    as: 'b',
    tests: [T.status(200), T.check('Lista vacia', "  pm.expect(json().meta.total).to.eql(0);")],
  }),
  R('15.3 B lista ventas: no ve las de A', 'GET', '/sales', {
    as: 'b',
    tests: [T.status(200), T.check('Lista vacia', "  pm.expect(json().meta.total).to.eql(0);")],
  }),
  R('15.4 B lista citas: no ve las de A', 'GET', '/appointments', {
    as: 'b',
    tests: [T.status(200), T.check('Lista vacia', "  pm.expect(json().meta.total).to.eql(0);")],
  }),
  isolation('15.5 B lee cliente de A -> 404', 'GET', '/customers/{{customerId}}'),
  isolation('15.6 B modifica cliente de A -> 404', 'PATCH', '/customers/{{customerId}}', { json: { notes: 'hackeado' } }),
  isolation('15.7 B elimina cliente de A -> 404', 'DELETE', '/customers/{{customerId}}'),
  isolation('15.8 B ve timeline de cliente de A -> 404', 'GET', '/customers/{{customerId}}/timeline'),
  isolation('15.9 B lee producto de A -> 404', 'GET', '/products/{{productId}}'),
  isolation('15.10 B modifica producto de A -> 404', 'PATCH', '/products/{{productId}}', { json: { name: 'hackeado' } }),
  isolation('15.11 B lee venta de A -> 404', 'GET', '/sales/{{saleId}}'),
  isolation('15.12 B lee cita de A -> 404', 'GET', '/appointments/{{appointmentId}}'),
  isolation('15.13 B cambia estado de cita de A -> 404', 'PATCH', '/appointments/{{appointmentId}}/status', { json: { status: 'CANCELLED' } }),
  isolation('15.14 B lee servicio de A -> 404', 'GET', '/services/{{serviceId}}'),
  isolation('15.15 B modifica recurso de A -> 404', 'PATCH', '/resources/{{resourceId}}', { json: { name: 'hackeado' } }),
  isolation('15.16 B cambia horarios de recurso de A -> 404', 'PUT', '/resources/{{resourceId}}/hours', { json: { workingHours: WEEK } }),
  isolation('15.17 B lee regla de descuento de A -> 404', 'GET', '/discount-rules/{{ruleId2}}'),
  R('15.18 B no puede crear cita con cliente/recurso de A -> 404', 'POST', '/appointments', {
    as: 'b',
    json: { customerId: '{{customerId}}', resourceId: '{{resourceId}}', serviceId: '{{serviceId}}', startAt: '{{apptStart2}}' },
    tests: [T.status(404)],
  }),
  R('15.19 B no puede vender productos de A -> 404', 'POST', '/sales', {
    as: 'b',
    json: { paymentMethod: 'CASH', items: [{ productId: '{{productId2}}', quantity: 1 }] },
    tests: [T.status(404)],
  }),
  R('15.20 B no puede firmar archivos de A -> 403', 'GET', '/storage/signed-url', {
    as: 'b',
    query: [{ key: 'path', value: '{{uploadedPath}}' }],
    tests: [T.status(403)],
  }),
  R('15.21 El perfil de B pertenece solo a B', 'GET', '/tenant/profile', {
    as: 'b',
    tests: [T.status(200), T.check('Tenant distinto de A', "  const b = json();\n  pm.expect(b.id).to.eql(getVar('tenantBId'));\n  pm.expect(b.id).to.not.eql(getVar('tenantId'));\n  pm.expect(b.onboardingCompleted).to.eql(false);")],
  }),
]);

// ---------------------------------------------------------------------------
// 16 - Autorizacion: sin token, planes y roles
// ---------------------------------------------------------------------------

const protectedEndpoints = [
  ['GET', '/auth/me'],
  ['GET', '/plans/usage'],
  ['GET', '/security/sessions'],
  ['GET', '/security/audit-logs'],
  ['GET', '/onboarding/templates'],
  ['POST', '/onboarding/complete'],
  ['GET', '/tenant/profile'],
  ['PATCH', '/tenant/profile'],
  ['GET', '/resources'],
  ['POST', '/resources'],
  ['GET', '/resources/staff'],
  ['GET', '/services'],
  ['POST', '/services'],
  ['GET', '/customers'],
  ['POST', '/customers'],
  ['GET', '/appointments'],
  ['POST', '/appointments'],
  ['GET', '/appointments/free-slots'],
  ['GET', '/products'],
  ['POST', '/products'],
  ['GET', '/products/low-stock'],
  ['GET', '/discount-rules'],
  ['POST', '/discount-rules'],
  ['GET', '/sales'],
  ['POST', '/sales'],
  ['GET', '/sales/summary'],
  ['GET', '/whatsapp/channel'],
  ['PUT', '/whatsapp/channel'],
  ['POST', '/whatsapp/templates/sync'],
  ['POST', '/whatsapp/test-send'],
  ['GET', '/integrations/google-calendar/auth-url'],
  ['GET', '/integrations/google-calendar/connections'],
  ['POST', '/integrations/google-calendar/sync'],
];

const folderAuthorization = F('16 - Autorizacion: JWT, planes y roles', 'Todos los endpoints protegidos rechazan peticiones sin token; el plan FREE bloquea funciones PRO/BASIC y SUPER_ADMIN no opera datos de un negocio.', [
  ...protectedEndpoints.map(([m, p], i) =>
    R(`16.${i + 1} Sin token: ${m} ${p} -> 401`, m, p, {
      json: ['POST', 'PUT', 'PATCH'].includes(m) ? {} : undefined,
      tests: [T.status(401)],
    }),
  ),
  R('16.100 Plan FREE: WhatsApp requiere plan superior -> 403', 'GET', '/whatsapp/channel', {
    as: 'owner',
    tests: [T.status(403), T.planLimit(), T.check('Feature whatsapp_automation', "  pm.expect(json().feature).to.eql('whatsapp_automation');")],
  }),
  R('16.101 Plan FREE: configurar canal WhatsApp -> 403', 'PUT', '/whatsapp/channel', {
    as: 'owner',
    json: { phoneNumberId: '123456789012345', wabaId: '123456789012345', accessToken: 'token-de-prueba-0123456789' },
    tests: [T.status(403), T.planLimit()],
  }),
  R('16.102 Plan FREE: Google Calendar requiere plan superior -> 403', 'GET', '/integrations/google-calendar/auth-url', {
    as: 'owner',
    tests: [T.status(403), T.planLimit(), T.check('Feature google_calendar', "  pm.expect(json().feature).to.eql('google_calendar');")],
  }),
  R('16.103 Plan FREE: conexiones de Google Calendar -> 403', 'GET', '/integrations/google-calendar/connections', { as: 'owner', tests: [T.status(403)] }),
  R('16.104 Login SUPER_ADMIN (semilla)', 'POST', '/auth/login', {
    json: { email: '{{superAdminEmail}}', password: '{{superAdminPassword}}' },
    maxMs: 25000,
    tests: [
      T.statusIn([200, 401]),
      'if (pm.response.code === 200) { setVar("tokenAdmin", json().accessToken); }',
    ],
  }),
  R('16.105 SUPER_ADMIN puede consultar plantillas de onboarding', 'GET', '/onboarding/templates', {
    as: 'admin',
    pre: skipUnless("getVar('tokenAdmin')", 'SUPER_ADMIN semilla no disponible'),
    tests: [T.status(200)],
  }),
  R('16.106 SUPER_ADMIN no opera datos de negocio (clientes) -> 400/403', 'GET', '/customers', {
    as: 'admin',
    pre: skipUnless("getVar('tokenAdmin')", 'SUPER_ADMIN semilla no disponible'),
    tests: [T.statusIn([400, 403])],
  }),
]);

// ---------------------------------------------------------------------------
// 17 - Plan PRO (cuenta semilla) + integraciones reales (opcionales)
// ---------------------------------------------------------------------------

const proOnly = (extraFlag) => skipUnless(`getVar('tokenPro')${extraFlag ? ' && ' + extraFlag : ''}`, extraFlag ? 'Bandera desactivada o login PRO no disponible' : 'Login PRO semilla no disponible');

const folderPro = F('17 - Plan PRO (cuenta semilla) e integraciones', 'Usa la cuenta semilla barberia@empleadodigital.local (PRO). Los flujos que crean datos reales o llaman a Meta/Google estan desactivados por defecto mediante banderas del entorno.', [
  R('17.1 Login owner PRO (semilla)', 'POST', '/auth/login', {
    json: { email: '{{proOwnerEmail}}', password: '{{proOwnerPassword}}' },
    maxMs: 25000,
    tests: [
      T.statusIn([200, 401]),
      'if (pm.response.code === 200) { setVar("tokenPro", json().accessToken); }',
    ],
  }),
  R('17.2 Uso del plan: PRO', 'GET', '/plans/usage', {
    as: 'pro',
    pre: proOnly(),
    tests: [T.status(200), T.check('Plan PRO', "  pm.expect(json().plan.code).to.eql('PRO');")],
  }),
  R('17.3 Listar colaboradores STAFF (PRO)', 'GET', '/resources/staff', {
    as: 'pro',
    pre: proOnly(),
    tests: [T.status(200), T.check('Arreglo', "  pm.expect(json()).to.be.an('array');")],
  }),
  R('17.4 WhatsApp: consultar canal (200 configurado / 404 sin configurar)', 'GET', '/whatsapp/channel', {
    as: 'pro',
    pre: proOnly(),
    tests: [
      T.statusIn([200, 404]),
      'if (pm.response.code === 200) { pm.test("Nunca expone el token", () => { const t = JSON.stringify(json()); pm.expect(t).to.not.include("encryptedAccessToken"); pm.expect(t).to.not.include("accessToken"); pm.expect(json().hasAccessToken).to.eql(true); }); }',
    ],
  }),
  R('17.5 WhatsApp: PUT canal con cuerpo invalido -> 400', 'PUT', '/whatsapp/channel', {
    as: 'pro',
    json: { phoneNumberId: '1' },
    pre: proOnly(),
    tests: [T.status(400)],
  }),
  R('17.6 Google Calendar: URL de autorizacion OAuth2', 'GET', '/integrations/google-calendar/auth-url', {
    as: 'pro',
    pre: proOnly(),
    tests: [
      T.status(200),
      T.check('URL de Google con state firmado', "  const b = json();\n  pm.expect(b.url).to.include('accounts.google.com');\n  pm.expect(b.url).to.include('calendar');\n  pm.expect(b.state).to.include('.');"),
    ],
  }),
  R('17.7 Google Calendar: listar conexiones', 'GET', '/integrations/google-calendar/connections', {
    as: 'pro',
    pre: proOnly(),
    tests: [
      T.status(200),
      T.check('Arreglo sin tokens', "  const b = json();\n  pm.expect(b).to.be.an('array');\n  b.forEach((c) => { pm.expect(c).to.not.have.property('accessTokenEnc'); pm.expect(c).to.not.have.property('refreshTokenEnc'); });"),
    ],
  }),
  R('17.8 Google Calendar: auth-url con recurso inexistente -> 404', 'GET', '/integrations/google-calendar/auth-url', {
    as: 'pro',
    query: [{ key: 'resourceId', value: 'recurso-inexistente' }],
    pre: proOnly(),
    tests: [T.status(404)],
  }),
  R('17.9 Google Calendar: eliminar conexion inexistente -> 404', 'DELETE', '/integrations/google-calendar/connections/conexion-inexistente', {
    as: 'pro',
    pre: proOnly(),
    tests: [T.status(404)],
  }),
  // --- Flujo STAFF (crea datos reales en la cuenta PRO; desactivado por defecto)
  R('17.10 [RUN_PRO_STAFF_FLOW] Listar recursos PRO', 'GET', '/resources', {
    as: 'pro',
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    tests: [T.status(200), T.save('proResourceId', '(Array.isArray(json()) ? json() : json().data)[0].id')],
  }),
  R('17.11 [RUN_PRO_STAFF_FLOW] Crear usuario STAFF vinculado al recurso -> 201', 'POST', '/resources/staff', {
    as: 'pro',
    json: { fullName: 'Staff Postman', email: '{{staffEmail}}', password: 'StaffPass123', resourceId: '{{proResourceId}}' },
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    maxMs: 25000,
    tests: [T.status(201), T.check('STAFF activo', "  const b = json();\n  pm.expect(b.role).to.eql('STAFF');\n  pm.expect(b.resourceId).to.eql(getVar('proResourceId'));"), T.save('staffUserId', 'json().id')],
  }),
  R('17.12 [RUN_PRO_STAFF_FLOW] Correo de STAFF duplicado -> 409', 'POST', '/resources/staff', {
    as: 'pro',
    json: { fullName: 'Staff Duplicado', email: '{{staffEmail}}', password: 'StaffPass123' },
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    maxMs: 25000,
    tests: [T.status(409)],
  }),
  R('17.13 [RUN_PRO_STAFF_FLOW] Login STAFF', 'POST', '/auth/login', {
    json: { email: '{{staffEmail}}', password: 'StaffPass123' },
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    maxMs: 25000,
    tests: [T.status(200), T.check('Rol STAFF', "  pm.expect(json().user.role).to.eql('STAFF');"), T.save('tokenStaff', 'json().accessToken')],
  }),
  R('17.14 [RUN_PRO_STAFF_FLOW] STAFF solo ve su recurso asignado', 'GET', '/resources', {
    as: 'staff',
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    tests: [T.status(200), T.check('Un solo recurso', "  const b = json();\n  const arr = Array.isArray(b) ? b : b.data;\n  pm.expect(arr).to.have.length(1);\n  pm.expect(arr[0].id).to.eql(getVar('proResourceId'));")],
  }),
  R('17.15 [RUN_PRO_STAFF_FLOW] STAFF puede leer clientes', 'GET', '/customers', {
    as: 'staff',
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    tests: [T.status(200)],
  }),
  R('17.16 [RUN_PRO_STAFF_FLOW] STAFF no puede crear clientes -> 403', 'POST', '/customers', {
    as: 'staff',
    json: { fullName: 'Cliente Staff', phone: '5511110000' },
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    tests: [T.status(403), T.errShape()],
  }),
  R('17.17 [RUN_PRO_STAFF_FLOW] STAFF no puede crear recursos -> 403', 'POST', '/resources', {
    as: 'staff',
    json: { name: 'Recurso Staff' },
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    tests: [T.status(403)],
  }),
  R('17.18 [RUN_PRO_STAFF_FLOW] STAFF no ve el resumen de ventas -> 403', 'GET', '/sales/summary', {
    as: 'staff',
    query: [{ key: 'from', value: '{{summaryFrom}}' }, { key: 'to', value: '{{summaryTo}}' }],
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    tests: [T.status(403)],
  }),
  R('17.19 [RUN_PRO_STAFF_FLOW] STAFF no puede gestionar WhatsApp -> 403', 'GET', '/whatsapp/channel', {
    as: 'staff',
    pre: proOnly("getVar('RUN_PRO_STAFF_FLOW') === 'true'"),
    tests: [T.status(403)],
  }),
  // --- Llamadas reales a Meta (requieren credenciales y envian un mensaje real)
  R('17.20 [RUN_REAL_META_CALLS] Guardar canal WhatsApp (verifica contra Meta Graph API)', 'PUT', '/whatsapp/channel', {
    as: 'pro',
    json: { phoneNumberId: '{{metaPhoneNumberId}}', wabaId: '{{metaWabaId}}', accessToken: '{{metaAccessToken}}' },
    pre: proOnly("getVar('RUN_REAL_META_CALLS') === 'true' && getVar('metaAccessToken')"),
    maxMs: 25000,
    tests: [T.status(200), T.check('Token jamas se devuelve', "  const t = JSON.stringify(json());\n  pm.expect(t).to.not.include(getVar('metaAccessToken'));\n  pm.expect(json().hasAccessToken).to.eql(true);")],
  }),
  R('17.21 [RUN_REAL_META_CALLS] Sincronizar plantillas del WABA', 'POST', '/whatsapp/templates/sync', {
    as: 'pro',
    pre: proOnly("getVar('RUN_REAL_META_CALLS') === 'true' && getVar('metaAccessToken')"),
    maxMs: 25000,
    tests: [T.status(201), T.check('Resumen de plantillas clave', "  const b = json();\n  pm.expect(b.totalSynced).to.be.a('number');\n  pm.expect(b.keyTemplates).to.have.property('confirmacion_cita');")],
  }),
  R('17.22 [RUN_REAL_META_CALLS] Enviar mensaje de prueba (hello_world) a metaTestPhone', 'POST', '/whatsapp/test-send', {
    as: 'pro',
    json: { to: '{{metaTestPhone}}', templateName: 'hello_world', languageCode: 'en_US' },
    pre: proOnly("getVar('RUN_REAL_META_CALLS') === 'true' && getVar('metaAccessToken') && getVar('metaTestPhone')"),
    maxMs: 25000,
    tests: [T.status(201), T.check('Mensaje aceptado por Meta', "  const b = json();\n  pm.expect(b.metaMessageId).to.be.a('string');\n  pm.expect(b.deliveryStatus).to.eql('SENT');")],
  }),
]);

// ---------------------------------------------------------------------------
// 18 - Webhooks
// ---------------------------------------------------------------------------

const waPayload = JSON.stringify({
  object: 'whatsapp_business_account',
  entry: [{ id: '0', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '000000000000000' }, statuses: [{ id: 'wamid.POSTMAN_TEST', status: 'read' }] } }] }],
});

const signPre = lines(
  "const secret = getVar('META_APP_SECRET');",
  "const body = pm.request.body.raw;",
  "const sig = CryptoJS.HmacSHA256(body, secret).toString(CryptoJS.enc.Hex);",
  "pm.request.headers.upsert({ key: 'X-Hub-Signature-256', value: 'sha256=' + sig });",
);

const folderWebhooks = F('18 - Webhooks publicos (BE-17, BE-24)', 'Handshake de Meta, verificacion HMAC X-Hub-Signature-256 calculada automaticamente y validacion de webhooks de Google Calendar.', [
  R('18.1 WhatsApp GET: handshake con token correcto devuelve el challenge', 'GET', '/webhooks/whatsapp', {
    query: [{ key: 'hub.mode', value: 'subscribe' }, { key: 'hub.verify_token', value: '{{META_VERIFY_TOKEN}}' }, { key: 'hub.challenge', value: '987654321' }],
    pre: skipUnless("getVar('META_VERIFY_TOKEN')", 'Define META_VERIFY_TOKEN en el entorno'),
    tests: [T.status(200), T.check('Responde el challenge en texto plano', "  pm.expect(pm.response.text()).to.eql('987654321');")],
  }),
  R('18.2 WhatsApp GET: token de verificacion incorrecto -> 403', 'GET', '/webhooks/whatsapp', {
    query: [{ key: 'hub.mode', value: 'subscribe' }, { key: 'hub.verify_token', value: 'token-incorrecto' }, { key: 'hub.challenge', value: '123' }],
    tests: [T.status(403)],
  }),
  R('18.3 WhatsApp GET: sin parametros -> 403', 'GET', '/webhooks/whatsapp', { tests: [T.status(403)] }),
  R('18.4 WhatsApp POST: sin firma -> 401', 'POST', '/webhooks/whatsapp', { json: waPayload, tests: [T.status(401)] }),
  R('18.5 WhatsApp POST: firma HMAC invalida -> 401', 'POST', '/webhooks/whatsapp', {
    json: waPayload,
    headers: [{ key: 'X-Hub-Signature-256', value: 'sha256=0000000000000000000000000000000000000000000000000000000000000000' }],
    tests: [T.status(401), T.errShape()],
  }),
  R('18.6 WhatsApp POST: firma HMAC valida -> 200 {received:true}', 'POST', '/webhooks/whatsapp', {
    json: waPayload,
    pre: lines(skipUnless("getVar('META_APP_SECRET')", 'Define META_APP_SECRET en el entorno'), signPre),
    tests: [T.status(200), T.check('Acuse rapido de recepcion', "  pm.expect(json().received).to.eql(true);\n  pm.expect(pm.response.responseTime).to.be.below(1500);")],
  }),
  R('18.7 Google Calendar webhook: sin encabezados -> 401', 'POST', '/webhooks/google-calendar', { json: {}, tests: [T.status(401)] }),
  R('18.8 Google Calendar webhook: canal desconocido -> 401', 'POST', '/webhooks/google-calendar', {
    json: {},
    headers: [
      { key: 'X-Goog-Channel-ID', value: 'canal-inexistente' },
      { key: 'X-Goog-Channel-Token', value: 'token-falso' },
      { key: 'X-Goog-Resource-State', value: 'exists' },
    ],
    tests: [T.status(401)],
  }),
  R('18.9 Google Calendar callback OAuth2: sin code/state -> 400', 'GET', '/integrations/google-calendar/callback', { tests: [T.status(400)] }),
  R('18.10 Google Calendar callback OAuth2: state con firma invalida -> 400', 'GET', '/integrations/google-calendar/callback', {
    query: [{ key: 'code', value: 'codigo-falso' }, { key: 'state', value: 'datos.firma-invalida' }],
    tests: [T.status(400)],
  }),
  R('18.11 Google Calendar callback: autorizacion rechazada por el usuario -> 400', 'GET', '/integrations/google-calendar/callback', {
    query: [{ key: 'error', value: 'access_denied' }],
    tests: [T.status(400)],
  }),
]);

// ---------------------------------------------------------------------------
// 99 - Cierre
// ---------------------------------------------------------------------------

const folderClose = F('99 - Cierre', 'Verificaciones finales de la corrida.', [
  R('99.1 Uso final del plan FREE: cuotas reflejan los datos creados', 'GET', '/plans/usage', {
    as: 'owner',
    tests: [
      T.status(200),
      T.check('Consumo real', "  const q = json().quotas;\n  pm.expect(q.customers.currentUsage).to.eql(1);\n  pm.expect(q.resources.currentUsage).to.eql(1);\n  pm.expect(q.products.currentUsage).to.eql(1);\n  pm.expect(q.appointmentsMonth.currentUsage).to.be.at.least(1);"),
      "console.log('Corrida finalizada. Datos de prueba: tenants con prefijo PM-Test (limpiar con npm run postman:cleanup).');",
    ],
  }),
]);

// ---------------------------------------------------------------------------
// Ensamblado
// ---------------------------------------------------------------------------

const collection = {
  info: {
    name: 'Empleado Digital - Pruebas automatizadas de API',
    description:
      'Coleccion de pruebas end-to-end para TODOS los endpoints del backend (BE-01 a BE-24). Ejecutala con Collection Runner o newman en orden: las primeras solicitudes crean los datos y guardan tokens e ids en variables que reutilizan las siguientes. Ver postman/README.md.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  event: [
    {
      listen: 'prerequest',
      script: {
        type: 'text/javascript',
        exec: lines(
          "// Pausa configurable entre solicitudes para respetar el rate limit (Throttler).",
          "const delay = parseInt(pm.variables.get('delayMs') || '700', 10);",
          'if (delay > 0) { setTimeout(function () {}, delay); }',
        ).split('\n'),
      },
    },
  ],
  variable: [
    { key: 'baseUrl', value: 'http://localhost:3000/api' },
    { key: 'delayMs', value: '700' },
    { key: 'testPassword', value: 'PostmanPass123' },
    { key: 'RUN_PRO_STAFF_FLOW', value: 'false' },
    { key: 'RUN_REAL_META_CALLS', value: 'false' },
    { key: 'proOwnerEmail', value: 'barberia@empleadodigital.local' },
    { key: 'proOwnerPassword', value: 'Demo123456!' },
    { key: 'superAdminEmail', value: 'admin@empleadodigital.local' },
    { key: 'superAdminPassword', value: 'Admin123456!' },
    { key: 'META_VERIFY_TOKEN', value: '' },
    { key: 'META_APP_SECRET', value: '' },
    { key: 'metaPhoneNumberId', value: '' },
    { key: 'metaWabaId', value: '' },
    { key: 'metaAccessToken', value: '' },
    { key: 'metaTestPhone', value: '' },
  ],
  item: [
    folderSetup,
    folderAuth,
    folderSecurity,
    folderTfa,
    folderPlans,
    folderOnboarding,
    folderTenant,
    folderResources,
    folderServices,
    folderCustomers,
    folderAppointments,
    folderProducts,
    folderRules,
    folderSales,
    folderStorage,
    folderIsolation,
    folderAuthorization,
    folderPro,
    folderWebhooks,
    folderClose,
  ],
};

const environment = {
  id: 'a3f1c7de-1e2b-4c1a-9a55-0b0d4c6e7f01',
  name: 'Empleado Digital - Local',
  values: [
    { key: 'baseUrl', value: 'http://localhost:3000/api', type: 'default', enabled: true },
    { key: 'delayMs', value: '700', type: 'default', enabled: true },
    { key: 'testPassword', value: 'PostmanPass123', type: 'secret', enabled: true },
    { key: 'RUN_PRO_STAFF_FLOW', value: 'false', type: 'default', enabled: true },
    { key: 'RUN_REAL_META_CALLS', value: 'false', type: 'default', enabled: true },
    { key: 'proOwnerEmail', value: 'barberia@empleadodigital.local', type: 'default', enabled: true },
    { key: 'proOwnerPassword', value: 'Demo123456!', type: 'secret', enabled: true },
    { key: 'superAdminEmail', value: 'admin@empleadodigital.local', type: 'default', enabled: true },
    { key: 'superAdminPassword', value: 'Admin123456!', type: 'secret', enabled: true },
    { key: 'META_VERIFY_TOKEN', value: '', type: 'secret', enabled: true },
    { key: 'META_APP_SECRET', value: '', type: 'secret', enabled: true },
    { key: 'metaPhoneNumberId', value: '', type: 'default', enabled: true },
    { key: 'metaWabaId', value: '', type: 'default', enabled: true },
    { key: 'metaAccessToken', value: '', type: 'secret', enabled: true },
    { key: 'metaTestPhone', value: '', type: 'default', enabled: true },
  ],
  _postman_variable_scope: 'environment',
};

// PNG 1x1 valido (67 bytes) y archivo de texto para pruebas negativas de upload
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

mkdirSync(join(HERE, 'assets'), { recursive: true });
writeFileSync(join(HERE, 'assets', 'test-logo.png'), Buffer.from(PNG_BASE64, 'base64'));
writeFileSync(join(HERE, 'assets', 'not-an-image.txt'), 'Este archivo no es una imagen y debe ser rechazado por la validacion de MIME.\n');
writeFileSync(join(HERE, 'EmpleadoDigital.postman_collection.json'), JSON.stringify(collection, null, 2) + '\n');
writeFileSync(join(HERE, 'EmpleadoDigital.local.postman_environment.json'), JSON.stringify(environment, null, 2) + '\n');

let requests = 0;
let tests = 0;
const walk = (items) => {
  for (const it of items) {
    if (it.item) walk(it.item);
    else {
      requests += 1;
      for (const ev of it.event ?? []) {
        if (ev.listen === 'test') tests += ev.script.exec.filter((l) => l.includes('pm.test(')).length;
      }
    }
  }
};
walk(collection.item);
console.log(`Coleccion generada: ${requests} solicitudes, ~${tests} aserciones (pm.test) en ${collection.item.length} carpetas.`);
