# WPM-03C — General del perfil de producto
Fecha: 17/12/2026. Base: `7839bfcf207016d95d2e2c1342490c48b5d06473`.
Alcance: editor General de perfil (identityOnly); conserva contrato de CORE TEST y gate de acceso existente.
Campos editables: name (2–160 caracteres normalizados), description (0–4000; vacío se envía null), categoryId (categoría autorizada o conservación de la actual).
Identificadores: código interno, código de barras y SUNAT en consulta. No se incorporan nuevas escrituras.
Guardar se habilita solo con cambios válidos. Mantener control de concurrencia, validación de respuesta y refresco existentes. No declarar escritura exitosa cuando la respuesta no confirme cambios.
## Certificación física
Abrir producto con sesión válida; no efectuar escrituras reales para revisión estética. En DevTools responsive, comprobar 360, 390, 768, 1024, 1440 y 1920 px: panel completo en móvil, galería y escalas presentes, sin desbordamiento horizontal, formulario de una columna a <=630 px y controles táctiles de 44 px, foco visible, cancelar sin escritura, barra inferior accesible. En entorno autorizado CORE TEST, abrir editor, modificar sin guardar, cambiar de pestaña y volver, comprobar continuidad, cancelar. Las pruebas automatizadas utilizan mocks, no productos reales. Revisión física pendiente de operador.
