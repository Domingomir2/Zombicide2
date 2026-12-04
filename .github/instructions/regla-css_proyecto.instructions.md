---
description: 'Regla estricta de modularidad y límite máximo de 200 líneas en archivos de estilos CSS/SCSS.'
applyTo: '**/*.{css,scss,html,ts}'
---

# Regla de Modularidad y Límite de Líneas en CSS

## Límite estricto de 200 líneas
* **Ningún archivo `.css` o `.scss` debe superar las 200 líneas** (incluyendo selectores, media queries y comentarios).
* Antes de añadir nuevas reglas a una hoja de estilos existente, verifica su longitud actual.

## Refactorización obligatoria al superar el límite
Si una modificación hace que un archivo CSS supere (o esté a punto de superar) las **200 líneas**, **no comprimas ni elimines estilos necesarios**. En su lugar, debes refactorizar siguiendo estos pasos:

1. **Extraer subcomponentes Angular Standalone:** Divide las secciones visuales independientes del componente padre en subcomponentes hijos dedicados (cada uno con su propio `.ts`, `.html` y `.css` de menos de 200 líneas).
2. **Centralizar estilos compartidos:** Mueve variables de color (`--var`), tipografías, botones base, badges y utilidades repetidas a `src/styles.css` (o archivos parciales en `src/styles/`).
3. **Encapsulación limpia:** Mantén en el `.css` de cada componente únicamente las reglas de layout y estilo específicas de su propia plantilla.
