# DeadSector

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.3.0.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Publicar en GitHub Pages

El workflow de GitHub Actions en `.github/workflows/deploy.yml` compila y publica la aplicación al subir cambios a `main` o `master`, o al ejecutarlo manualmente desde la pestaña **Actions**.

En GitHub, abre **Settings > Pages** y selecciona **GitHub Actions** como método de publicación. Cuando termine el workflow, la URL de Pages aparecerá en esa sección. El build configura automáticamente la ruta base para repositorios de proyecto y repositorios `usuario.github.io`.

## Multijugador con Neon Data API

La aplicación realiza peticiones REST desde el navegador a la tabla `games`. Para configurar el endpoint, copia la URL de **Data API** de la consola de Neon (incluye `/rest/v1`) en `neonApiUrl` de `src/environments/environment.ts`.

Aunque el nombre del ajuste existente sea `neonApiKey`, el valor debe ser un **JWT válido emitido por un proveedor de autenticación** compatible con la Data API; el cliente lo envía en `Authorization: Bearer ...` y `apikey`. Un JWT puede caducar; la aplicación actualmente no implementa inicio de sesión ni renovación automática. No pegues una Neon API key de administración, una cadena de conexión PostgreSQL, una contraseña ni el secreto de firma del JWT: todo lo incluido en el frontend es visible para sus usuarios. Las peticiones también incluyen `x-room-code` con el código de sala en mayúsculas para que una política RLS pueda usarlo como dato de contexto.

### Esquema de la tabla

Ejecuta el esquema requerido en el SQL Editor de Neon y habilita RLS:

```sql
CREATE TABLE games (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code VARCHAR(10) UNIQUE NOT NULL,
  version INT NOT NULL DEFAULT 1,
  players JSONB NOT NULL DEFAULT '[]'::jsonb,
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE games ENABLE ROW LEVEL SECURITY;
```

Tras crear o modificar la tabla, refresca la caché del esquema de Data API desde la consola de Neon. La API también requiere que el rol PostgreSQL indicado por el claim `role` del JWT tenga permisos de tabla; la autorización de filas debe definirse mediante políticas RLS.

**`x-room-code` no es una credencial ni demuestra que el jugador pertenezca a la sala.** Cualquier cliente puede enviar o cambiar esa cabecera. RLS puede leerla como selector/contexto de sala, pero debe además validar la identidad autenticada (`sub` del JWT) y su membresía; una política que confíe únicamente en la cabecera permitiría suplantar otro código. El identificador de jugador de esta aplicación se guarda en `sessionStorage` y no autentica a nadie. Antes de habilitar escrituras para usuarios no confiables, integra autenticación que emita JWT y diseña políticas RLS que validen la identidad y el acceso a cada sala. Sin esas políticas, RLS no permitirá el acceso a la tabla; con permisos indiscriminados, cualquiera podría leer o alterar partidas.

Con la configuración actual tampoco se renueva un JWT automáticamente. Si expira, vuelve a autenticarte o implementa un proveedor de tokens antes de depender de la sincronización.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
