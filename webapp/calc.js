// Комиссии рынков в долях. buyer платит покупатель сверх цены продавца, seller удерживают с продавца.
// direct: деньги сразу приходят на кошелёк, внутреннего баланса у рынка нет.
const FEES = {
  mrkt:     { title: "MRKT",     buyer: 0.02, seller: 0,    direct: false },
  portals:  { title: "Portals",  buyer: 0,    seller: 0.02, direct: false },
  getgems:  { title: "Getgems",  buyer: 0,    seller: 0.02, direct: true },
  telegram: { title: "ТГ-шоп",   buyer: 0,    seller: 0.02, direct: true },
};

// Всё в GRAM. По любому из четырёх значений находит остальные.
//   list — цена, которую ставит продавец; buyer — цена для покупателя;
//   hold — придёт на баланс рынка; out — останется после вывода на кошелёк.
function calculate(market, field, value, network) {
  const fee = FEES[market];
  const withdraw = fee.direct ? 0 : network;
  const list = {
    list: value,
    buyer: value / (1 + fee.buyer),
    hold: value / (1 - fee.seller),
    out: (value + withdraw) / (1 - fee.seller),
  }[field];
  const hold = list * (1 - fee.seller);
  return { list, buyer: list * (1 + fee.buyer), hold, out: Math.max(0, hold - withdraw) };
}
if (typeof module !== "undefined") module.exports = { FEES, calculate };
