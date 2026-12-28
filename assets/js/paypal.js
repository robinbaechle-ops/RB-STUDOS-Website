// PayPal-Zahlung in der Kasse. Die Client-ID ist öffentlich (sie steht in
// jedem PayPal-Button im Netz); das Secret gehört NIE in diese Datei.
// Leer = PayPal aus, die Kasse läuft weiter über „Bestellanfrage senden“.
const PAYPAL_CLIENT_ID = "BAAPtJKCodQR7ynQ2mOYayGBcVO1BwthyusuP8YuxKWzUXlecH0NflXMOPKqI9MAAcbJuL6EiuFuWwmgZA";

// Wir versenden nur innerhalb Deutschlands (siehe AGB § 7).
const SHIP_COUNTRY = "DE";

const money = (n) => n.toFixed(2);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function loadPayPalSdk() {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(PAYPAL_CLIENT_ID)}&currency=EUR&intent=capture&locale=de_DE&components=buttons,applepay&disable-funding=venmo`;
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
        country_code: SHIP_COUNTRY,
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

function paypalDone(form, capture, method = "PayPal") {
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

  const body = `Bezahlt mit ${method}, Transaktion ${id}\n\n${orderText(checkoutLines, checkoutTotals, form)}`;
  const subject = `Bestellung ${id} (${form.lastName.value || "PayPal"})`;
  const mailto = `mailto:${ORDER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const needsFiles = checkoutLines.some(({ product, item }) =>
    item.aiPreviewImage || product.fields.some((fl) => fl.type === "image" && item.values[fl.id]));

  // Bestellbestätigung per Mail (über den Worker, prüft die Zahlung bei PayPal).
  fetch("https://ai.studio-rb.net/order-confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      orderId: capture.id,
      email: form.email.value,
      name: `${form.firstName.value} ${form.lastName.value}`.trim(),
      details: orderText(checkoutLines, checkoutTotals, form),
    }),
    keepalive: true,
  }).catch(() => {});

  saveCart([]);
  const main = document.querySelector("main.checkout");
  main.innerHTML = "";
  const h = document.createElement("h1");
  h.textContent = "Danke für deine Bestellung!";
  const p = document.createElement("p");
  p.textContent = `Deine Zahlung ist bei uns eingegangen (PayPal-Transaktion ${id}). Die Bestellbestätigung kommt in wenigen Minuten per E-Mail. Wir fertigen deine Bestellung in 3–5 Werktagen.`;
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
  const svc = document.createElement("p");
  svc.className = "co-muted";
  svc.innerHTML = 'Fragen, Sendungsverfolgung oder Reklamation: <a href="service.html">Kundenservice</a>.';
  main.append(p2, hint, svc);
  window.scrollTo(0, 0);
}

const PAYPAL_SERVER = "https://ai.studio-rb.net/paypal";
// Erst auf true, wenn der Worker mit PAYPAL_CLIENT_SECRET läuft und die
// Domain bei PayPal registriert ist.
const APPLE_PAY_READY = true;

