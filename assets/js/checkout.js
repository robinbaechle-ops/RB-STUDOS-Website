const SHIPPING = 4.49;
const FREE_SHIPPING_FROM = 50;
const ORDER_EMAIL = "bestellung@studio-rb.net";
const euro = (n) => `${n.toFixed(2).replace(".", ",")} €`;

// Stückpreis immer neu aus der Staffel berechnen: Menge kann sich durch
// mehrfaches Hinzufügen desselben Artikels erhöht haben.
function linePrice(product, item) {
  const qty = item.qty || 1;
  const unit = product.tiers && product.tiers.length ? priceForQty(product, qty) : (item.unitPrice ?? product.price);
  return { qty, unit, total: unit * qty };
}

function renderValues(product, item, list) {
  product.fields.forEach((field) => {
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = `${field.label}: `;
    li.appendChild(strong);
    const value = item.values[field.id];
    if (field.type === "image") {
      if (value) {
        const img = document.createElement("img");
        img.className = "order-thumb";
        img.src = value;
        img.alt = field.label;
        li.appendChild(document.createElement("br"));
        li.appendChild(makeZoomable(img));
      } else {
        li.appendChild(document.createTextNode("kein Foto hochgeladen"));
      }
    } else {
      li.appendChild(document.createTextNode(value ? value : "(leer)"));
    }
    list.appendChild(li);
  });
}

// KI-Vorschau im Warenkorb. Solange die Bestellung über das eigene
// E-Mail-Programm läuft, kann das Bild nicht automatisch angehängt werden,
// deshalb gibt es den Link zum Speichern.
function renderAiPreview(product, item) {
  const figure = document.createElement("figure");
  figure.className = "cart-preview";
  const img = document.createElement("img");
  img.src = item.aiPreviewImage;
  img.alt = `KI-Vorschau: ${product.name}`;
  const caption = document.createElement("figcaption");
  const save = document.createElement("a");
  save.href = item.aiPreviewImage;
  save.download = `KI-Vorschau-${product.id}.jpg`;
  save.textContent = "Bild speichern";
  caption.append("Deine KI-Vorschau · ", save);
  figure.append(makeZoomable(img), caption);
  return figure;
}

function orderText(lines, totals, f) {
  const out = [];
  lines.forEach(({ product, item, price }, i) => {
    out.push(`Artikel ${i + 1}: ${product.name}`);
    out.push(`Menge: ${price.qty} × ${euro(price.unit)} = ${euro(price.total)}`);
    product.fields.filter((fl) => fl.type !== "image").forEach((fl) => out.push(`${fl.label}: ${item.values[fl.id] || "(leer)"}`));
    if (product.fields.some((fl) => fl.type === "image" && item.values[fl.id])) out.push("Foto: bitte als Anhang mitschicken");
    if (item.aiPreviewImage) out.push("KI-Vorschau: bitte als Anhang mitschicken (in der Kasse über „Bild speichern“)");
    out.push("");
  });
  out.push(
    `Zwischensumme: ${euro(totals.sub)}`,
    `Versand: ${euro(totals.ship)}`,
    `Gesamt: ${euro(totals.total)}`,
    `Zahlungsart: ${f.payment.value}`,
    `Lieferung: ${f.delivery.value === "Abholung" ? "Abholung in 79761 Waldshut-Tiengen" : "Versand mit DHL"}`,
    "",
    `${f.firstName.value} ${f.lastName.value}`,
    ...(f.delivery.value === "Abholung" ? [] : [f.company.value, f.street.value, f.street2.value, `${f.zip.value} ${f.city.value}`, f.country.value]),
    f.email.value,
    f.phone.value,
    "",
    `Newsletter: ${f.newsletter.checked ? "ja" : "nein"}`
  );
  return out.join("\n");
}

let checkoutLines = [];
let checkoutTotals = null;

