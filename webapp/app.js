const TIERS = { legendary: "Легендарные", epic: "Эпические", rare: "Рарки", uncommon: "Анкоммонки", common: "Процентные" };
const CURRENCIES = ["GRAM", "USDT", "KZT"];
const SIGN = { GRAM: "GRAM", USDT: "USDT", KZT: "₸" };
const FIELDS = {
  list: "Я выставляю за",
  buyer: "Покупатель платит",
  hold: "Чистыми на балансе, без вывода",
  out: "Чистыми после вывода на кошелёк",
};


const percentOf = m => `${m.percent.toLocaleString("ru-RU")}%`;
const $ = id => document.getElementById(id);
const tg = window.Telegram?.WebApp;
const inTelegram = Boolean(tg?.initData);
const hasNativeBack = inTelegram && tg.isVersionAtLeast("6.1");
const saved = key => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };

let data = null, current = null, lastTile = null;
let view = "models", backdrop = null, fromBackdrop = false;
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
  if (market === "telegram") return offer ? `https://t.me/nft/${APP.slug}-${offer.number}` : null;
  return getgems({ Model: [model.name] }, ["getgems"]);
}
// Без списка маркетов Getgems показывает лоты всех сразу: MRKT, Portals, Telegram и свои
const getgems = (attributes, saleMarketplaces) => `https://getgems.io/collection/${APP.getgems}?filter=` + encodeURIComponent(JSON.stringify({
  sort: "PriceAsc", saleType: "all", q: "", attributes, saleMarketplaces,
}));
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
    price = `<small>${offer === null ? "лотов не найдено" : "цена на маркете"}</small>`;
  }
  const about = offer ? `<small>${offer.stars ? `${offer.stars.toLocaleString("ru-RU")} Stars, ` : ""}${when(offer.seen)}</small>` : "";
  const body = `<span><b>${FEES[market].title}${url ? " ↗" : ""}</b>${about}</span><span>${price}</span>`;
  return url ? `<a class="offer" href="${url}" target="_blank" rel="noopener">${body}</a>` : `<div class="offer">${body}</div>`;
}
const paint = b => `background: radial-gradient(circle, ${b.center}, ${b.edge})`;
const art = (m, b) => `<span class="art"${b ? ` style="${paint(b)}"` : ""}><img src="img/${m.slug}.webp" alt="" width="512" height="512" loading="lazy"></span>`;
const floor = m => Math.min(...Object.values(m.offers).filter(Boolean).map(o => o.price));

// «Сладость»: самый дешёвый лот заметно дешевле следующего такой же модели. Пороги в GRAM.
const SWEET = { one: 67, two: 100, split: 1000, preview: 6 };
const sweetOpen = {};
function sweetness(m) {
  const seen = new Set();
  // Один подарок бывает выставлен сразу на двух маркетах, считаем его один раз по меньшей цене
  const lots = Object.entries(m.offers).filter(([, o]) => o)
    .flatMap(([market, o]) => [o, ...(o.more ?? [])].map(l => ({ market, price: l.price, number: l.number })))
    .sort((a, b) => a.price - b.price)
    .filter(l => !l.number || (!seen.has(l.number) && seen.add(l.number)));
  if (lots.length < 2) return null;
  const gap = lots[1].price - lots[0].price;
  return gap > SWEET.one ? { first: lots[0], next: lots[1], gap, mark: gap > SWEET.two ? "!!" : "!" } : null;
}
const markOf = s => `<span class="mark${s.mark === "!!" ? " big" : ""}" role="img" aria-label="${s.mark === "!!" ? "Очень большая разница" : "Большая разница"}">${s.mark}</span>`;

