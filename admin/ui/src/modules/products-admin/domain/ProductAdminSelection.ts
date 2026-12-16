export function toggleProductAdminSelection(
  current: ReadonlySet<string>,
  productId: string,
): ReadonlySet<string> {
  const next = new Set(current);

  if (next.has(productId)) {
    next.delete(productId);
  } else {
    next.add(productId);
  }

  return next;
}

export function areAllVisibleProductsSelected(
  current: ReadonlySet<string>,
  visibleProductIds: readonly string[],
): boolean {
  return (
    visibleProductIds.length > 0 &&
    visibleProductIds.every((productId) =>
      current.has(productId),
    )
  );
}

export function toggleVisibleProductAdminSelection(
  current: ReadonlySet<string>,
  visibleProductIds: readonly string[],
): ReadonlySet<string> {
  const next = new Set(current);

  const allVisibleSelected =
    areAllVisibleProductsSelected(
      current,
      visibleProductIds,
    );

  visibleProductIds.forEach((productId) => {
    if (allVisibleSelected) {
      next.delete(productId);
    } else {
      next.add(productId);
    }
  });

  return next;
}

/** Partición disjunta de la selección, independientemente del orden visual. */
export function summarizeProductAdminSelection(
  selected: ReadonlySet<string>,
  filteredIds: readonly string[],
  pageIds: readonly string[],
) {
  const filtered = new Set(filteredIds);
  const page = new Set(pageIds);
  let onPage = 0;
  let otherPages = 0;
  let outsideFilters = 0;
  for (const id of selected) {
    if (page.has(id)) onPage++;
    else if (filtered.has(id)) otherPages++;
    else outsideFilters++;
  }
  return { total: selected.size, onPage, otherPages, outsideFilters };
}
