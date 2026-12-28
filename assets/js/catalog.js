async function renderCatalog() {
  const grid = document.getElementById("product-grid");
  if (!grid) return;

  const category = grid.dataset.category || null;
  const products = await loadProducts();
  const list = Object.values(products).filter((p) => !category || p.category === category);

  if (list.length === 0) {
    grid.innerHTML = `<p class="empty-catalog">Noch keine Produkte in dieser Kategorie.</p>`;
    return;
  }

  list.forEach((product) => {
    // "ab" nur, wenn es wirklich günstiger geht – und dann immer mit dem
    // niedrigsten möglichen Stückpreis (z. B. Staffelpreis ab 25 Stück).
    const fmt = (n) => `${n.toFixed(2).replace(".", ",")} €`;
    const priceLabel = product.minPrice < product.price
      ? `ab ${fmt(product.minPrice)}`
      : fmt(product.price);

    let stockLabel = "";
    if (product.stock !== null) {
      stockLabel = product.stock > 0
        ? `<p class="stock">Kurzfristig verfügbar: ${product.stock} Stück</p>`
        : `<p class="stock out">Aktuell ausverkauft</p>`;
    }

    const card = document.createElement("article");
    card.className = "product-card";
    card.innerHTML = `
      <a href="product.html?product=${product.id}">
        <img class="thumb" src="${product.thumb}" alt="${product.name}">
      </a>
      ${product.image ? `<button type="button" class="zoom-btn" data-zoom-src="${product.thumb}" data-zoom-alt="${product.name}" aria-label="${product.name}: Bild vergrößern">${ZOOM_ICON}</button>` : ""}
      <div class="body">
        <h2>${product.name}</h2>
        <p class="price">${priceLabel}</p>
        ${stockLabel}
        <p class="desc">${product.desc}</p>
        <a class="btn" href="product.html?product=${product.id}">Nun individualisieren</a>
      </div>
    `;
    grid.appendChild(card);
  });
}

document.addEventListener("DOMContentLoaded", renderCatalog);
