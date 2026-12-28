// PayPal-Zahlung in der Kasse. Die Client-ID ist öffentlich (sie steht in
// jedem PayPal-Button im Netz); das Secret gehört NIE in diese Datei.
// Leer = PayPal aus, die Kasse läuft weiter über „Bestellanfrage senden“.
const PAYPAL_CLIENT_ID = "BAAPtJKCodQR7ynQ2mOYayGBcVO1BwthyusuP8YuxKWzUXlecH0NflXMOPKqI9MAAcbJuL6EiuFuWwmgZA";

const money = (n) => n.toFixed(2);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function loadPayPalSdk() {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(PAYPAL_CLIENT_ID)}&currency=EUR&intent=capture&locale=de_DE&components=buttons&disable-funding=venmo`;
    s.onload = () => resolve(window.paypal);
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

// Artikel mit ihren Angaben (Gravurtext usw.) für die PayPal-Bestellung.
// PayPal erlaubt pro Artikel 127 Zeichen Name und Beschreibung.
function paypalItems(lines) {
  return lines.map(({ product, item, price }) => {
    const details = product.fields
      .filter((fl) => fl.type !== "image" && item.values[fl.id])
      .map((fl) => `${fl.label}: ${item.values[fl.id]}`)
      .join(" | ");
    return {
      name: cut(product.name, 127),
      description: cut(details || "ohne Angaben", 127),
      quantity: String(price.qty),
      unit_amount: { currency_code: "EUR", value: money(price.unit) },
      category: "PHYSICAL_GOODS",
    };
  });
}

// Bestellung im Browser anlegen. express = Name und Adresse kommen aus dem
// PayPal-Konto; sonst aus dem Formular.
function paypalOrder(form, express) {
  const lines = checkoutLines;
  const t = checkoutTotals;
  // Bei mehreren Stück kann unit * qty Rundungsreste haben: Zwischensumme
  // aus den Artikeln berechnen, damit PayPal die Summe akzeptiert.
  const items = paypalItems(lines);
  const itemTotal = items.reduce((s, it) => s + Number(it.unit_amount.value) * Number(it.quantity), 0);
  const total = itemTotal + t.ship;
  const pickup = isPickup();
  const unit = {
    description: "Studio RB Bestellung",
    items,
    amount: {
      currency_code: "EUR",
      value: money(total),
      breakdown: {
        item_total: { currency_code: "EUR", value: money(itemTotal) },
        shipping: { currency_code: "EUR", value: money(t.ship) },
      },
    },
  };
  let shippingPreference = pickup ? "NO_SHIPPING" : "GET_FROM_FILE";
  if (!express && !pickup) {
    shippingPreference = "SET_PROVIDED_ADDRESS";
    unit.shipping = {
      name: { full_name: `${form.firstName.value} ${form.lastName.value}`.trim() },
      address: {
        address_line_1: form.street.value,
        address_line_2: form.street2.value || undefined,
        postal_code: form.zip.value,
        admin_area_2: form.city.value,
        country_code: { Deutschland: "DE", Österreich: "AT", Schweiz: "CH" }[form.country.value] || "DE",
      },
    };
  }
  return {
    intent: "CAPTURE",
    purchase_units: [unit],
    application_context: {
      brand_name: "Studio RB",
      locale: "de-DE",
      shipping_preference: shippingPreference,
      user_action: "PAY_NOW",
    },
  };
}

function paypalDone(form, capture) {
  const id = capture.purchase_units?.[0]?.payments?.captures?.[0]?.id || capture.id;
  const payer = capture.payer || {};
  const ship = capture.purchase_units?.[0]?.shipping;
  // Express: Formular aus den PayPal-Daten füllen, damit die Bestellmail stimmt.
  if (!form.email.value && payer.email_address) form.email.value = payer.email_address;
  if (!form.lastName.value && payer.name) {
    form.firstName.value = payer.name.given_name || "";
    form.lastName.value = payer.name.surname || "";
  }
  if (ship?.address && !form.street.value) {
    form.street.value = ship.address.address_line_1 || "";
    form.street2.value = ship.address.address_line_2 || "";
    form.zip.value = ship.address.postal_code || "";
    form.city.value = ship.address.admin_area_2 || "";
  }
  form.payment.value = "PayPal";

  const body = `Bezahlt mit PayPal, Transaktion ${id}\n\n${orderText(checkoutLines, checkoutTotals, form)}`;
  const subject = `Bestellung ${id} (${form.lastName.value || "PayPal"})`;
  const mailto = `mailto:${ORDER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const needsFiles = checkoutLines.some(({ product, item }) =>
    item.aiPreviewImage || product.fields.some((fl) => fl.type === "image" && item.values[fl.id]));

  saveCart([]);
  const main = document.querySelector("main.checkout");
  main.innerHTML = "";
  const h = document.createElement("h1");
  h.textContent = "Danke für deine Bestellung!";
  const p = document.createElement("p");
  p.textContent = `Deine Zahlung ist bei uns eingegangen (PayPal-Transaktion ${id}). Wir fertigen deine Bestellung in 3–5 Werktagen und melden uns per E-Mail.`;
  main.append(h, p);
  const p2 = document.createElement("p");
  const a = document.createElement("a");
  a.className = "btn primary";
  a.href = mailto;
  a.textContent = "Bestelldetails an Studio RB senden";
  p2.append(a);
  const hint = document.createElement("p");
  hint.className = "co-muted";
  hint.textContent = needsFiles
    ? "Wichtig: Bitte schick uns die Mail mit deinem Foto bzw. deiner KI-Vorschau als Anhang, damit wir mit der Fertigung starten können."
    : "Damit wir alle Angaben sicher haben, schick uns bitte noch kurz diese Mail. Sie ist schon fertig ausgefüllt.";
  main.append(p2, hint);
  window.scrollTo(0, 0);
}

async function initPayPal() {
  if (!PAYPAL_CLIENT_ID) return;
  const form = document.getElementById("checkout-form");
  const error = document.getElementById("form-error");
  let paypal;
  try {
    paypal = await loadPayPalSdk();
  } catch (e) {
    return; // PayPal nicht erreichbar: Bestellanfrage per Mail bleibt.
  }
  document.body.classList.add("paypal-live");

  const style = { layout: "vertical", color: "gold", shape: "rect", label: "paypal", height: 50, tagline: false };
  const fail = () => {
    error.hidden = false;
    error.textContent = "Die Zahlung hat nicht geklappt. Bitte versuch es noch einmal oder schreib uns an " + ORDER_EMAIL + ".";
  };

  // Express: ohne Formular, Adresse aus PayPal.
  paypal.Buttons({
    style,
    createOrder: (data, actions) => actions.order.create(paypalOrder(form, true)),
    onApprove: (data, actions) => actions.order.capture().then((c) => paypalDone(form, c)),
    onError: fail,
  }).render("#paypal-express");

  // Unten: erst Formular prüfen, dann PayPal öffnen.
  paypal.Buttons({
    style,
    onClick: (data, actions) => {
      if (!form.checkValidity()) {
        error.hidden = false;
        error.textContent = "Bitte fülle alle Pflichtfelder aus.";
        form.reportValidity();
        return actions.reject();
      }
      error.hidden = true;
      return actions.resolve();
    },
    createOrder: (data, actions) => actions.order.create(paypalOrder(form, false)),
    onApprove: (data, actions) => actions.order.capture().then((c) => paypalDone(form, c)),
    onError: fail,
  }).render("#paypal-form");
}

document.addEventListener("DOMContentLoaded", initPayPal);
