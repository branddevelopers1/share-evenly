(function () {
  var KEY = "evenly-v1";
  var $ = function (s) { return document.querySelector(s); };
  var on = function (sel, ev, fn) {
    var el = document.querySelector(sel);
    if (el) el.addEventListener(ev, fn); else if (window.console) console.warn("Evenly: missing element " + sel + ". Is index.html the latest version?");
  };
  var uid = function () { return Math.random().toString(36).slice(2, 9); };
  var today = function () { return new Date().toLocaleDateString("sv-SE"); };
  var fmt = function (c) {
    var s = (Math.abs(c) / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" });
    return (c < 0 ? "−" : "") + s;
  };
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  };

  /* ---------- Money helpers (integer cents) ---------- */
  function parseMoney(str) {
    var t = String(str || "").replace(/[$,\s]/g, "");
    if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
    var c = Math.round(parseFloat(t) * 100);
    return c > 0 ? c : null;
  }
  function equalShares(total, ids) {
    var n = ids.length, base = Math.floor(total / n), rem = total - base * n, out = {};
    ids.forEach(function (id, i) { out[id] = base + (i < rem ? 1 : 0); });
    return out;
  }
  function netBalances(S) {
    var net = {};
    S.people.forEach(function (p) { net[p.id] = 0; });
    S.expenses.forEach(function (e) {
      net[e.payer] = (net[e.payer] || 0) + e.amount;
      Object.keys(e.shares).forEach(function (id) { net[id] = (net[id] || 0) - e.shares[id]; });
    });
    return net;
  }
  function transfers(net) {
    var cr = [], db = [];
    Object.keys(net).forEach(function (id) {
      if (net[id] > 0) cr.push({ id: id, v: net[id] });
      else if (net[id] < 0) db.push({ id: id, v: -net[id] });
    });
    cr.sort(function (a, b) { return b.v - a.v; });
    db.sort(function (a, b) { return b.v - a.v; });
    var out = [], i = 0, j = 0;
    while (i < db.length && j < cr.length) {
      var m = Math.min(db[i].v, cr[j].v);
      out.push({ from: db[i].id, to: cr[j].id, amt: m });
      db[i].v -= m; cr[j].v -= m;
      if (!db[i].v) i++;
      if (!cr[j].v) j++;
    }
    return out;
  }
  window.__evenly = { parseMoney: parseMoney, equalShares: equalShares, transfers: transfers };

  /* ---------- State ---------- */
  function sample() {
    var people = [{ id: "p1", name: "Maya" }, { id: "p2", name: "Jordan" }, { id: "p3", name: "Sam" }];
    var all = ["p1", "p2", "p3"];
    function day(n) { var d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString("sv-SE"); }
    function mk(desc, amount, payer, ids, ago) {
      return { id: uid(), kind: "expense", desc: desc, amount: amount, payer: payer, shares: equalShares(amount, ids), date: day(ago) };
    }
    return {
      groupName: "Cottage weekend", example: true, people: people,
      expenses: [
        mk("Groceries", 8640, "p1", all, 3),
        mk("Gas", 5400, "p2", all, 3),
        mk("Firewood and ice", 2375, "p3", all, 2),
        mk("Board game", 3999, "p1", ["p1", "p3"], 1)
      ]
    };
  }
  function load() {
    try {
      var r = localStorage.getItem(KEY);
      if (r) {
        var d = JSON.parse(r);
        if (d && Array.isArray(d.people) && Array.isArray(d.expenses)) return d;
      }
    } catch (e) {}
    return { groupName: "", example: false, people: [], expenses: [] };
  }
  var S = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  var nm = function (id) {
    for (var i = 0; i < S.people.length; i++) if (S.people[i].id === id) return S.people[i].name;
    return "Someone";
  };

  /* Form state */
  var f = { mode: "equal", sel: new Set(S.people.map(function (p) { return p.id; })), exact: {} };

  /* ---------- Toast ---------- */
  var toastTimer = null;
  function toast(msg, label, fn) {
    var host = $("#toast");
    clearTimeout(toastTimer);
    host.innerHTML = "";
    var box = document.createElement("div");
    box.className = "toast-box";
    var span = document.createElement("span");
    span.textContent = msg;
    box.appendChild(span);
    if (label) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.addEventListener("click", function () { host.innerHTML = ""; fn(); });
      box.appendChild(b);
    }
    host.appendChild(box);
    toastTimer = setTimeout(function () { host.innerHTML = ""; }, label ? 7000 : 3500);
  }

  /* ---------- Render ---------- */
  function renderPeople() {
    var html = S.people.map(function (p) {
      return '<span class="person">' + esc(p.name) +
        '<button type="button" data-remove="' + p.id + '" aria-label="Remove ' + esc(p.name) + '">×</button></span>';
    }).join("");
    html += '<form class="add-person" id="personForm"><label class="sr" for="personName">Add a person</label>' +
      '<input id="personName" type="text" class="plain" maxlength="20" placeholder="Add person" autocomplete="off">' +
      '<button class="btn small" type="submit">Add</button></form>';
    $("#people").innerHTML = html;
  }

  function renderForm() {
    var cur = $("#payer").value;
    $("#payer").innerHTML = S.people.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.name) + "</option>";
    }).join("");
    if (cur && S.people.some(function (p) { return p.id === cur; })) $("#payer").value = cur;
    renderSplit();
  }
  function renderSplit() {
    var area = $("#splitArea");
    if (!S.people.length) { area.innerHTML = '<p class="empty">Add people above to start splitting.</p>'; updateHint(); return; }
    if (f.mode === "equal") {
      area.innerHTML = '<div class="chips" role="group" aria-label="Who shares this cost">' + S.people.map(function (p) {
        return '<label class="chip"><input type="checkbox" data-id="' + p.id + '"' + (f.sel.has(p.id) ? " checked" : "") +
          '><span>' + esc(p.name) + "</span></label>";
      }).join("") + "</div>";
    } else {
      area.innerHTML = '<div class="exact">' + S.people.map(function (p) {
        return '<div class="exact-row"><label for="ex-' + p.id + '">' + esc(p.name) + '</label>' +
          '<div class="money"><span aria-hidden="true">$</span><input id="ex-' + p.id + '" data-ex="' + p.id +
          '" inputmode="decimal" placeholder="0.00" autocomplete="off" value="' + esc(f.exact[p.id] || "") + '"></div></div>';
      }).join("") + "</div>";
    }
    updateHint();
  }
  function updateHint() {
    var h = $("#splitHint"), total = parseMoney($("#amt").value);
    h.className = "hint";
    if (!S.people.length) { h.textContent = ""; return; }
    if (f.mode === "equal") {
      var n = f.sel.size;
      if (!n) { h.textContent = "Pick at least one person."; h.className = "hint bad"; return; }
      h.textContent = total ? n + (n === 1 ? " person" : " people") + " · about " + fmt(Math.round(total / n)) + " each" : "";
    } else {
      var assigned = 0;
      Object.keys(f.exact).forEach(function (id) { assigned += parseMoney(f.exact[id]) || 0; });
      if (!total) { h.textContent = assigned ? "Assigned " + fmt(assigned) + ". Enter the total amount." : ""; return; }
      var left = total - assigned;
      if (left === 0) { h.textContent = "Assigned " + fmt(assigned) + " of " + fmt(total) + ". All covered."; h.className = "hint ok"; }
      else if (left > 0) h.textContent = "Assigned " + fmt(assigned) + " of " + fmt(total) + " · " + fmt(left) + " left";
      else { h.textContent = "Over by " + fmt(-left) + ". Lower one of the amounts."; h.className = "hint bad"; }
    }
  }

  function totalSpent() {
    return S.expenses.reduce(function (t, e) { return e.kind === "payment" ? t : t + e.amount; }, 0);
  }

  function renderReceipt() {
    var net = netBalances(S), tx = transfers(net), r = $("#receipt");
    var html = '<p class="kicker" id="settleH">Settle up</p><h2>' + esc(S.groupName || "Your group") + "</h2>" +
      '<hr class="rule"><div class="line"><span>Total spent</span><span>' + fmt(totalSpent()) + "</span></div>" +
      '<div class="line"><span>People</span><span>' + S.people.length + "</span></div><hr class=\"rule\">";
    if (!S.people.length) html += '<p class="square">Add people to get started.</p>';
    else if (!S.expenses.length) html += '<p class="square">No expenses yet.</p>';
    else if (!tx.length) html += '<p class="square">Everyone is square. 🎉</p>';
    else html += tx.map(function (t, i) {
      return '<div class="xfer"><div class="who"><span><strong>' + esc(nm(t.from)) + '</strong> <span class="arrow">pays</span> <strong>' +
        esc(nm(t.to)) + '</strong></span></div><div class="xrow"><span class="amount">' + fmt(t.amt) +
        '</span><button class="btn small" type="button" data-pay="' + i + '">Mark paid</button></div></div>';
    }).join("");
    html += '<div class="receipt-actions"><button class="btn small primary" type="button" id="shareBtn">Share results</button></div>';
    r.innerHTML = html;
    r._tx = tx;
    var ml = document.getElementById("metaLine");
    if (ml) ml.textContent = S.people.length + (S.people.length === 1 ? " person" : " people") + "  |  " + S.expenses.length + (S.expenses.length === 1 ? " entry" : " entries") + "  |  " + fmt(totalSpent()) + " spent";
  }

  function renderBalances() {
    var net = netBalances(S), max = 1;
    S.people.forEach(function (p) { max = Math.max(max, Math.abs(net[p.id])); });
    var rows = S.people.slice().sort(function (a, b) { return net[b.id] - net[a.id]; });
    $("#balances").innerHTML = rows.length ? rows.map(function (p) {
      var v = net[p.id], cls = v > 0 ? "pos" : v < 0 ? "neg" : "zero";
      var state = v > 0 ? "Gets back " + fmt(v) : v < 0 ? "Owes " + fmt(-v) : "Settled up";
      var w = Math.round(Math.abs(v) / max * 50);
      return '<li><div class="head"><span class="name">' + esc(p.name) + '</span><span class="val num ' + cls + '">' +
        (v > 0 ? "+" : "") + fmt(v) + '</span></div><div class="bar" aria-hidden="true">' +
        (v ? '<i class="' + cls + '" style="width:' + w + '%"></i>' : "") + '</div><span class="state">' + state + "</span></li>";
    }).join("") : '<li class="empty">Balances appear once you add people.</li>';
  }

  function renderHistory() {
    var list = S.expenses.slice().reverse();
    if (!list.length) { $("#history").innerHTML = '<li class="empty" style="border:0;padding:0">Nothing here yet. Add the first expense above.</li>'; return; }
    $("#history").innerHTML = list.map(function (e) {
      var ids = Object.keys(e.shares), d = new Date(e.date + "T12:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric" });
      var title, meta;
      if (e.kind === "payment") {
        title = esc(nm(e.payer)) + " paid " + esc(nm(ids[0])) + '<span class="tag">Payment</span>';
        meta = d;
      } else {
        title = esc(e.desc || "Expense");
        var who = ids.length === S.people.length ? "everyone" : ids.map(nm).map(esc).join(", ");
        meta = esc(nm(e.payer)) + " paid · split with " + who + " · " + d;
      }
      return '<li><span class="what">' + title + '</span><span class="amt num">' + fmt(e.amount) + '</span>' +
        '<button class="del" type="button" data-del="' + e.id + '" aria-label="Delete ' + esc(e.kind === "payment" ? "payment" : (e.desc || "expense")) + '">×</button>' +
        '<span class="meta">' + meta + "</span></li>";
    }).join("");
  }

  function renderAll() {
    $("#groupName").value = S.groupName || "";
    $("#banner").hidden = !S.example;
    renderPeople(); renderForm(); renderReceipt(); renderBalances(); renderHistory();
  }
  function renderData() { renderReceipt(); renderBalances(); renderHistory(); }

  /* ---------- Actions ---------- */
  function removeExpense(id) {
    var idx = -1;
    S.expenses.forEach(function (e, i) { if (e.id === id) idx = i; });
    if (idx < 0) return;
    var removed = S.expenses.splice(idx, 1)[0];
    save(); renderData();
    toast("Deleted " + (removed.kind === "payment" ? "payment" : (removed.desc || "expense")), "Undo", function () {
      S.expenses.splice(Math.min(idx, S.expenses.length), 0, removed);
      save(); renderData();
    });
  }

  function summaryText() {
    var net = netBalances(S), tx = transfers(net);
    var lines = [(S.groupName || "Expenses") + " – total " + fmt(totalSpent())];
    if (!tx.length) lines.push("Everyone is square.");
    tx.forEach(function (t) { lines.push(nm(t.from) + " pays " + nm(t.to) + " " + fmt(t.amt)); });
    return lines.join("\n");
  }

  /* ---------- Events ---------- */
  on("#groupName", "input", function (e) {
    S.groupName = e.target.value; save(); renderReceipt();
  });

  document.addEventListener("submit", function (e) {
    if (e.target.id === "personForm") {
      e.preventDefault();
      var inp = $("#personName"), name = inp.value.trim();
      if (!name) { inp.focus(); return; }
      if (S.people.length >= 12) { toast("A group can have up to 12 people."); return; }
      if (S.people.some(function (p) { return p.name.toLowerCase() === name.toLowerCase(); })) {
        toast(name + " is already in this group."); return;
      }
      var p = { id: uid(), name: name };
      S.people.push(p); f.sel.add(p.id); save();
      renderPeople(); renderForm(); renderData();
      $("#personName").focus();
    }
  });

  on("#people", "click", function (e) {
    var b = e.target.closest("[data-remove]");
    if (!b) return;
    var id = b.getAttribute("data-remove");
    var used = S.expenses.filter(function (x) { return x.payer === id || x.shares[id] != null; }).length;
    if (used) { toast(nm(id) + " is in " + used + (used === 1 ? " expense" : " expenses") + ". Delete those first."); return; }
    S.people = S.people.filter(function (p) { return p.id !== id; });
    f.sel.delete(id); delete f.exact[id]; save();
    renderPeople(); renderForm(); renderData();
  });

  on("#startFresh", "click", function () {
    S = { groupName: "", example: false, people: [], expenses: [] };
    f = { mode: "equal", sel: new Set(), exact: {} };
    $("#modeEqual").checked = true;
    save(); renderAll();
    location.hash = "group";
  });

  document.querySelectorAll('input[name="mode"]').forEach(function (r) {
    r.addEventListener("change", function () { f.mode = r.value; renderSplit(); });
  });
  on("#amt", "input", updateHint);
  on("#splitArea", "change", function (e) {
    var id = e.target.getAttribute("data-id");
    if (!id) return;
    if (e.target.checked) f.sel.add(id); else f.sel.delete(id);
    updateHint();
  });
  on("#splitArea", "input", function (e) {
    var id = e.target.getAttribute("data-ex");
    if (!id) return;
    f.exact[id] = e.target.value; updateHint();
  });

  on("#expForm", "submit", function (e) {
    e.preventDefault();
    var err = $("#formError"); err.textContent = "";
    function fail(msg, el) { err.textContent = msg; if (el) el.focus(); }
    if (S.people.length < 2) return fail("Add at least two people before logging an expense.", $("#personName"));
    var total = parseMoney($("#amt").value);
    if (!total) return fail("Enter an amount greater than zero, like 24.50.", $("#amt"));
    var payer = $("#payer").value, shares;
    if (f.mode === "equal") {
      var ids = S.people.map(function (p) { return p.id; }).filter(function (id) { return f.sel.has(id); });
      if (!ids.length) return fail("Pick at least one person to share this cost.");
      shares = equalShares(total, ids);
    } else {
      shares = {}; var sum = 0;
      S.people.forEach(function (p) {
        var c = parseMoney(f.exact[p.id]);
        if (c) { shares[p.id] = c; sum += c; }
      });
      if (sum !== total) return fail("The amounts add up to " + fmt(sum) + ", but the total is " + fmt(total) + ".");
    }
    var desc = $("#desc").value.trim() || "Expense";
    S.expenses.push({ id: uid(), kind: "expense", desc: desc, amount: total, payer: payer, shares: shares, date: pendingDate || today() });
    pendingDate = null;
    save();
    $("#desc").value = ""; $("#amt").value = ""; f.exact = {};
    renderSplit(); renderData();
    toast("Added " + desc + " · " + fmt(total));
    $("#desc").focus();
  });

  on("#history", "click", function (e) {
    var b = e.target.closest("[data-del]");
    if (b) removeExpense(b.getAttribute("data-del"));
  });

  on("#receipt", "click", function (e) {
    var pay = e.target.closest("[data-pay]");
    if (pay) {
      var t = $("#receipt")._tx[+pay.getAttribute("data-pay")];
      var rec = { id: uid(), kind: "payment", desc: "Payment", amount: t.amt, payer: t.from, shares: {}, date: today() };
      rec.shares[t.to] = t.amt;
      S.expenses.push(rec); save(); renderData();
      toast(nm(t.from) + " paid " + nm(t.to) + " " + fmt(t.amt), "Undo", function () { removeExpense(rec.id); });
      return;
    }
    if (e.target.id === "shareBtn") openShare();
  });

  /* ---------- Share: report, PDF, standalone page ---------- */
  var REPORT_CSS =
    ".report{font-family:'Helvetica Neue',Arial,sans-serif;color:#000000;background:#fff;border:2px solid #000000;border-radius:4px;padding:24px;line-height:1.45;font-size:15px}" +
    ".report h1,.report h2{margin:0 0 4px;font-size:1.8rem;letter-spacing:-.02em;line-height:1.15}" +
    ".report h3{margin:24px 0 8px;font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;color:#5b5a55}" +
    ".report .rp-kicker{margin:0 0 6px;font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;color:#0b7d69;font-weight:700}" +
    ".report .rp-sub{margin:0;color:#5b5a55}" +
    ".report .rp-total{display:flex;justify-content:space-between;align-items:baseline;margin-top:18px;padding:12px 0;border-top:4px solid #0b7d69;border-bottom:1px solid #cfcac0}" +
    ".report .rp-total strong{font-size:1.5rem;font-variant-numeric:tabular-nums}" +
    ".report ul{list-style:none;margin:0;padding:0}" +
    ".report .rp-pay{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px dotted #b9b4a8}" +
    ".report .rp-pay b{font-variant-numeric:tabular-nums}" +
    ".report .rp-wrap{overflow-x:auto}" +
    ".report table{width:100%;border-collapse:collapse;font-size:.92rem}" +
    ".report th{text-align:left;font-weight:600;color:#5b5a55;padding:6px 8px 6px 0;border-bottom:1px solid #cfcac0}" +
    ".report td{padding:8px 8px 8px 0;border-bottom:1px solid #e6e2d8;vertical-align:top}" +
    ".report .r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}" +
    ".report th.r{padding-right:0}.report td.r:last-child{padding-right:0}" +
    ".report .pos{color:#0f7b55}.report .neg{color:#c2410c}" +
    ".report .rp-foot{margin:24px 0 0;font-size:.82rem;color:#5b5a55}";
  var PAGE_CSS =
    "body{margin:0;background:#f3f1ec;padding:20px 12px}main{max-width:720px;margin:0 auto}" +
    "@media print{body{background:#fff;padding:0}.report{border:0;padding:0}}";

  function playerStats() {
    var paid = {}, share = {};
    S.people.forEach(function (p) { paid[p.id] = 0; share[p.id] = 0; });
    S.expenses.forEach(function (e) {
      if (e.kind === "payment") return;
      paid[e.payer] = (paid[e.payer] || 0) + e.amount;
      Object.keys(e.shares).forEach(function (id) { share[id] = (share[id] || 0) + e.shares[id]; });
    });
    return { paid: paid, share: share };
  }
  function dateLabel(iso) {
    return new Date(iso + "T12:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  }
  function reportBody(h) {
    var sec = h === "h1" ? "h2" : "h3";
    var net = netBalances(S), tx = transfers(net), st = playerStats();
    var todayLabel = new Date().toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
    var html = '<article class="report"><p class="rp-kicker">Expense summary</p><' + h + ">" + esc(S.groupName || "Shared expenses") + "</" + h + ">" +
      '<p class="rp-sub">' + todayLabel + " · " + S.people.length + " people · " + S.expenses.length + " entries</p>" +
      '<div class="rp-total"><span>Total spent</span><strong>' + fmt(totalSpent()) + "</strong></div>";
    html += '<h3 class="rp-h">Settle up</h3>';
    if (!S.expenses.length) html += "<p>No expenses yet.</p>";
    else if (!tx.length) html += "<p>Everyone is square.</p>";
    else html += "<ul>" + tx.map(function (t) {
      return '<li class="rp-pay"><span><b>' + esc(nm(t.from)) + "</b> pays <b>" + esc(nm(t.to)) + "</b></span><b>" + fmt(t.amt) + "</b></li>";
    }).join("") + "</ul>";
    html += '<h3 class="rp-h">Balances</h3><div class="rp-wrap"><table><thead><tr><th>Person</th><th class="r">Paid</th><th class="r">Share</th><th class="r">Balance</th></tr></thead><tbody>' +
      S.people.map(function (p) {
        var v = net[p.id];
        return "<tr><td>" + esc(p.name) + '</td><td class="r">' + fmt(st.paid[p.id]) + '</td><td class="r">' + fmt(st.share[p.id]) +
          '</td><td class="r ' + (v > 0 ? "pos" : v < 0 ? "neg" : "") + '">' + (v > 0 ? "+" : "") + fmt(v) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    html += '<h3 class="rp-h">All expenses</h3>';
    if (!S.expenses.length) html += "<p>Nothing logged.</p>";
    else html += '<div class="rp-wrap"><table><thead><tr><th>Date</th><th>What</th><th>Paid by</th><th class="r">Amount</th></tr></thead><tbody>' +
      S.expenses.map(function (e) {
        var what = e.kind === "payment" ? "Payment to " + nm(Object.keys(e.shares)[0]) : (e.desc || "Expense");
        return "<tr><td>" + dateLabel(e.date) + "</td><td>" + esc(what) + "</td><td>" + esc(nm(e.payer)) + '</td><td class="r">' + fmt(e.amount) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    html += '<p class="rp-foot">Made with Shared Evenly. Amounts in CAD. Payments already made are included in the balances.</p></article>';
    return html;
  }
  function standaloneHTML() {
    var title = (S.groupName || "Shared expenses") + " summary";
    return "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>" +
      esc(title) + "</title><style>" + REPORT_CSS + PAGE_CSS + "</style></head><body><main>" + reportBody("h1") + "</main></body></html>";
  }

  function makePDF() {
    var J = window.jspdf && window.jspdf.jsPDF;
    if (!J) return null;
    var d = new J({ unit: "mm", format: "a4" }), W = 210, M = 18, y = M;
    var money = function (c) { return (c < 0 ? "-" : "") + (Math.abs(c) / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" }); };
    var net = netBalances(S), tx = transfers(net), st = playerStats();
    function ensure(h) { if (y + h > 280) { d.addPage(); y = M; } }
    function ink() { d.setTextColor(17, 17, 17); }
    function grey() { d.setTextColor(91, 90, 85); }
    function rule(w, c) { d.setDrawColor(c, c, c + 10); d.setLineWidth(w); d.line(M, y, W - M, y); }
    function heading(t) {
      ensure(16); y += 8; d.setFont("helvetica", "bold"); d.setFontSize(9); grey();
      d.text(t.toUpperCase(), M, y); y += 2; rule(0.2, 200); y += 6; ink();
    }
    grey(); d.setFont("helvetica", "normal"); d.setFontSize(9); d.text("EXPENSE SUMMARY", M, y); y += 9;
    ink(); d.setFont("helvetica", "bold"); d.setFontSize(24);
    d.splitTextToSize(S.groupName || "Shared expenses", W - 2 * M).forEach(function (l) { d.text(l, M, y); y += 10; });
    grey(); d.setFont("helvetica", "normal"); d.setFontSize(10);
    d.text(new Date().toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" }) + "  |  " + S.people.length + " people", M, y); y += 8;
    d.setDrawColor(11, 125, 105); d.setLineWidth(0.8); d.line(M, y, W - M, y); y += 8;
    ink(); d.setFont("helvetica", "normal"); d.setFontSize(11); d.text("Total spent", M, y);
    d.setFont("helvetica", "bold"); d.setFontSize(15); d.text(money(totalSpent()), W - M, y, { align: "right" }); y += 4;

    heading("Settle up");
    d.setFontSize(11);
    if (!S.expenses.length) { d.setFont("helvetica", "normal"); d.text("No expenses yet.", M, y); y += 7; }
    else if (!tx.length) { d.setFont("helvetica", "normal"); d.text("Everyone is square.", M, y); y += 7; }
    else tx.forEach(function (t) {
      ensure(9); var x = M;
      d.setFont("helvetica", "bold"); d.text(nm(t.from), x, y); x += d.getTextWidth(nm(t.from));
      d.setFont("helvetica", "normal"); d.text(" pays ", x, y); x += d.getTextWidth(" pays ");
      d.setFont("helvetica", "bold"); d.text(nm(t.to), x, y);
      d.text(money(t.amt), W - M, y, { align: "right" }); y += 8;
    });

    heading("Balances");
    d.setFont("helvetica", "bold"); d.setFontSize(9); grey();
    d.text("Person", M, y); d.text("Paid", 112, y, { align: "right" }); d.text("Share", 146, y, { align: "right" }); d.text("Balance", W - M, y, { align: "right" }); y += 6;
    d.setFontSize(10.5);
    S.people.forEach(function (p) {
      ensure(8); var v = net[p.id];
      d.setFont("helvetica", "normal"); ink(); d.text(p.name, M, y); d.text(money(st.paid[p.id]), 112, y, { align: "right" }); d.text(money(st.share[p.id]), 146, y, { align: "right" });
      d.setFont("helvetica", "bold");
      if (v > 0) d.setTextColor(15, 123, 85); else if (v < 0) d.setTextColor(194, 65, 12); else grey();
      d.text((v > 0 ? "+" : "") + money(v), W - M, y, { align: "right" }); y += 7;
    });

    heading("All expenses");
    d.setFont("helvetica", "bold"); d.setFontSize(9); grey();
    d.text("Date", M, y); d.text("What", M + 20, y); d.text("Paid by", 128, y); d.text("Amount", W - M, y, { align: "right" }); y += 6;
    d.setFontSize(10);
    S.expenses.forEach(function (e) {
      var what = e.kind === "payment" ? "Payment to " + nm(Object.keys(e.shares)[0]) : (e.desc || "Expense");
      var lines = d.splitTextToSize(what, 100); ensure(lines.length * 5 + 3);
      d.setFont("helvetica", "normal"); ink();
      d.text(dateLabel(e.date), M, y); d.text(lines, M + 20, y); d.text(nm(e.payer), 128, y); d.text(money(e.amount), W - M, y, { align: "right" });
      y += lines.length * 5 + 2;
    });

    var pages = d.getNumberOfPages();
    for (var i = 1; i <= pages; i++) {
      d.setPage(i); d.setFont("helvetica", "normal"); d.setFontSize(8); grey();
      d.text("Made with Shared Evenly. Amounts in CAD.", M, 290); d.text("Page " + i + " of " + pages, W - M, 290, { align: "right" });
    }
    return d.output("arraybuffer");
  }

  var downloads = null;
  function slug() { return (S.groupName || "expenses").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "expenses"; }
  function status(msg, bad) { var s = $("#dlStatus"); s.textContent = msg; s.className = bad ? "bad" : ""; }
  function saveFile(filename, data) {
    if (!downloads) { status("Downloads aren't available here.", true); return; }
    downloads.save({ filename: filename, data: data }).then(
      function () { status("Saved " + filename + "."); },
      function (err) {
        if (err && err.code === "declined") { status(""); return; }
        status("Couldn't save the file. Try Copy as text instead.", true);
      }
    );
  }
  function copySummary() {
    var text = summaryText();
    try {
      navigator.clipboard.writeText(text).then(
        function () { status("Copied to your clipboard."); },
        function () { status("Couldn't copy from here. Download the PDF instead.", true); }
      );
    } catch (err) { status("Couldn't copy from here. Download the PDF instead.", true); }
  }
  function openShare() {
    var st = document.getElementById("reportStyle");
    if (!st) { st = document.createElement("style"); st.id = "reportStyle"; st.textContent = REPORT_CSS; document.head.appendChild(st); }
    $("#reportView").innerHTML = reportBody("h2");
    status("");
    var dlg = $("#shareDlg");
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
  }
  on("#dlClose", "click", function () { $("#shareDlg").close(); });
  on("#shareDlg", "click", function (e) { if (e.target === e.currentTarget) e.currentTarget.close(); });
  on("#dlCopy", "click", copySummary);
  on("#dlHtml", "click", function () { saveFile(slug() + "-summary.html", standaloneHTML()); });
  on("#dlPdf", "click", function () {
    var buf = makePDF();
    if (!buf) { status("The PDF tool didn't load. Check your connection and reopen the page.", true); return; }
    saveFile(slug() + "-summary.pdf", buf);
  });
  /* Outside the Claude viewer (your own website) the browser can save files directly. */
  function nativeSave(req) {
    var type = /\.pdf$/i.test(req.filename) ? "application/pdf" : "text/html;charset=utf-8";
    var url = URL.createObjectURL(new Blob([req.data], { type: type }));
    var a = document.createElement("a");
    a.href = url; a.download = req.filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    return Promise.resolve({ status: "saved" });
  }
  function enableDownloads(d) { downloads = d; $("#dlPdf").hidden = false; $("#dlHtml").hidden = false; }
  if (window.claude && window.claude.use) {
    window.claude.use("downloads").then(function (d) { if (d) enableDownloads(d); }, function () {});
  } else {
    enableDownloads({ save: nativeSave });
  }

  /* ---------- Guided setup ---------- */
  var STEPS = ["welcome", "group", "people", "first-expense", "dashboard"];
  var hasGroup = function () { return S.people.length >= 2; };

  function go(name) {
    if (location.hash.slice(1) === name) route(); else location.hash = name;
  }
  function route() {
    var name = location.hash.slice(1);
    if (STEPS.indexOf(name) < 0) name = hasGroup() ? "dashboard" : "welcome";
    if (name === "dashboard" && !hasGroup()) name = "welcome";
    if (name === "first-expense" && !hasGroup()) name = "people";
    show(name);
  }
  function show(name) {
    var onboarding = name !== "dashboard";
    $("#viewApp").hidden = onboarding;
    document.body.classList.toggle("is-welcome", name === "welcome");
    $("#viewOnboard").hidden = !onboarding;
    document.querySelectorAll(".step").forEach(function (s) { s.hidden = s.getAttribute("data-step") !== name; });
    window.scrollTo(0, 0);
    if (!onboarding) { renderAll(); return; }
    if (name === "welcome") {
      $("#obStart").textContent = hasGroup() ? "Back to my group" : "Get started";
      $("#obExample").hidden = hasGroup() || S.people.length > 0;
      $("#obNew").hidden = !hasGroup();
      resetNewBtn();
      $("#t-welcome").focus();
    } else if (name === "group") {
      $("#obGroup").value = S.groupName || "";
      $("#obGroup").focus();
    } else if (name === "people") {
      $("#obPersonError").textContent = "";
      renderObPeople();
      $("#obPersonName").focus();
    } else if (name === "first-expense") {
      $("#obPayer").innerHTML = S.people.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + "</option>"; }).join("");
      $("#obDesc").value = ""; $("#obAmt").value = ""; $("#obExpError").textContent = ""; pendingDate = null;
      $("#obDesc").focus();
    }
  }
  function renderObPeople() {
    $("#obPeople").innerHTML = S.people.map(function (p) {
      return '<span class="person">' + esc(p.name) + '<button type="button" data-ob-remove="' + p.id + '" aria-label="Remove ' + esc(p.name) + '">×</button></span>';
    }).join("");
    var n = S.people.length;
    $("#obPeopleNext").disabled = n < 2;
    $("#obPeopleHint").textContent = n === 0 ? "Start with your own name." : n === 1 ? "Add at least one more person to continue." : n + " people so far. Add more, or continue.";
  }

  on("#viewOnboard", "click", function (e) {
    var g = e.target.closest("[data-go]");
    if (g) { go(g.getAttribute("data-go")); return; }
    var sg = e.target.closest(".sugg");
    if (sg) { $("#obGroup").value = sg.getAttribute("data-name"); $("#obGroup").focus(); return; }
    var rm = e.target.closest("[data-ob-remove]");
    if (rm) {
      var id = rm.getAttribute("data-ob-remove");
      var used = S.expenses.filter(function (x) { return x.payer === id || x.shares[id] != null; }).length;
      if (used) { $("#obPersonError").textContent = nm(id) + " is in " + used + (used === 1 ? " expense" : " expenses") + ", so they can't be removed here."; return; }
      S.people = S.people.filter(function (p) { return p.id !== id; });
      f.sel.delete(id); save(); $("#obPersonError").textContent = ""; renderObPeople();
    }
  });
  on("#obStart", "click", function () { go(hasGroup() ? "dashboard" : "group"); });
  on("#obExample", "click", function () {
    S = sample();
    f = { mode: "equal", sel: new Set(S.people.map(function (p) { return p.id; })), exact: {} };
    save(); go("dashboard");
  });
  var newTimer = null;
  function resetNewBtn() {
    var b = $("#obNew"); clearTimeout(newTimer);
    b.removeAttribute("data-armed"); b.textContent = "Start a new group";
  }
  on("#obNew", "click", function () {
    var b = this;
    if (!b.getAttribute("data-armed")) {
      b.setAttribute("data-armed", "1"); b.textContent = "Tap again to erase this group";
      newTimer = setTimeout(resetNewBtn, 4000);
      return;
    }
    resetNewBtn();
    S = { groupName: "", example: false, people: [], expenses: [] };
    f = { mode: "equal", sel: new Set(), exact: {} };
    $("#modeEqual").checked = true;
    save(); renderAll(); go("group");
  });
  on("#helpBtn", "click", function () { go("welcome"); });
  on("#obPeopleNext", "click", function () { if (hasGroup()) go("first-expense"); });

  on("#obGroupForm", "submit", function (e) {
    e.preventDefault();
    S.groupName = $("#obGroup").value.trim() || "Our group";
    save(); go("people");
  });
  on("#obPersonForm", "submit", function (e) {
    e.preventDefault();
    var inp = $("#obPersonName"), name = inp.value.trim(), err = $("#obPersonError");
    err.textContent = "";
    if (!name) { err.textContent = "Type a name first."; inp.focus(); return; }
    if (S.people.length >= 12) { err.textContent = "A group can have up to 12 people."; return; }
    if (S.people.some(function (p) { return p.name.toLowerCase() === name.toLowerCase(); })) { err.textContent = name + " is already in this group."; inp.select(); return; }
    var p = { id: uid(), name: name };
    S.people.push(p); f.sel.add(p.id); save();
    inp.value = ""; renderObPeople(); inp.focus();
  });
  on("#obExpForm", "submit", function (e) {
    e.preventDefault();
    var err = $("#obExpError"), total = parseMoney($("#obAmt").value);
    err.textContent = "";
    if (!total) { err.textContent = "Enter an amount greater than zero, like 24.50."; $("#obAmt").focus(); return; }
    var desc = $("#obDesc").value.trim() || "Expense";
    var ids = S.people.map(function (p) { return p.id; });
    S.expenses.push({ id: uid(), kind: "expense", desc: desc, amount: total, payer: $("#obPayer").value, shares: equalShares(total, ids), date: pendingDate || today() });
    pendingDate = null;
    save(); go("dashboard");
    toast("Added " + desc + ". Log the rest of your expenses here.");
  });
  window.addEventListener("hashchange", route);

  /* ---------- Receipt scan ---------- */
  var pendingDate = null, scanApi = null;
  var RECEIPT_PROMPT =
    "The attached image is a photo of a purchase receipt. Read it and reply with only one JSON object: " +
    '{"merchant": string or null, "total": number or null, "date": "YYYY-MM-DD" or null}. ' +
    "merchant is the store or restaurant name. total is the final amount paid in dollars, including tax and tip, as a plain number such as 115.26. " +
    "date is the purchase date. Use null for anything you cannot read clearly. Do not guess. Do not include card numbers or any other details.";
  function tidyName(s) {
    s = String(s || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (s && s === s.toUpperCase()) s = s.toLowerCase().replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
    return s;
  }
  function scanReceipt(file, box) {
    var btn = box.querySelector(".scan-btn"), st = box.querySelector(".hint");
    var descEl = $(box.getAttribute("data-desc")), amtEl = $(box.getAttribute("data-amt"));
    function say(msg, cls) { st.textContent = msg; st.className = "hint" + (cls ? " " + cls : ""); }
    btn.disabled = true; say("Reading your receipt…");
    return scanApi.json(RECEIPT_PROMPT, { images: [file], modelTier: "default" }).then(function (r) {
      var total = r && (typeof r.total === "number" ? r.total : parseFloat(String(r.total).replace(/[^0-9.]/g, "")));
      var cents = isFinite(total) && total > 0 && total < 1000000 ? Math.round(total * 100) : null;
      if (!cents) throw { code: "invalid_json" };
      var name = tidyName(r.merchant);
      var date = null;
      if (r && typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
        var dt = new Date(r.date + "T12:00:00");
        if (!isNaN(dt) && dt.getTime() <= Date.now() + 86400000) date = r.date;
      }
      if (name) descEl.value = name;
      amtEl.value = (cents / 100).toFixed(2);
      amtEl.dispatchEvent(new Event("input", { bubbles: true }));
      pendingDate = date;
      var when = date ? " Dated " + new Date(date + "T12:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) + "." : "";
      say("Filled in " + fmt(cents) + (name ? " from " + name : "") + "." + when + " Check it before saving.", "ok");
      amtEl.focus();
    }).catch(function (e) {
      var c = e && e.code;
      say(c === "not_granted" ? "Receipt scanning needs your permission to use Claude." :
        c === "rate_limited" ? "Too many scans right now. Try again in a minute, or type it in." :
        c === "image_rejected" ? "That file couldn't be used. Try a JPG or PNG photo." :
        "Couldn't read that receipt. Try a brighter, flatter photo, or type it in.", "bad");
    }).then(function () { btn.disabled = false; });
  }
  document.querySelectorAll(".scan").forEach(function (box) {
    var btn = box.querySelector(".scan-btn"), inp = box.querySelector("input[type=file]");
    btn.addEventListener("click", function () { inp.click(); });
    inp.addEventListener("change", function () {
      var file = inp.files && inp.files[0];
      if (!file || !scanApi) return;
      scanReceipt(file, box).then(function () { inp.value = ""; });
    });
  });
  if (window.claude && window.claude.use) {
    window.claude.use("sample").then(function (api) {
      if (!api || !api.limits || !api.json) return;
      return api.limits().then(function (lim) {
        if (!lim || !lim.images) return;
        scanApi = api;
        document.querySelectorAll(".scan").forEach(function (b) { b.hidden = false; });
      });
    }).catch(function () {});
  }

  renderAll();
  route();
})();