async function paypalServer(path, body) {
  const res = await fetch(`${PAYPAL_SERVER}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || data.message || `Fehler ${res.status}`);
  return data;
}

// Apple Pay (nur Safari auf Apple-Geräten). Name, E-Mail und Adresse kommen
// aus Apple Wallet; die Bestellung legt der Worker bei PayPal an.
async function initApplePay(paypal, form, fail) {
  if (!APPLE_PAY_READY || !window.ApplePaySession || !ApplePaySession.canMakePayments() || !paypal.Applepay) return;
  const applepay = paypal.Applepay();
  let config;
  try {
    config = await applepay.config();
  } catch (e) {
    return;
  }
  if (!config.isEligible) return;

  const box = document.getElementById("applepay-express");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "applepay-btn";
  btn.setAttribute("aria-label", "Mit Apple Pay bezahlen");
  box.append(btn);
  document.body.classList.add("applepay-live");

  btn.addEventListener("click", () => {
    const pickup = isPickup();
    const order = paypalOrder(form, true);
    const unit = order.purchase_units[0];
    const request = {
      countryCode: config.countryCode,
      merchantCapabilities: config.merchantCapabilities,
      supportedNetworks: config.supportedNetworks,
      currencyCode: "EUR",
      requiredBillingContactFields: ["postalAddress"],
      requiredShippingContactFields: pickup ? ["name", "email"] : ["name", "email", "postalAddress"],
      lineItems: [
        { label: "Artikel", amount: unit.amount.breakdown.item_total.value },
        { label: pickup ? "Abholung" : "Versand", amount: unit.amount.breakdown.shipping.value },
      ],
      total: { label: "Studio RB", amount: unit.amount.value, type: "final" },
    };
    const session = new ApplePaySession(4, request);

    session.onvalidatemerchant = (event) => {
      applepay.validateMerchant({ validationUrl: event.validationURL, displayName: "Studio RB" })
        .then((v) => session.completeMerchantValidation(v.merchantSession))
        .catch(() => session.abort());
    };

    session.onpaymentauthorized = async (event) => {
      const c = event.payment.shippingContact || {};
      if (!pickup && c.countryCode && c.countryCode.toUpperCase() !== SHIP_COUNTRY) {
        session.completePayment({
          status: ApplePaySession.STATUS_FAILURE,
          errors: [new ApplePayError("shippingContactInvalid", "countryCode", "Wir versenden nur innerhalb Deutschlands.")],
        });
        return;
      }
      try {
        if (!pickup && c.addressLines) {
          unit.shipping = {
            name: { full_name: `${c.givenName || ""} ${c.familyName || ""}`.trim() },
            address: {
              address_line_1: c.addressLines[0] || "",
              address_line_2: c.addressLines[1] || undefined,
              postal_code: c.postalCode || "",
              admin_area_2: c.locality || "",
              country_code: SHIP_COUNTRY,
            },
          };
        }
        const created = await paypalServer("order", { purchase_units: [unit] });
        await applepay.confirmOrder({ orderId: created.id, token: event.payment.token, billingContact: event.payment.billingContact });
        const capture = await paypalServer("capture", { id: created.id });
        session.completePayment(ApplePaySession.STATUS_SUCCESS);
        if (c.emailAddress && !form.email.value) form.email.value = c.emailAddress;
        if (c.familyName && !form.lastName.value) {
          form.firstName.value = c.givenName || "";
          form.lastName.value = c.familyName;
        }
        if (c.addressLines && !form.street.value) {
          form.street.value = c.addressLines[0] || "";
          form.street2.value = c.addressLines[1] || "";
          form.zip.value = c.postalCode || "";
          form.city.value = c.locality || "";
        }
        paypalDone(form, capture, "Apple Pay");
      } catch (e) {
        session.completePayment(ApplePaySession.STATUS_FAILURE);
        fail();
      }
    };
    session.begin();
  });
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

  // Vor dem Abbuchen das Lieferland prüfen: bei Express kommt die Adresse aus
  // dem PayPal-Konto und kann im Ausland liegen. Ohne capture fließt kein Geld.
  const approve = async (data, actions) => {
    const order = await actions.order.get();
    const country = order.purchase_units?.[0]?.shipping?.address?.country_code;
    if (!isPickup() && country && country !== SHIP_COUNTRY) {
      error.hidden = false;
      error.textContent = "Wir versenden nur innerhalb Deutschlands. Es wurde nichts abgebucht. Bitte wähle bei PayPal eine deutsche Lieferadresse oder hol deine Bestellung selbst ab.";
      error.scrollIntoView({ block: "center" });
      return;
    }
    paypalDone(form, await actions.order.capture());
  };

  // Express: ohne Formular, Adresse aus PayPal.
  paypal.Buttons({
    style,
    createOrder: (data, actions) => actions.order.create(paypalOrder(form, true)),
    onApprove: approve,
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
    onApprove: approve,
    onError: fail,
  }).render("#paypal-form");

  initApplePay(paypal, form, fail);
}

document.addEventListener("DOMContentLoaded", initPayPal);
