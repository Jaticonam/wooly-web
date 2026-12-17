# WPM-01E.6 — Protocolo de homologación de vistas
Fecha: 17/12/2026. Baseline funcional: `404a6b0545355dbf7d48d026c05eec93648595ac`.
Alcance: Productos ADMIN en JUNG-03. Referencia: JDM FE-LAYOUT 2026-12-16, JF-12 Collection Explorer.

## Ejecución física
No instalar dependencias, abrir servidores, compilar, reiniciar, realizar publicaciones ni modificar productos. Abrir /admin en el servidor existente con sesión válida, catálogo disponible y productos visibles. No ejecutar mientras haya operaciones comerciales pendientes.

1. Abrir DevTools, activar dispositivo responsive y ajustar el viewport a 360, 768, 1440 y 1920 px de ancho (altura sugerida 900 px). Usar cada ancho por separado, sin redimensionar durante la ejecución.
2. Pegar el contenido de `docs/qa/WPM-01E.6-browser-audit.js` en la consola. Ejecutar solo el archivo propio revisado.
3. Cada ejecución verifica 12 combinaciones (3 vistas, 2 densidades, 2 estados del sidebar), deteniéndose en el primer fallo. El script usa controles de presentación existentes; restaura vista, densidad y sidebar. La preferencia local puede escribirse temporalmente por las interacciones de la propia aplicación. No envía solicitudes propias ni acciona botones comerciales.
4. Conservar la tabla y el JSON final por ancho. Resultado esperado: 48/48 combinaciones PASS, 4/4 restauraciones PASS. N/A identifica imágenes ausentes o cabecera no aplicable; no equivale a certificación del recurso. En tabla con suficiente contenido, el script comprueba el desplazamiento de la cabecera.
5. Si aparece BLOCK, conservar la evidencia y no continuar con otro ancho hasta evaluar el fallo. No se modifica el código para ocultar resultados.

## Revisión manual independiente
- Contraste y legibilidad real, títulos largos, etiquetas, oferta y precios; fotografía íntegra y estados vacíos.
- Recorrer controles con Tab, activar vistas con teclado, confirmar foco visible. Revisar menú lateral estrecho y panel Columnas (sin desbordamiento del popover).
- Seleccionar un producto de prueba en la interfaz (sin publicar); alternar las tres vistas, confirmar que conserva la selección y deseleccionar. Confirmar que el orden y filtros no cambian.
- Cambiar preferencias de presentación, recargar, comprobar que se restauran y que filtros/selección/página vuelven a su estado inicial. Restituir las preferencias originales. No ejecutar operaciones de escritura en CORE.
- Verificar visualmente columnas y orientación de tarjetas; comprobar scroll horizontal exclusivamente dentro de tabla cuando sea necesario.
- Verificar la interfaz de Campañas sin realizar operaciones comerciales.
- La sonda no demuestra por sí sola WCAG, calidad estética, todos los estados de error o la ausencia de solicitudes ajenas; la aprobación visual corresponde al operador. La revisión del shell móvil legado se mantiene separada si se detecta incumplimiento.

## Cierre
`BROWSER_LAYOUT_PASS` significa verificación parcial de layout en un ancho real. Solo tras 4 anchos, evidencia de revisión manual, regresión local y aprobación de Dirección puede declararse homologación visual completa. Build definitivo pertenece a WPM-01F y no se ejecuta en este lote.