let sweetDrawn = "";
function renderSweet() {
  const found = data.models.map(m => ({ m, s: sweetness(m) })).filter(x => x.s).sort((a, b) => b.s.gap - a.s.gap);
  const groups = [
    ["high", `Дороже ${SWEET.split} GRAM`, found.filter(x => x.s.first.price >= SWEET.split)],
    ["low", `Дешевле ${SWEET.split} GRAM`, found.filter(x => x.s.first.price < SWEET.split)],
  ];
  const html = `<h2 class="tier rainbow">Сладость</h2>${data.telegramLive ? "" : `<p class="note warn">Лоты ТГ-шопа сейчас старые: новых и только что выставленных здесь может не быть.</p>`}<p class="note">У Portals видна только одна, самая дешёвая цена. Перед покупкой сверьте лоты на маркете.</p>` + groups.map(([key, title, list]) => {
    const shown = sweetOpen[key] ? list : list.slice(0, SWEET.preview);
    const tiles = shown.map(({ m, s }) => `<button class="tile ${m.tier}" data-slug="${m.slug}">${markOf(s)}${art(m)}<span class="name">${m.name}</span>
      ${m.percent ? `<span class="percent">${percentOf(m)}</span>` : ""}<span class="from">от ${show(s.first.price)}</span><span class="gap">следующая дороже на ${show(s.gap)}</span></button>`).join("");
    return `<h3>${title}${list.length ? `: ${list.length}` : ""}</h3>` + (list.length ? `<div class="grid">${tiles}</div>` : `<p class="note">Сейчас таких нет.</p>`)
      + (list.length > SWEET.preview ? `<button class="all" data-group="${key}">${sweetOpen[key] ? "Свернуть" : `Показать все ${list.length}`}</button>` : "");
  }).join("");
  if (html !== sweetDrawn) $("sweet").innerHTML = sweetDrawn = html; // без лишней перерисовки, чтобы картинки не мигали
}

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
  renderSweet();
  $("updated").textContent = `Обновлено ${when(data.updated)}. 1 GRAM = ${show(1, "USDT")} = ${rate("KZT") ? rate("KZT").toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " ₸" : "нет курса"}`;
  if (!$("tiers").children.length) {
    for (const [tier, title] of Object.entries(TIERS)) {
      if (!data.models.some(m => m.tier === tier)) continue;
      const box = document.createElement("div");
      box.className = tier;
      box.innerHTML = `<h2 class="tier">${title}</h2><div class="grid"></div>`;
      for (const m of data.models.filter(m => m.tier === tier)) {
        const b = document.createElement("button");
        b.className = "tile";
        b.dataset.slug = m.slug;
        b.innerHTML = `${art(m)}<span class="name">${m.name}</span>${m.percent ? `<span class="percent">${percentOf(m)}</span>` : ""}<span class="from"></span>`;
        b.onclick = () => openModel(m.slug, b);
        box.lastChild.append(b);
      }
      $("tiers").append(box);
    }
  }
  for (const m of data.models) {
    const min = floor(m);
    document.querySelector(`#tiers [data-slug="${m.slug}"] .from`).textContent = Number.isFinite(min) ? `от ${show(min)}` : m.offers.portals === undefined ? "цена собирается" : "нет лотов";
  }
}

function renderModel() {
  renderLiquidity();
  const s = sweetness(current);
  $("sweetnote").hidden = !s;
  if (s) $("sweetnote").innerHTML = `${markOf(s)}<span><b class="rainbow">Сладость</b>Самая дешёвая: ${show(s.first.price)}, ${FEES[s.first.market].title}.
    Следующая: ${show(s.next.price)}, ${FEES[s.next.market].title}. Разница ${show(s.gap)}.
    <small>${s.first.market === "portals" ? "У Portals видна только самая дешёвая цена, вторая там может быть почти такой же. " : ""}Перед покупкой откройте маркет и сверьте цены.</small></span>`;
  $("markets").innerHTML = ["mrkt", "portals", "getgems"].map(k => offerRow(k, current)).join("");
  $("tgshop").innerHTML = offerRow("telegram", current);
}

