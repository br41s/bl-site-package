# Inventario de la flota — uso interno

`manifest.json` es la **fuente de verdad de qué despliegues de bl-site-package
existen**. Dar de alta un cliente nuevo es añadir aquí sus entradas (staging y
producción) en una PR; nada más lo sabe por otro camino. `npm test` valida el
fichero, así que un manifest roto no llega a `main`.

## Campos de cada entrada

| Campo | Qué es |
|---|---|
| `id` | Identificador único del despliegue (`<cliente>-<entorno>`). |
| `name` | Nombre legible para informes. |
| `customer` | Cliente al que pertenece, o `null` para instancias propias. |
| `role` | `reference` (el canario, `cliente.biglobster.top`: un cliente de Site Launch, app `s-he6wun`, que auto-despliega `main` en cada push; ver el paso 5 de `RELEASE.md`), `staging` o `production`. Debe existir exactamente una entrada `reference`. |
| `url` | URL base, sin barra final. |
| `host` | Dónde corre: `coolify`, `plesk-passenger`, … Informativo. |
| `driver` | Cómo se despliega una actualización: `manual` (runbook). Los scripts solo exigen que `host` y `driver` no estén vacíos (`validateManifest` en `scripts/fleet-check.mjs`); ningún valor cambia su comportamiento. |
| `hermes_profile` | Slug del perfil de hermes dedicado a este despliegue (el que crea `provision_bl_client.py`). |
| `password_env` | Variable de entorno de la que `scripts/fleet-check.mjs` lee la contraseña del panel. Nunca se guardan credenciales en este repo. |
| `automation_key_env` | Variable de entorno con la clave de automatización del despliegue (el valor de su `RENTAL_AUTOMATION_KEY`). Hace falta si el login del panel tiene **Turnstile** activo: sin ella el login responde 400 y el despliegue sale como «estado ilegible». La clave solo evita el captcha, nunca la contraseña. Turnstile es obligatorio en toda alta nueva desde el setup (ver `DEPLOY.md`), así que a partir de ahora este campo se rellena para todo despliegue nuevo; los despliegues anteriores a ese cambio pueden seguir sin él si nunca activaron Turnstile. |

## Comprobar la flota

```bash
FLEET_PASSWORD_SHOROBAN_PROD=... FLEET_AUTOMATION_KEY_SHOROBAN_PROD=... node scripts/fleet-check.mjs
```

La clave de automatización solo es necesaria en despliegues con Turnstile en el login —
a partir de ahora, cualquier alta nueva (ver `DEPLOY.md`); antes de ese cambio, solo
Shoroban lo tenía. Es el mismo valor que su variable `RENTAL_AUTOMATION_KEY` en el
servidor, la que ya usan los agentes de hermes para publicar.

Para cada despliegue del manifest comprueba que responde y, si hay credenciales
en el entorno, compara su versión (`GET /api/site/status`) con la última
versión publicada en `main`. Sale con código ≠ 0 si algo está caído o
desactualizado, así que puede encadenarse tras un deploy igual que
`scripts/smoke-test.sh`.

Sin la variable de entorno de un despliegue, ese despliegue solo se comprueba
por disponibilidad (la versión requiere autenticación).

Un despliegue con la protección de acceso del sitio público (`SITE_ACCESS_USER` /
`SITE_ACCESS_PASSWORD`, ver `DEPLOY.md`) no necesita nada más: el script solo habla con
`/api/*`, que queda fuera de esa protección.

El chequeo continuo lo hace el agente de mantenimiento (hermes) con las
credenciales de cada perfil; este script es la vista bajo demanda del operador.

## Historial de rollouts (`rollout-log.jsonl`)

Cada vez que `fleet-check.mjs` confirma por primera vez que un despliegue está
en una versión concreta (`state: ok`), añade una línea a
`fleet/rollout-log.jsonl`:

```json
{"deployment_id":"shoroban-staging","version":"1.0.2","confirmed_at":"2026-08-11T13:02:00.000Z","source":"fleet-check"}
```

Un mismo `(deployment_id, version)` solo se registra una vez, así que correr
el chequeo repetidas veces sobre un despliegue ya al día no genera ruido.
`confirmed_at` es cuándo este script lo *comprobó* por primera vez, no
necesariamente el instante exacto del deploy — el driver `manual` (Plesk) no
deja rastro propio de cuándo se pulsó "Restart App".

Es un fichero versionado (parte del historial del repo, no un log rotable):
sirve para responder "¿cuándo llegó la vX.Y.Z a Shoroban?" sin tener que
rebuscar en esta conversación o en Slack. `npm test` valida que cada línea
tenga forma correcta.
