const TIERS = { legendary: "Легендарные", epic: "Эпические", rare: "Рарки", uncommon: "Анкоммонки" };
const CURRENCIES = ["GRAM", "USDT", "KZT"];
const SIGN = { GRAM: "GRAM", USDT: "USDT", KZT: "₸" };
const FIELDS = {
  list: "Я выставляю за",
  buyer: "Покупатель платит",
  hold: "Чистыми на балансе, без вывода",
  out: "Чистыми после вывода на кошелёк",
};
const GETGEMS = "https://getgems.io/collection/EQAbgOgbx3V30umIajSOFFawIREVn-VrEW0DQLiTomP4QfJ4?filter=";

const PRICES_URL = "https://zhan-bot.zhan0-bot.workers.dev/prices"; // обновляется каждую минуту

const $ = id => document.getElementById(id);
const tg = window.Telegram?.WebApp;
const inTelegram = Boolean(tg?.initData);
const hasNativeBack = inTelegram && tg.isVersionAtLeast("6.1");
const saved = key => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };

let data = null, current = null, lastTile = null;
let currency = CURRENCIES.includes(saved("currency")) ? saved("currency") : "GRAM";
let network = saved("network") === null ? 0.01 : Number(saved("network")) || 0;
let sale = { market: "mrkt", field: "list", value: 0 }; // value всегда в GRAM

const rate = c => (c === "GRAM" ? 1 : data?.rates?.[c]);
const digits = (n, c) => (c === "KZT" ? 0 : Math.abs(n) < 1 ? 4 : 2);
const show = (gram, c = currency) => {
  if (!rate(c)) return "курс не загружен";
  const n = gram * rate(c);
  return `${n.toLocaleString("ru-RU", { maximumFractionDigits: digits(n, c) })} ${SIGN[c]}`;
};
const others = gram => CURRENCIES.filter(c => c !== currency).map(c => show(gram, c)).join(" · ");
const when = iso => new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const parse = text => Math.max(0, Number(text.replace(/\s/g, "").replace(",", ".")) || 0);

function link(market, model, offer) {
  if (market === "mrkt") return "https://t.me/mrkt/app";
  if (market === "portals") return "https://t.me/portals/market";
  if (market === "telegram") return offer ? `https://t.me/nft/CreamyBowl-${offer.number}` : null;
  return GETGEMS + encodeURIComponent(JSON.stringify({
    sort: "PriceAsc", saleType: "all", q: "", attributes: { Model: [model.name] }, saleMarketplaces: ["getgems"],
  }));
}
function openLink(event) {
  const a = event.target.closest("a");
  if (!a || !inTelegram) return;
  event.preventDefault();
  if (a.href.startsWith("https://t.me/")) tg.openTelegramLink(a.href);
  else tg.openLink(a.href);
}

function offerRow(market, model) {
  const offer = model.offers[market];
  const url = link(market, model, offer);
  let price;
  if (offer) {
    const r = calculate(market, "buyer", offer.price, network);
    price = `<b>${show(offer.price)}</b><small>${others(offer.price)}</small>
      <small>выставлено за ${show(r.list)}</small><small>продавец получит ${show(r.hold)}</small>`;
  } else {
    price = `<small>${offer === null ? "лотов не найдено" : "пока нет данных"}</small>`;
  }
  const about = offer ? `<small>${offer.stars ? `${offer.stars.toLocaleString("ru-RU")} Stars, ` : ""}${when(offer.seen)}</small>` : "";
  const body = `<span><b>${FEES[market].title}${url ? " ↗" : ""}</b>${about}</span><span>${price}</span>`;
  return url ? `<a class="offer" href="${url}" target="_blank" rel="noopener">${body}</a>` : `<div class="offer">${body}</div>`;
}
const art = m => `<span class="art"><img src="img/${m.slug}.webp" alt="" width="512" height="512" loading="lazy"></span>`;
const floor = m => Math.min(...Object.values(m.offers).filter(Boolean).map(o => o.price));

function segments(id, items, active, pick) {
  $(id).replaceChildren(...items.map(([key, title]) => {
    const b = document.createElement("button");
    b.textContent = title;
    b.setAttribute("aria-pressed", key === active);
    b.onclick = () => pick(key);
    return b;
  }));
}

function renderHome() {
  $("updated").textContent = `Обновлено ${when(data.updated)}. 1 GRAM = ${show(1, "USDT")} = ${rate("KZT") ? rate("KZT").toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " ₸" : "нет курса"}`;
  if (!$("tiers").children.length) {
    for (const [tier, title] of Object.entries(TIERS)) {
      const box = document.createElement("div");
      box.className = tier;
      box.innerHTML = `<h2 class="tier">${title}</h2><div class="grid"></div>`;
      for (const m of data.models.filter(m => m.tier === tier)) {
        const b = document.createElement("button");
        b.className = "tile";
        b.dataset.slug = m.slug;
        b.innerHTML = `${art(m)}<span class="name">${m.name}</span><span class="from"></span>`;
        b.onclick = () => openModel(m.slug, b);
        box.lastChild.append(b);
      }
      $("tiers").append(box);
    }
  }
  for (const m of data.models) {
    const min = floor(m);
    document.querySelector(`[data-slug="${m.slug}"] .from`).textContent = Number.isFinite(min) ? `от ${show(min)}` : "нет лотов";
  }
}

