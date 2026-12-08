// Sales report. data = { title, currency, sales: [{ region, rep, amount, refunded, date }] }
export function generateReport(data, options) {
  var out = '';
  var opts = options || {};
  var width = opts.width || 40;
  var currency = data.currency || 'USD';
  var title = data.title || 'Sales Report';
  var line = '';
  for (var i = 0; i < width; i++) {
    line = line + '=';
  }
  out = out + line + '\n';
  var pad = Math.floor((width - title.length) / 2);
  var padStr = '';
  for (var j = 0; j < pad; j++) {
    padStr = padStr + ' ';
  }
  out = out + padStr + title + '\n';
  out = out + line + '\n';
  var sales = data.sales || [];
  if (sales.length === 0) {
    out = out + 'No sales.\n';
    out = out + line + '\n';
    return out;
  }
  // North
  var northTotal = 0;
  var northRefunds = 0;
  var northCount = 0;
  var northReps = {};
  for (var a = 0; a < sales.length; a++) {
    if (sales[a].region === 'north') {
      northCount = northCount + 1;
      if (sales[a].refunded) {
        northRefunds = northRefunds + sales[a].amount;
      } else {
        northTotal = northTotal + sales[a].amount;
      }
      if (!sales[a].refunded) {
        if (northReps[sales[a].rep] === undefined) {
          northReps[sales[a].rep] = 0;
        }
        northReps[sales[a].rep] = northReps[sales[a].rep] + sales[a].amount;
      }
    }
  }
  if (northCount > 0) {
    out = out + 'Region: NORTH\n';
    out = out + '  Orders:  ' + northCount + '\n';
    out = out + '  Net:     ' + currency + ' ' + (Math.round(northTotal * 100) / 100).toFixed(2) + '\n';
    if (northRefunds > 0) {
      out = out + '  Refunds: ' + currency + ' ' + (Math.round(northRefunds * 100) / 100).toFixed(2) + '\n';
    }
    var northBest = null;
    var northBestAmt = -1;
    var northKeys = Object.keys(northReps).sort();
    for (var b = 0; b < northKeys.length; b++) {
      if (northReps[northKeys[b]] > northBestAmt) {
        northBestAmt = northReps[northKeys[b]];
        northBest = northKeys[b];
      }
    }
    if (northBest !== null) {
      out = out + '  Top rep: ' + northBest + ' (' + currency + ' ' + (Math.round(northBestAmt * 100) / 100).toFixed(2) + ')\n';
    }
  }
  // South
  var southTotal = 0;
  var southRefunds = 0;
  var southCount = 0;
  var southReps = {};
  for (var c = 0; c < sales.length; c++) {
    if (sales[c].region === 'south') {
      southCount = southCount + 1;
      if (sales[c].refunded) {
        southRefunds = southRefunds + sales[c].amount;
      } else {
        southTotal = southTotal + sales[c].amount;
      }
      if (!sales[c].refunded) {
        if (southReps[sales[c].rep] === undefined) {
          southReps[sales[c].rep] = 0;
        }
        southReps[sales[c].rep] = southReps[sales[c].rep] + sales[c].amount;
      }
    }
  }
  if (southCount > 0) {
    out = out + 'Region: SOUTH\n';
    out = out + '  Orders:  ' + southCount + '\n';
    out = out + '  Net:     ' + currency + ' ' + (Math.round(southTotal * 100) / 100).toFixed(2) + '\n';
    if (southRefunds > 0) {
      out = out + '  Refunds: ' + currency + ' ' + (Math.round(southRefunds * 100) / 100).toFixed(2) + '\n';
    }
    var southBest = null;
    var southBestAmt = -1;
    var southKeys = Object.keys(southReps).sort();
    for (var d = 0; d < southKeys.length; d++) {
      if (southReps[southKeys[d]] > southBestAmt) {
        southBestAmt = southReps[southKeys[d]];
        southBest = southKeys[d];
      }
    }
    if (southBest !== null) {
      out = out + '  Top rep: ' + southBest + ' (' + currency + ' ' + (Math.round(southBestAmt * 100) / 100).toFixed(2) + ')\n';
    }
  }
  // Other regions
  var otherTotal = 0;
  var otherRefunds = 0;
  var otherCount = 0;
  for (var e = 0; e < sales.length; e++) {
    if (sales[e].region !== 'north' && sales[e].region !== 'south') {
      otherCount = otherCount + 1;
      if (sales[e].refunded) {
        otherRefunds = otherRefunds + sales[e].amount;
      } else {
        otherTotal = otherTotal + sales[e].amount;
      }
    }
  }
  if (otherCount > 0) {
    out = out + 'Region: OTHER\n';
    out = out + '  Orders:  ' + otherCount + '\n';
    out = out + '  Net:     ' + currency + ' ' + (Math.round(otherTotal * 100) / 100).toFixed(2) + '\n';
    if (otherRefunds > 0) {
      out = out + '  Refunds: ' + currency + ' ' + (Math.round(otherRefunds * 100) / 100).toFixed(2) + '\n';
    }
  }
  out = out + line.replace(/=/g, '-') + '\n';
  var grand = northTotal + southTotal + otherTotal;
  var grandRefunds = northRefunds + southRefunds + otherRefunds;
  out = out + 'TOTAL NET:     ' + currency + ' ' + (Math.round(grand * 100) / 100).toFixed(2) + '\n';
  if (grandRefunds > 0) {
    out = out + 'TOTAL REFUNDS: ' + currency + ' ' + (Math.round(grandRefunds * 100) / 100).toFixed(2) + '\n';
    var rate = grandRefunds / (grand + grandRefunds);
    out = out + 'REFUND RATE:   ' + (Math.round(rate * 1000) / 10).toFixed(1) + '%\n';
  }
  if (opts.showDates) {
    var first = null;
    var last = null;
    for (var f = 0; f < sales.length; f++) {
      if (first === null || sales[f].date < first) {
        first = sales[f].date;
      }
      if (last === null || sales[f].date > last) {
        last = sales[f].date;
      }
    }
    out = out + 'PERIOD:        ' + first + ' .. ' + last + '\n';
  }
  out = out + line + '\n';
  return out;
}