// Ликвидность: оборот делим на флор модели плюс 25%. Для модели берём оборот за неделю, для коллекции весь известный.
const LIQUIDITY = { extra: 0.25, days: 7 };
const DAY = 86400e3;
const sales = {}; // продажи по названию модели: undefined ещё грузятся, null не пришли
function weekSales({ at: now, list, truncated }) {
  // Коллекция может быть моложе недели
  const born = data.turnover ? Date.parse(`${data.turnover.from}T00:00:00Z`) : 0;
  const start = Math.max(now - LIQUIDITY.days * DAY, born);
  const all = list.map(([price, at]) => ({ price, at: Date.parse(at) }));
  const recent = all.filter(x => x.at >= start);
  const sum = recent.reduce((total, x) => total + x.price, 0);
  const oldest = Math.min(...all.map(x => x.at));
  const span = Math.max(now - oldest, 3600e3);
  // Источник отдал не все продажи: считаем по темпу тех, что видны
  const guess = truncated && oldest > start;
  return { gram: guess ? sum * (now - start) / span : sum, count: recent.length, guess, span, whole: start > born,
    last: all.length ? new Date(Math.max(...all.map(x => x.at))).toISOString() : null };
}
const scoreRow = (title, notes, score) => `<div class="offer"><span><b>${title}</b>${notes.map(n => `<small>${n}</small>`).join("")}</span><span><b class="score">${score}</b></span></div>`;
const score = n => n.toLocaleString("ru-RU", { maximumFractionDigits: n < 10 ? 2 : 0 });
const dayName = iso => new Date(`${iso}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
function renderLiquidity() {
  const min = floor(current), t = data.turnover, found = sales[current.name];
  $("liquidity").hidden = !Number.isFinite(min);
  if ($("liquidity").hidden) return;
  const base = min * (1 + LIQUIDITY.extra);
  let html;
  if (!found) html = scoreRow("Ликвидность модели", [found === null ? "Источник продаж сейчас занят, сам попробую ещё раз." : "Считаю продажи…"], "");
  else {
    const w = weekSales(found);
    const period = w.whole ? `за ${LIQUIDITY.days} дней` : `с ${dayName(t.from)}`;
    const notes = [`Оборот модели ${period}: ${w.guess ? "≈ " : ""}${show(w.gram)}`];
    if (w.guess) {
      const hours = Math.round(w.span / 3600e3);
      notes.push(`Посчитано по темпу: последние ${w.count} продаж за ${hours < 48 ? `${hours} ч` : `${Math.round(hours / 24)} дн.`}`);
    } else notes.push(`Продаж: ${w.count}`);
    notes.push(w.last ? `Последняя продажа: ${when(w.last)}` : "За 90 дней продаж не было");
    html = scoreRow("Ликвидность модели", notes, `${w.guess ? "≈ " : ""}${score(w.gram / base)}`);
  }
  if (t?.gram > 0) html += scoreRow("Ликвидность коллекции",
    [`Оборот коллекции: ${show(t.gram)}, ${t.from === t.to ? `за ${dayName(t.to)}` : `${dayName(t.from)} – ${dayName(t.to)}`}`], score(t.gram / base));
  $("liquidity").innerHTML = html + `<div class="offer"><small>Оборот делю на флор модели + 25%: ${show(base)}</small></div>`;
}
async function loadSales(name, tries = 4) {
  const found = await getJson(`${APP.api}/sales?${new URLSearchParams({ name })}`).catch(() => null);
  sales[name] = found ?? sales[name] ?? null;
  if (current?.name !== name) return;
  renderLiquidity();
  if (!found && tries > 1) setTimeout(() => current?.name === name && loadSales(name, tries - 1), 20e3);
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

function screen(name) {
  for (const id of ["home", "backdrop", "section"]) $(id).hidden = id !== name;
  if (hasNativeBack) name === "home" ? tg.BackButton.hide() : tg.BackButton.show();
}

// Общий обход доходит до модели раз в несколько минут, поэтому открытую обновляем сразу
async function freshen(name) {
  loadSales(name);
  const m = await getJson(`${APP.api}/model?${new URLSearchParams({ name })}`).catch(() => null);
  if (!m || current?.name !== name) return false;
  data.models[data.models.findIndex(x => x.name === name)] = current = m;
  renderModel();
  return m.age < 90e3;
}

// Кнопка «Обновить цены»: на главной берём последние цены с сервера, внутри модели спрашиваем источник заново
async function refreshPrices(button, status, work, done) {
  button.disabled = true;
  button.textContent = "Обновляю…";
  status.textContent = "";
  const model = current?.name;
  const ok = await work();
  button.disabled = false;
  button.textContent = "Обновить цены";
  if (current?.name !== model) return; // успели перейти на другой экран
  status.textContent = ok ? done
    : "Свежие цены сейчас не пришли, показываю прежние. Попробуйте через минуту.";
}

function openModel(slug, tile, withBackdrop = null) {
  if (!withBackdrop) lastTile = tile;
  fromBackdrop = Boolean(withBackdrop);
  current = data.models.find(m => m.slug === slug);
  const market = Object.keys(FEES).filter(k => current.offers[k])
    .sort((a, b) => current.offers[a].price - current.offers[b].price)[0] || "mrkt";
  sale = { market, field: "buyer", value: current.offers[market]?.price || 0 };
  $("section").className = current.tier;
  $("title").textContent = current.name;
  $("tiername").textContent = `${APP.collection}, ${current.percent ? percentOf(current) : TIERS[current.tier].toLowerCase()}`;
  $("back").textContent = fromBackdrop ? `← Фон ${withBackdrop.name}` : "← Все модели";
  $("refreshedmodel").textContent = "";
  renderModel();
  renderCalc();
  $("pick").value = withBackdrop?.name ?? "";
  pickBackdrop();
  screen("section");
  freshen(current.name);
  scrollTo(0, 0);
  $("title").focus({ preventScroll: true });
}

// Лоты с фоном. Отвечаем только на последний запрос: пока грузится один фон, могли выбрать другой
let lotsRequest = 0;
async function showLots(box, b, model) {
  const id = ++lotsRequest;
  $(box).innerHTML = `<div class="offer"><small>Ищу лоты…</small></div>`;
  const query = new URLSearchParams({ name: b.name, ...(model && { model: model.name }) });
  const found = await getJson(`${APP.api}/backdrop?${query}`).catch(() => null);
  if (id !== lotsRequest) return;
  lots = { box, b, model, found };
  renderLots();
}
let lots = null;
function row(href, title, about, right) {
  return `<a class="offer" href="${href}" target="_blank" rel="noopener"><span><b>${title} ↗</b><small>${about}</small></span><span>${right}</span></a>`;
}
function renderLots() {
  if (!lots) return;
  const { box, b, model, found } = lots;
  const price = p => `<b>${show(p)}</b><small>${others(p)}</small>`;
  const all = row(getgems({ ...(model && { Model: [model.name] }), Backdrop: [b.name] }), "Все маркеты",
    "MRKT, Portals, Getgems и Telegram на одной странице", `<small>открыть</small>`);
  let html = all;
  if (!found) html += `<div class="offer"><small>Не удалось загрузить лоты. Подождите минуту и откройте фон ещё раз.</small></div>`;
  else {
    if (found.portals) html += row("https://t.me/portals/market", "Portals, минимум", when(found.portals.seen), price(found.portals.price));
    html += found.telegram.map(l => row(`https://t.me/nft/${APP.slug}-${l.number}`, model ? `ТГ-шоп #${l.number}` : `${l.model} #${l.number}`,
      `${model ? "" : "ТГ-шоп, "}${when(l.seen)}`, price(l.price))).join("");
    if (!found.telegram.length) html += `<div class="offer"><small>В ТГ-шопе лотов не нашёл. На других маркетах они могут быть, откройте «Все маркеты».</small></div>`;
  }
  $(box).innerHTML = html;
}

