# DeadSector

Aplicación Angular táctica cooperativa.

## Desarrollo

```bash
npm install
npm start
```

Abre `http://localhost:4200/`.

## Build

```bash
npm run build
npm test
```

## Publicar en GitHub Pages

El workflow de GitHub Actions compila y publica la aplicación al subir cambios a `main` o `master`, o al ejecutarlo manualmente desde **Actions**.

En GitHub, abre **Settings > Pages** y selecciona GitHub Actions como fuente.

## Multijugador con Supabase

La aplicación usa Supabase Auth, PostgreSQL, RPC atómicas y Realtime.

Las credenciales públicas están configuradas en `src/environments/environment.ts`:

```typescript
supabaseUrl: 'https://jdoaxfkylgzthymxbvjv.supabase.co',
supabasePublishableKey: 'sb_publishable_1koqbHZNlmTNK2358U2jcg_t3NmV9_H',
```

Aplica la migración antes de usar partidas cooperativas:

```bash
supabase db push
```

La migración está en `supabase/migrations/20261201163000_initial_multiplayer.sql`.

Configura en Supabase:

1. Habilita Email/Contraseña en **Authentication > Providers**.
2. Añade `http://localhost:4200` y el dominio de GitHub Pages a **Authentication > URL Configuration**.
3. Ejecuta la migración.
4. Activa Realtime para `public.games`.

Las tablas quedan protegidas por RLS y no aceptan escrituras directas desde el navegador. Las operaciones de crear sala, unirse, asignar supervivientes y guardar estado se realizan mediante RPC.

Nunca añadas la clave `service_role` al proyecto Angular ni a GitHub Actions.