function renderCart(products) {
  checkoutLines = getCart()
    .map((item) => ({ item, product: products[item.productId] }))
    .filter((l) => l.product)
    .map((l) => ({ ...l, price: linePrice(l.product, l.item) }));

  const empty = checkoutLines.length === 0;
  document.getElementById("empty-state").hidden = !empty;
  document.getElementById("order-summary").hidden = empty;
  if (empty) return;

  const list = document.getElementById("cart-items");
  list.innerHTML = "";
  checkoutLines.forEach(({ product, item, price }) => {
    const li = document.createElement("li");
    li.className = "cart-item";
    const head = document.createElement("div");
    head.className = "cart-item-head";
    const name = document.createElement("span");
    name.textContent = `${product.name} · ${price.qty} Stück`;
    const sum = document.createElement("span");
    sum.textContent = euro(price.total);
    head.append(name, sum);
    const values = document.createElement("ul");
    values.className = "cart-item-values";
    renderValues(product, item, values);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "cart-remove";
    remove.textContent = "Entfernen";
    remove.addEventListener("click", () => {
      removeFromCart(item.key);
      renderCart(products);
    });
    li.append(head);
    if (item.aiPreviewImage) li.append(renderAiPreview(product, item));
    li.append(values, remove);
    list.appendChild(li);
  });

  const sub = checkoutLines.reduce((s, l) => s + l.price.total, 0);
  checkoutTotals = { sub, ship: 0, total: sub };
  updateDelivery();
}

function isPickup() {
  const form = document.getElementById("checkout-form");
  return form.delivery && form.delivery.value === "Abholung";
}

// Versand oder Abholung: Versandkosten, Hinweis und Pflichtfelder der Adresse anpassen.
function updateDelivery() {
  if (!checkoutTotals) return;
  const pickup = isPickup();
  const { sub } = checkoutTotals;
  const ship = pickup || sub >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
  checkoutTotals.ship = ship;
  checkoutTotals.total = sub + ship;

  const address = document.getElementById("address-fields");
  address.hidden = pickup;
  address.querySelectorAll("input").forEach((el) => {
    if (pickup && el.required) { el.dataset.required = "1"; el.required = false; }
    if (!pickup && el.dataset.required) el.required = true;
  });

  document.getElementById("ship-label").textContent = pickup ? "Abholung" : "Versand DHL";
  document.getElementById("sum-sub").textContent = euro(sub);
  document.getElementById("sum-ship").textContent = ship ? euro(ship) : "kostenlos";
  document.getElementById("sum-total").textContent = euro(checkoutTotals.total);
  document.getElementById("free-hint").textContent = pickup
    ? "Abholung in 79761 Waldshut-Tiengen, oberhalb der Schwarzlandstraße 9"
    : ship
      ? `Ab ${FREE_SHIPPING_FROM} € versandkostenfrei: dir fehlen noch ${euro(FREE_SHIPPING_FROM - sub)}`
      : "Versandkostenfrei";
}

async function initCheckout() {
  const products = await loadProducts();
  renderCart(products);
  window.addEventListener("storage", (evt) => {
    if (evt.key === CART_KEY) renderCart(products);
  });

  const form = document.getElementById("checkout-form");
  form.querySelectorAll('input[name="delivery"]').forEach((r) => r.addEventListener("change", updateDelivery));
  form.addEventListener("submit", (evt) => {
    evt.preventDefault();
    const error = document.getElementById("form-error");
    if (!form.checkValidity()) {
      error.hidden = false;
      form.reportValidity();
      return;
    }
    error.hidden = true;
    const first = checkoutLines[0].product.name;
    const more = checkoutLines.length > 1 ? ` + ${checkoutLines.length - 1} weitere` : "";
    const subject = `Bestellanfrage: ${first}${more} (${form.lastName.value})`;
    const body = orderText(checkoutLines, checkoutTotals, form);
    window.location.href = `mailto:${ORDER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    const status = document.getElementById("form-status");
    status.hidden = false;
    status.textContent = `Dein E-Mail-Programm sollte sich jetzt öffnen. Bitte die Mail absenden. Falls sich nichts öffnet, schreib an ${ORDER_EMAIL}.`;
  });
}

document.addEventListener("DOMContentLoaded", initCheckout);
