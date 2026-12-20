// Warenkorb: liegt im localStorage, damit er Seitenwechsel und neue Tabs
// übersteht. Jede Position = ein Artikel mit eigener Menge und eigenen
// Angaben. Die Zahl in der Blase zählt Positionen, nicht Stückzahlen:
// 10 × derselbe Anhänger = 1.
const CART_KEY = "rbstudio-cart";

function getCart() {
  try {
    const list = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

// Gibt false zurück, wenn der Speicher voll ist (z. B. viele große Fotos).
function saveCart(list) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(list));
  } catch (e) {
    return false;
  }
  updateCartBadge();
  return true;
}

function sameCartItem(a, b) {
  return a.productId === b.productId &&
    JSON.stringify(a.values) === JSON.stringify(b.values) &&
    (a.aiPreviewImage || null) === (b.aiPreviewImage || null);
}

// Gleicher Artikel mit gleichen Angaben: nur die Menge erhöhen, keine
// neue Position.
function addToCart(item) {
  const list = getCart();
  const existing = list.find((it) => sameCartItem(it, item));
  if (existing) existing.qty += item.qty;
  else list.push({ ...item, key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` });
  return saveCart(list);
}

function removeFromCart(key) {
  saveCart(getCart().filter((it) => it.key !== key));
}

function cartCount() {
  return getCart().length;
}

function updateCartBadge(bump) {
  const n = cartCount();
  document.querySelectorAll(".cart-link").forEach((link) => {
    const badge = link.querySelector(".cart-badge");
    badge.textContent = n > 99 ? "99+" : String(n);
    badge.hidden = n === 0;
    link.setAttribute("aria-label", n ? `Warenkorb, ${n} Artikel` : "Warenkorb, leer");
    if (bump && n) {
      badge.classList.remove("bump");
      void badge.offsetWidth;
      badge.classList.add("bump");
    }
  });
}

document.addEventListener("DOMContentLoaded", () => updateCartBadge());
// Andere Tabs halten die Zahl aktuell.
window.addEventListener("storage", (evt) => {
  if (evt.key === CART_KEY) updateCartBadge();
});
