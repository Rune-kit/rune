// Sales report. data = { title, currency, sales: [{ region, rep, amount, refunded, date }] }
const money = (currency, n) => `${currency} ${(Math.round(n * 100) / 100).toFixed(2)}`;

function header(title, width) {
  const line = '='.repeat(width);
  const pad = ' '.repeat(Math.max(0, Math.floor((width - title.length) / 2)));
  return `${line}\n${pad}${title}\n${line}\n`;
}

function summarize(sales, trackReps) {
  const s = { count: 0, net: 0, refunds: 0, reps: {} };
  for (const sale of sales) {
    s.count++;
    if (sale.refunded) {
      s.refunds += sale.amount;
      continue;
    }
    s.net += sale.amount;
    if (trackReps) s.reps[sale.rep] = (s.reps[sale.rep] ?? 0) + sale.amount;
  }
  return s;
}

function topRep(reps) {
  let best = null;
  let bestAmt = -1;
  for (const rep of Object.keys(reps).sort()) {
    if (reps[rep] > bestAmt) {
      bestAmt = reps[rep];
      best = rep;
    }
  }
  return best === null ? null : { rep: best, amount: bestAmt };
}

function regionBlock(label, s, currency, trackReps) {
  if (s.count === 0) return '';
  let out = `Region: ${label}\n  Orders:  ${s.count}\n  Net:     ${money(currency, s.net)}\n`;
  if (s.refunds > 0) out += `  Refunds: ${money(currency, s.refunds)}\n`;
  const top = trackReps ? topRep(s.reps) : null;
  if (top) out += `  Top rep: ${top.rep} (${money(currency, top.amount)})\n`;
  return out;
}

function period(sales) {
  let first = null;
  let last = null;
  for (const { date } of sales) {
    if (first === null || date < first) first = date;
    if (last === null || date > last) last = date;
  }
  return `PERIOD:        ${first} .. ${last}\n`;
}

function totals(groups, currency) {
  const net = groups.reduce((a, g) => a + g.net, 0);
  const refunds = groups.reduce((a, g) => a + g.refunds, 0);
  let out = `TOTAL NET:     ${money(currency, net)}\n`;
  if (refunds > 0) {
    out += `TOTAL REFUNDS: ${money(currency, refunds)}\n`;
    out += `REFUND RATE:   ${(Math.round((refunds / (net + refunds)) * 1000) / 10).toFixed(1)}%\n`;
  }
  return out;
}

export function generateReport(data, options) {
  const opts = options || {};
  const width = opts.width || 40;
  const currency = data.currency || 'USD';
  const line = '='.repeat(width);
  const sales = data.sales || [];
  let out = header(data.title || 'Sales Report', width);
  if (sales.length === 0) return `${out}No sales.\n${line}\n`;
  const north = summarize(sales.filter((s) => s.region === 'north'), true);
  const south = summarize(sales.filter((s) => s.region === 'south'), true);
  const other = summarize(sales.filter((s) => s.region !== 'north' && s.region !== 'south'), false);
  out += regionBlock('NORTH', north, currency, true);
  out += regionBlock('SOUTH', south, currency, true);
  out += regionBlock('OTHER', other, currency, false);
  out += `${'-'.repeat(width)}\n`;
  out += totals([north, south, other], currency);
  if (opts.showDates) out += period(sales);
  return `${out}${line}\n`;
}