function pickBackdrop() {
  const b = BACKDROPS.find(x => x.name === $("pick").value);
  $("art").innerHTML = art(current, b);
  $("pair").hidden = !b;
  lots = null;
  lotsRequest++;
  if (b) showLots("pair", b, current);
}

function openBackdrop(name, tile) {
  lastTile = tile ?? lastTile;
  backdrop = BACKDROPS.find(b => b.name === name);
  $("backdropart").style.cssText = paint(backdrop);
  $("backdropname").textContent = backdrop.name;
  $("backdroppercent").textContent = `${APP.collection}, фон ${percentOf(backdrop)}`;
  $("backdropmodels").replaceChildren(...data.models.map(m => {
    const t = document.createElement("button");
    t.className = `tile ${m.tier}`;
    t.innerHTML = `${art(m, backdrop)}<span class="name">${m.name}</span>`;
    t.onclick = () => { backdropScroll = scrollY; openModel(m.slug, null, backdrop); };
    return t;
  }));
  showLots("backdroplots", backdrop, null);
  screen("backdrop");
  scrollTo(0, 0);
  $("backdropname").focus({ preventScroll: true });
}
let backdropScroll = 0;

function goBack() {
  if (current && fromBackdrop) {
    current = null;
    showLots("backdroplots", backdrop, null);
    screen("backdrop");
    scrollTo(0, backdropScroll);
    return;
  }
  const slug = current?.slug;
  current = backdrop = lots = null;
  lotsRequest++;
  screen("home");
  // Пока смотрели модель, «Сладость» могла перерисоваться
  if (slug && !lastTile?.isConnected) lastTile = document.querySelector(`#sweet [data-slug="${slug}"], #tiers [data-slug="${slug}"]`);
  lastTile?.scrollIntoView({ block: "center" });
  lastTile?.focus({ preventScroll: true });
}