function renderModel() {
  $("markets").innerHTML = ["mrkt", "portals", "getgems"].map(k => offerRow(k, current)).join("");
  $("tgshop").innerHTML = offerRow("telegram", current);
}

function renderCalc() {
  const fee = FEES[sale.market];
  segments("market", Object.entries(FEES).map(([k, f]) => [k, f.title]), sale.market, key => {
    if (FEES[key].direct && sale.field === "hold") sale.field = "out";
    sale.market = key;
    renderCalc();
  });
  const fields = Object.entries(FIELDS).filter(([k]) => !(fee.direct && k === "hold"))
    .map(([k, t]) => [k, fee.direct && k === "out" ? "Чистыми сразу на кошелёк" : t]);
  if (!fee.direct) fields.push(["network", "Комиссия сети за вывод"]);
  $("calc").innerHTML = fields.map(([key, title]) => `<label class="field"><span>${title}</span>
    <span class="box"><input id="f-${key}" inputmode="decimal" autocomplete="off"><i>${SIGN[currency]}</i></span>
    <small id="o-${key}"></small></label>`).join("");
  for (const [key] of fields) {
    $(`f-${key}`).oninput = e => {
      const gram = parse(e.target.value) / (rate(currency) || 1);
      if (key === "network") { network = gram; save("network", gram); }
      else { sale.field = key; sale.value = gram; }
      fillCalc(key);
    };
    $(`f-${key}`).disabled = !rate(currency);
  }
  const percent = n => `${n * 100}%`;
  $("feenote").textContent = `${fee.title}: ${fee.buyer ? `покупатель платит на ${percent(fee.buyer)} больше` : "покупатель платит вашу цену"}, ${
    fee.seller ? `с продавца берут ${percent(fee.seller)}` : "с продавца комиссии нет"}.${
    fee.direct ? " Деньги приходят сразу на кошелёк." : " Комиссию сети за вывод можно поменять."}`;
  fillCalc(null);
}
function fillCalc(typing) {
  const r = { ...calculate(sale.market, sale.field, sale.value, network), network };
  for (const [key, gram] of Object.entries(r)) {
    const input = $(`f-${key}`);
    if (!input) continue;
    const n = gram * (rate(currency) || 0);
    if (key !== typing) input.value = String(Number(n.toFixed(digits(n, currency)))).replace(".", ",");
    $(`o-${key}`).textContent = others(gram);
  }
}

function openModel(slug, tile) {
  lastTile = tile;
  current = data.models.find(m => m.slug === slug);
  const market = Object.keys(FEES).filter(k => current.offers[k])
    .sort((a, b) => current.offers[a].price - current.offers[b].price)[0] || "mrkt";
  sale = { market, field: "buyer", value: current.offers[market]?.price || 0 };
  $("section").className = current.tier;
  $("art").innerHTML = art(current);
  $("title").textContent = current.name;
  $("tiername").textContent = `Creamy Bowl, ${TIERS[current.tier].toLowerCase()}`;
  renderModel();
  renderCalc();
  $("home").hidden = true;
  $("section").hidden = false;
  if (hasNativeBack) tg.BackButton.show();
  scrollTo(0, 0);
  $("title").focus({ preventScroll: true });
}
function goHome() {
  current = null;
  $("section").hidden = true;
  $("home").hidden = false;
  if (hasNativeBack) tg.BackButton.hide();
  lastTile?.scrollIntoView({ block: "center" });
  lastTile?.focus({ preventScroll: true });
}

function setCurrency(c) {
  currency = c;
  save("currency", c);
  segments("currency", CURRENCIES.map(x => [x, x === "KZT" ? "Тенге" : x]), c, setCurrency);
  if (!data) return;
  renderHome();
  if (current) { renderModel(); renderCalc(); }
}
const getJson = async url => {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(r.status);
  return r.json();
};
async function load() {
  try {
    data = await getJson(PRICES_URL);
  } catch {
    // Живой источник не ответил: при первом открытии берём запасную копию
    if (!data) data = await getJson("prices.json").catch(() => null);
    if (!data) $("updated").textContent = "Не удалось загрузить цены. Проверьте интернет и откройте приложение ещё раз.";
    if (!data) return;
  }
  renderHome();
  if (current) {
    current = data.models.find(m => m.slug === current.slug);
    renderModel(); // поля калькулятора не трогаем, чтобы не сбить ввод
  }
}

$("back").onclick = goHome;
$("back").hidden = hasNativeBack;
$("section").addEventListener("click", openLink);
if (inTelegram) {
  tg.ready();
  tg.expand();
  if (tg.isVersionAtLeast("6.1")) {
    tg.setHeaderColor("#171922");
    tg.setBackgroundColor("#171922");
    tg.BackButton.onClick(goHome);
  }
}
setCurrency(currency);
load();
setInterval(load, 20000);
document.addEventListener("visibilitychange", () => document.hidden || load());
