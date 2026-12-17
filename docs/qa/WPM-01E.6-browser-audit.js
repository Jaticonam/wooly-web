/* WPM-01E.6 — auditoría física de vistas, ejecución manual en DevTools.
 * Únicos controles accionados: vista, densidad y menú lateral.
 * No ejecuta operaciones comerciales, solicitudes propias ni modifica archivos.
 */
(async () => {
  "use strict";
  const page = document.querySelector(".products-admin-page");
  const shell = document.querySelector(".wooly-admin-shell");
  if (location.pathname.replace(/\/$/, "") !== "/admin" || !page || !shell) {
    throw new Error("Abrir Productos en Wooly Admin con sesión válida.");
  }
  const modes = [
    { name: "Tarjetas", selector: ".product-admin-explorer__grid", item: ".product-admin-card", heading: "h2" },
    { name: "Filas", selector: ".product-admin-explorer__list.is-adaptive", item: ".product-admin-row", heading: "h2" },
    { name: "Tabla", selector: ".product-admin-table.is-professional", item: "tbody tr", heading: ".product-admin-table__title" },
  ];
  const viewGroup = page.querySelector('[aria-label="Vista de productos"]');
  const density = () => page.querySelector('select[aria-label="Densidad de productos"]');
  const sidebar = shell.querySelector(".wooly-admin-shell__collapse");
  const findView = name => [...(viewGroup?.querySelectorAll("button") ?? [])].find(button => button.textContent.trim() === name);
  const currentView = () => [...(viewGroup?.querySelectorAll("button") ?? [])].find(button => button.getAttribute("aria-pressed") === "true")?.textContent.trim();
  const collapsed = () => shell.classList.contains("wooly-admin-shell--collapsed");
  const summary = () => page.querySelector(".products-admin-page__selectionSummary")?.textContent ?? "";
  const filterState = () => [...page.querySelectorAll(".products-toolbar input[type=search], .products-toolbar select:not([aria-label='Densidad de productos']), .products-admin-page__pageSize select")].map(el => el.value);
  const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  async function waitFor(predicate, label) {
    for (let attempt = 0; attempt < 60; attempt++) {
      await settle();
      if (predicate()) return;
    }
    throw new Error("No se confirmó: " + label);
  }
  async function setView(name) {
    const button = findView(name);
    if (!button || button.disabled) throw new Error("Vista no disponible: " + name);
    if (currentView() !== name) button.click();
    await waitFor(() => currentView() === name && !!page.querySelector(modes.find(m => m.name === name).selector), name);
  }
  async function setDensity(value) {
    const select = density();
    if (!select || select.disabled) throw new Error("Densidad no disponible");
    if (select.value !== value) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await waitFor(() => density()?.value === value && !!page.querySelector(modes.find(m => m.name === currentView()).selector + ".is-" + value), "densidad " + value);
  }
  async function setSidebar(value) {
    if (collapsed() !== value) sidebar.click();
    await waitFor(() => collapsed() === value, "sidebar");
  }
  const original = { view: currentView(), density: density()?.value, sidebar: collapsed(), selection: summary(), filters: JSON.stringify(filterState()) };
  if (!original.view || !original.density || !sidebar || !modes.some(m => m.name === original.view && page.querySelector(m.selector))) {
    throw new Error("Catálogo no disponible o versión anterior. No se inició la prueba.");
  }
  const initialMode = modes.find(m => m.name === original.view);
  const identity = mode => [...page.querySelectorAll(mode.selector + " " + mode.item)].map(item => item.querySelector(mode.heading)?.textContent.trim() ?? "");
  const expected = JSON.stringify(identity(initialMode));
  if (expected === "[]") throw new Error("Se necesitan productos visibles.");
  const results = [];
  const overflow = el => el.scrollWidth - el.clientWidth > 2;
  const pass = value => value ? "PASS" : "FAIL";
  let failure = null;
  try {
    for (const sidebarState of [false, true]) {
      await setSidebar(sidebarState);
      for (const mode of modes) {
        await setView(mode.name);
        for (const size of ["comfortable", "compact"]) {
          await setDensity(size);
          const host = page.querySelector(mode.selector);
          const style = getComputedStyle(host);
          const items = [...host.querySelectorAll(mode.item)];
          const tableMode = mode.name === "Tabla";
          const min = Number.parseFloat(style.getPropertyValue(mode.name === "Tarjetas" ? "--wooly-product-grid-min" : "--wooly-product-row-min"));
          const gap = Number.parseFloat(style.columnGap);
          const useful = host.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
          const columns = tableMode ? null : style.gridTemplateColumns.trim().split(/\s+/).filter(x => x !== "none").length;
          const target = tableMode ? null : Math.max(1, Math.floor((useful + gap + 0.5) / (min + gap)));
          const layout = tableMode
            ? !!host.querySelector("table > thead") && !!host.querySelector("table > tbody") && ["auto", "scroll"].includes(style.overflowX)
            : style.display === "grid" && Number.isFinite(target) && columns === target && items.every(item => !overflow(item));
          const firstImage = host.querySelector("img");
          const image = firstImage ? pass(getComputedStyle(firstImage).objectFit === "contain") : "N/A";
          let sticky = "N/A";
          if (tableMode) {
            const header = host.querySelector("th");
            sticky = pass(!!header && getComputedStyle(header).position === "sticky" && getComputedStyle(header).top === "0px");
            if (sticky === "PASS" && host.scrollHeight > host.clientHeight + 30) {
              const oldTop = host.scrollTop;
              host.scrollTop = Math.min(80, host.scrollHeight - host.clientHeight);
              await settle();
              sticky = pass(Math.abs(header.getBoundingClientRect().top - host.getBoundingClientRect().top - host.clientTop) <= 3);
              host.scrollTop = oldTop;
            }
          }
          const stable = summary() === original.selection && JSON.stringify(filterState()) === original.filters && JSON.stringify(identity(mode)) === expected;
          const clean = !overflow(page) && !overflow(document.documentElement) && (tableMode || !overflow(host));
          const result = layout && stable && clean && image !== "FAIL" && sticky !== "FAIL";
          results.push({
            VIEWPORT: window.innerWidth, CONTENEDOR: Math.round(useful), SIDEBAR: sidebarState ? "CONTRAIDO" : "EXPANDIDO",
            VISTA: mode.name, DENSIDAD: size, COLUMNAS: columns ?? "TABLA", ESPERADAS: target ?? "TABLA",
            ELEMENTOS: items.length, LAYOUT: pass(layout), OVERFLOW: pass(clean), ESTADO: pass(stable),
            IMAGEN: image, CABECERA: sticky, RESULT: pass(result),
          });
          if (!result) throw new Error("Primer control fallido: " + mode.name + "/" + size + "/" + (sidebarState ? "contraído" : "expandido"));
        }
      }
    }
  } catch (error) {
    failure = String(error);
  } finally {
    try {
      await setView(original.view);
      await setDensity(original.density);
      await setSidebar(original.sidebar);
    } catch (error) {
      failure = [failure, "Restauración: " + String(error)].filter(Boolean).join(" | ");
    }
  }
  const restored = currentView() === original.view && density()?.value === original.density && collapsed() === original.sidebar && summary() === original.selection && JSON.stringify(filterState()) === original.filters;
  console.table(results);
  const report = {
    ORDEN: "WPM-01E.6",
    VIEWPORT: window.innerWidth,
    CONTROLES: results.length + "/12",
    PASS: results.filter(row => row.RESULT === "PASS").length,
    FAIL: results.filter(row => row.RESULT === "FAIL").length,
    RESTAURACION: pass(restored),
    REVISION_MANUAL: "PENDING",
    RESULT: !failure && restored && results.length === 12 ? "BROWSER_LAYOUT_PASS" : "BLOCK",
    ERROR: failure,
  };
  console.log(JSON.stringify(report, null, 2));
  return report;
})();
