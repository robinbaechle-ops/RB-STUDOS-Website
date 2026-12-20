const SHIPPING = 4.49;
const FREE_SHIPPING_FROM = 50;
const ORDER_EMAIL = "bestellung@studio-rb.net";
const euro = (n) => `${n.toFixed(2).replace(".", ",")} €`;

function renderOrderValues(product, order) {
  const list = document.getElementById("order-values");
  product.fields.forEach((field) => {
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = `${field.label}: `;
    li.appendChild(strong);
    const value = order.values[field.id];
    if (field.type === "image") {
      if (value) {
        const img = document.createElement("img");
        img.className = "order-thumb";
        img.src = value;
        img.alt = field.label;
        li.appendChild(document.createElement("br"));
        li.appendChild(img);
      } else {
        li.appendChild(document.createTextNode("kein Foto hochgeladen"));
      }
    } else {
      li.appendChild(document.createTextNode(value ? value : "(leer)"));
    }
    list.appendChild(li);
  });
}

function orderText(product, order, qty, totals, f) {
  const lines = [
    `Produkt: ${product.name}`,
    `Menge: ${qty}`,
    ...product.fields.filter((fl) => fl.type !== "image").map((fl) => `${fl.label}: ${order.values[fl.id] || "(leer)"}`),
    product.fields.some((fl) => fl.type === "image" && order.values[fl.id]) ? "Foto: bitte als Anhang mitschicken" : null,
    "",
    `Zwischensumme: ${euro(totals.sub)}`,
    `Versand: ${euro(totals.ship)}`,
    `Gesamt: ${euro(totals.total)}`,
    `Zahlungsart: ${f.payment.value}`,
    "",
    `${f.firstName.value} ${f.lastName.value}`,
    f.company.value,
    f.street.value,
    f.street2.value,
    `${f.zip.value} ${f.city.value}`,
    f.country.value,
    f.email.value,
    f.phone.value,
    "",
    `Newsletter: ${f.newsletter.checked ? "ja" : "nein"}`,
  ];
  return lines.filter((l) => l !== null && l !== "" || l === "").join("\n");
}

async function initCheckout() {
  const raw = sessionStorage.getItem("rbstudio-order");
  const order = raw ? JSON.parse(raw) : null;
  const products = await loadProducts();
  const product = order ? products[order.productId] : null;

  if (!order || !product) {
    document.getElementById("empty-state").hidden = false;
    return;
  }

  const qty = order.qty || 1;
  const unitPrice = order.unitPrice !== undefined ? order.unitPrice : product.price;
  const sub = order.totalPrice !== undefined ? order.totalPrice : unitPrice * qty;
  const ship = sub >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
  const totals = { sub, ship, total: sub + ship };

  document.getElementById("order-summary").hidden = false;
  document.getElementById("order-product").textContent = `${product.name} · ${qty} Stück`;
  document.getElementById("sum-sub").textContent = euro(sub);
  document.getElementById("sum-ship").textContent = ship ? euro(ship) : "kostenlos";
  document.getElementById("sum-total").textContent = euro(totals.total);
  document.getElementById("free-hint").textContent = ship
    ? `Ab ${FREE_SHIPPING_FROM} € versandkostenfrei: dir fehlen noch ${euro(FREE_SHIPPING_FROM - sub)}`
    : "Versandkostenfrei";
  renderOrderValues(product, order);

  const form = document.getElementById("checkout-form");
  form.addEventListener("submit", (evt) => {
    evt.preventDefault();
    const error = document.getElementById("form-error");
    if (!form.checkValidity()) {
      error.hidden = false;
      form.reportValidity();
      return;
    }
    error.hidden = true;
    const subject = `Bestellanfrage: ${product.name} (${form.lastName.value})`;
    const body = orderText(product, order, qty, totals, form);
    window.location.href = `mailto:${ORDER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    const status = document.getElementById("form-status");
    status.hidden = false;
    status.textContent = `Dein E-Mail-Programm sollte sich jetzt öffnen. Bitte die Mail absenden. Falls sich nichts öffnet, schreib an ${ORDER_EMAIL}.`;
  });
}

document.addEventListener("DOMContentLoaded", initCheckout);