function setView(v) {
  view = v;
  segments("view", [["models", "Модели"], ["backdrops", "Фоны"]], v, setView);
  $("tiers").hidden = $("sweet").hidden = v !== "models";
  $("backdrops").hidden = v !== "backdrops";
}
function renderBackdrops() {
  const wanted = $("search").value.trim().toLowerCase();
  const list = BACKDROPS.filter(b => b.name.toLowerCase().includes(wanted));
  $("swatches").replaceChildren(...list.map(b => {
    const t = document.createElement("button");
    t.className = "tile";
    t.innerHTML = `<span class="swatch" style="${paint(b)}"></span><span class="name">${b.name}</span><span class="from">${percentOf(b)}</span>`;
    t.onclick = () => data && openBackdrop(b.name, t);
    return t;
  }));
  $("nobackdrop").hidden = list.length > 0;
}

function setCurrency(c) {
  currency = c;
  save("currency", c);
  segments("currency", CURRENCIES.map(x => [x, x === "KZT" ? "Тенге" : x]), c, setCurrency);
  if (!data) return;
  renderHome();
  if (current) { renderModel(); renderCalc(); }
  renderLots();
}
const getJson = async url => {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(r.status);
  return r.json();
};
async function refreshAll() {
  const r = await fetch(`${APP.api}/refresh`, { method: "POST", cache: "no-store", signal: AbortSignal.timeout(40000) }).catch(() => null);
  const fresh = r?.ok ? await r.json().catch(() => null) : null;
  if (!fresh) { await load(); return false; }
  data = fresh;
  renderHome();
  return fresh.refreshed > 0;
}
async function load() {
  let ok = true;
  try {
    data = await getJson(`${APP.api}/prices`);
  } catch {
    ok = false;
    // Живой источник не ответил: при первом открытии берём запасную копию, если она есть
    if (!data && APP.fallback) data = await getJson(APP.fallback).catch(() => null);
    if (!data) $("updated").textContent = "Не удалось загрузить цены. Проверьте интернет и откройте приложение ещё раз.";
    if (!data) return false;
  }
  renderHome();
  if (current) {
    current = data.models.find(m => m.slug === current.slug);
    renderModel(); // поля калькулятора не трогаем, чтобы не сбить ввод
  }
  return ok;
}

for (const id of ["back", "backdropback"]) {
  $(id).onclick = goBack;
  $(id).hidden = hasNativeBack;
}
$("pick").replaceChildren(new Option("Любой фон", ""), ...[...BACKDROPS].sort((a, b) => a.name.localeCompare(b.name))
  .map(b => new Option(`${b.name}, ${percentOf(b)}`, b.name)));
$("pick").onchange = pickBackdrop;
$("search").oninput = renderBackdrops;
$("refresh").onclick = () => refreshPrices($("refresh"), $("refreshed"), refreshAll,
  "Готово. Легендарные проверил на Portals сейчас, ТГ-маркет обновляется сам каждые 1–2 минуты. MRKT и Getgems пока вручную.");
$("refreshmodel").onclick = () => refreshPrices($("refreshmodel"), $("refreshedmodel"), () => freshen(current.name),
  "Готово: цена Portals свежая, ТГ-маркет обновляется сам каждые 1–2 минуты. MRKT и Getgems пока вручную.");
$("sweet").onclick = event => {
  const b = event.target.closest("button");
  if (!b) return;
  if (b.dataset.slug) return openModel(b.dataset.slug, b);
  const key = b.dataset.group;
  sweetOpen[key] = !sweetOpen[key];
  renderSweet();
  const again = document.querySelector(`#sweet [data-group="${key}"]`);
  again?.focus({ preventScroll: true });
  if (!sweetOpen[key]) again?.scrollIntoView({ block: "center" });
};
$("backdrop").addEventListener("click", openLink);
$("section").addEventListener("click", openLink);
if (inTelegram) {
  tg.ready();
  tg.expand();
  if (tg.isVersionAtLeast("6.1")) {
    tg.setHeaderColor("#171922");
    tg.setBackgroundColor("#171922");
    tg.BackButton.onClick(goBack);
  }
}
setCurrency(currency);
setView(view);
renderBackdrops();
load();
setInterval(load, 20000);
document.addEventListener("visibilitychange", () => document.hidden || load());
