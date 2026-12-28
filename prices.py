"""Собирает цены на модели Creamy Bowl и курсы валют в webapp/prices.json."""
import html
import json
import logging
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).parent / "webapp" / "prices.json"
log = logging.getLogger("prices")

MODELS = {
    "legendary": ["Sweet Elegance", "Soot Sprites", "Royal Peacock", "Lost Souls", "Candy Dish", "Black Caviar"],
    "epic": ["Mayan Relic", "Token Treasure", "Ruby Delight", "Forest Spirits", "Black Swan", "Raspberry Luxe", "Christmas Eve", "Fresh Oysters", "Dragon Soul", "White Wolf", "Lava Lamp"],
    "rare": ["Golden Onyx", "Stained Glass", "Funeral Feast", "Necromancy", "Dominatrix", "Haute Couture", "High Voltage", "Faberge", "Cyber Phantom", "Prehistoric", "Dragon Wealth", "Jade Oracle", "Clockwork"],
    "uncommon": ["Jurassic Ice", "Jelly Hearts", "Sacred Regalia", "Wormhole", "Space", "Amber", "Serpent Nest", "Xeno Eggs", "Firebird", "Peach Melba", "Combat Zone", "Galactic Core", "Infinity Ice", "Event Horizon", "Void", "Raven Clutch", "Lava Scoops", "King Koi", "Precious Gzhel", "Crystal Skull"],
}

# MRKT и Getgems без платного ключа API автоматически не читаются.
# Это цены, снятые вручную с getgems.io; вместе с ними хранится время.
SNAPSHOT_SEEN = "2026-12-28T05:55:00+00:00"
SNAPSHOT = {
    "Sweet Elegance": {"mrkt": None, "getgems": None, "telegram": (180, 30740)},
    "Soot Sprites": {"mrkt": (299.88, 5252), "getgems": None},
    "Royal Peacock": {"mrkt": (153, 19030), "getgems": (300, 91717)},
    "Lost Souls": {"mrkt": (452.88, 12736), "getgems": (300, 88936), "telegram": (500, 41413)},
    "Candy Dish": {"mrkt": (147.9, 2945), "getgems": None},
    "Black Caviar": {"mrkt": (306, 3719), "getgems": None, "telegram": (499, 37986)},
}

# Имена аккаунтов, на которых рынки хранят чужие подарки
MARKET_OWNERS = {"portal", "portals", "mrkt bank", "getgems", "gems relayer"}


def fetch(url, payload=None):
    headers = {"User-Agent": "Mozilla/5.0", "Accept": "application/json, text/event-stream, text/html"}
    data = None
    if payload is not None:
        data = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json"
    with urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=15) as r:
        return r.read().decode()


def fetch_rates():
    try:
        raw = json.loads(fetch(
            "https://api.coingecko.com/api/v3/simple/price?ids=the-open-network,tether&vs_currencies=usd,kzt"))
        gram, usdt = raw["the-open-network"], raw["tether"]
        return {"USDT": gram["usd"] / usdt["usd"], "KZT": gram["kzt"]}
    except Exception as e:
        log.warning("CoinGecko не ответил (%s), беру курс с TonAPI", e)
        p = json.loads(fetch("https://tonapi.io/v2/rates?tokens=ton&currencies=usd,kzt"))["rates"]["TON"]["prices"]
        return {"USDT": p["USD"], "KZT": p["KZT"]}  # 1 USDT считаем равным 1 USD


def fetch_listings(model):
    """Лоты Portals и Telegram с ygift.app (лимит сайта: 60 запросов в минуту)."""
    call = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {
        "name": "where_to_buy", "arguments": {"collection": "Creamy Bowl", "model": model, "limit": 5}}}
    for attempt in range(2):
        try:
            return json.loads(fetch("https://ygift.app/mcp", call))["result"]["structuredContent"]
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt:
                raise
            time.sleep(int(e.headers.get("Retry-After") or 60))


_owners = {}  # номер подарка -> (время проверки, владелец)


def moved_to_market(number):
    """True, если подарок уже лежит на аккаунте другого рынка, то есть лот в Telegram устарел."""
    checked, owner = _owners.get(number, (0, None))
    if time.time() - checked > 900:
        for _ in range(2):
            page = fetch(f"https://t.me/nft/CreamyBowl-{number}")
            m = re.search(r"<th>Owner</th><td>(.*?)</td>", page, re.S)
            if m:
                owner = html.unescape(re.sub(r"<[^>]+>", "", m[1])).strip().lower()
                _owners[number] = (time.time(), owner)
                break
            time.sleep(2)  # при частых запросах t.me отдаёт неполную страницу
        else:
            log.warning("Владелец #%s не определён, лот оставлен", number)
    return owner in MARKET_OWNERS


def model_offers(name, content):
    offers = {}
    portals = [m["price"]["ton"] for m in content["other_marketplaces"] if m["marketplace"] == "Portals"]
    offers["portals"] = {"price": min(portals), "seen": content["as_of"]} if portals else None

    snap = SNAPSHOT.get(name)
    if snap:
        for market in ("mrkt", "getgems"):
            offers[market] = snap[market] and {
                "price": snap[market][0], "number": snap[market][1], "seen": SNAPSHOT_SEEN}

    telegram = [
        {"price": l["price"]["ton"], "number": l["number"], "seen": l["last_seen_at"], "stars": l["price_stars"]}
        for l in content["listings"] if l["marketplace"] == "Telegram"]
    if snap and "telegram" in snap:
        telegram.append({"price": snap["telegram"][0], "number": snap["telegram"][1],
                         "seen": SNAPSHOT_SEEN, "stars": None})
    offers["telegram"] = None
    for lot in sorted(telegram, key=lambda x: x["price"]):
        if not moved_to_market(lot["number"]):
            offers["telegram"] = lot
            break
    return offers


def update(pause=1.2):
    old = json.loads(OUT.read_text()) if OUT.exists() else {"models": [], "rates": None}
    old_offers = {m["name"]: m["offers"] for m in old["models"]}
    try:
        rates = fetch_rates()
    except Exception:
        log.exception("Курсы не обновились, оставляю прежние")
        rates = old["rates"]

    names = [(tier, name) for tier, group in MODELS.items() for name in group]

    def one(item):
        index, (tier, name) = item
        time.sleep(max(0, start + index * pause - time.monotonic()))
        try:
            offers = model_offers(name, fetch_listings(name))
        except Exception as e:
            log.warning("%s: цена не обновилась (%s)", name, e)
            offers = old_offers.get(name, {})
        return {"name": name, "slug": name.lower().replace(" ", "-"), "tier": tier, "offers": offers}

    start = time.monotonic()
    with ThreadPoolExecutor(4) as pool:
        models = list(pool.map(one, enumerate(names)))
    result = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "rates": rates, "models": models}
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False))
    tmp.replace(OUT)
    log.info("Цены обновлены за %.0f с", time.monotonic() - start)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    update()
