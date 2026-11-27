// Token Radar: a printed ledger of pre-token protocols.
// Reads window.RADAR (written beside dashboard/ by main.ts) and renders, in order: the model stated
// once, the board (sortable on every column, filtered by category / chain / valuation level), the
// already-trading contrast, and a per-protocol drawer with its arithmetic and its farm plan.
// No network: every byte it shows is in window.RADAR.
(function () {
  'use strict';

  var D = window.RADAR;
  var root = document.getElementById('board');
  if (!root) return;

  function dead(text) {
    root.textContent = '';
    var box = document.createElement('div');
    box.className = 'empty';
    var h = document.createElement('h3');
    h.textContent = 'No snapshot loaded';
    var p = document.createElement('p');
    p.textContent = text;
    box.appendChild(h);
    box.appendChild(p);
    root.appendChild(box);
    root.setAttribute('aria-busy', 'false');
  }
  if (!D || !Array.isArray(D.rows)) {
    dead('window.RADAR is missing. main.ts writes data.js beside this page; open the page from the output directory.');
    return;
  }

  var M = D.method && typeof D.method === 'object' ? D.method : {};
  var L = M.level_counts && typeof M.level_counts === 'object' ? M.level_counts : {};

  // ---------- formatting ----------
  var exactUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  var plain = new Intl.NumberFormat('en-US');
  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return exactUsd.format(n);
  }
  function exact(n) { return n === null || n === undefined || !isFinite(n) ? 'n/a' : exactUsd.format(n); }
  // The 80% band the fit publishes, as a pair of dollars; nothing is drawn when either end is missing.
  function band(row) {
    var lo = Number(row.band_low_usd), hi = Number(row.band_high_usd);
    if (row.band_low_usd === null || row.band_low_usd === undefined || row.band_high_usd === null || row.band_high_usd === undefined) return null;
    if (!isFinite(lo) || !isFinite(hi) || lo <= 0 || hi <= 0) return null;
    return { low: exact(lo), high: exact(hi), text: exact(lo) + ' \u2013 ' + exact(hi) };
  }
  function pct(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(digits === undefined ? 1 : digits) + '%';
  }
  function odds(n) { return n === null || n === undefined || !isFinite(n) ? 'n/a' : (n * 100).toFixed(0) + '%'; }
  function ratio(n, d) { return n === null || n === undefined || !isFinite(n) ? 'n/a' : n.toFixed(d === undefined ? 3 : d); }
  function age(days) {
    if (days === null || days === undefined || !isFinite(days)) return 'unknown';
    if (days >= 730) return (days / 365).toFixed(1) + 'y';
    if (days >= 365) return '1y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // ---------- farm economics: only fields the snapshot carries, never a guess ----------
  function firstOf() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v !== null && v !== undefined && v !== '') return v;
    }
    return undefined;
  }
  function pick(obj, names) {
    if (!obj) return undefined;
    for (var i = 0; i < names.length; i++) {
      var v = obj[names[i]];
      if (v !== null && v !== undefined && v !== '') return v;
    }
    return undefined;
  }
  function netOf(row) {
    return firstOf(
      pick(row, ['net_per_hour_usd', 'net_usd_per_hour', 'net_per_hour']),
      pick(row.plan || row.farm, ['net_per_hour_usd', 'net_usd_per_hour'])
    );
  }
  function costOf(row) {
    return firstOf(
      pick(row, ['farm_cost_usd', 'cost_usd', 'farm_cost']),
      pick(row.plan || row.farm, ['cost_usd', 'cost'])
    );
  }
  function hoursOf(row) {
    var h = firstOf(
      pick(row, ['farm_hours', 'hours', 'farm_time_hours']),
      pick(row.plan || row.farm, ['hours', 'time_hours'])
    );
    if (h !== undefined) return Number(h);
    var m = firstOf(pick(row, ['time_minutes', 'farm_minutes']), pick(row.plan || row.farm, ['minutes']));
    return m === undefined ? undefined : Number(m) / 60;
  }
  function perHour(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var abs = Math.abs(n);
    var body = abs >= 1000 ? Math.round(abs / 1000) + 'K' : abs >= 100 ? String(Math.round(abs)) : abs.toFixed(1);
    return (n < 0 ? '-$' : '$') + body + '/hr';
  }
  function hours(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    if (n < 1) return Math.round(n * 60) + ' min';
    if (n >= 48) return Math.round(n / 24) + ' d';
    return (n < 10 ? n.toFixed(1) : String(Math.round(n))) + ' h';
  }

  // ---------- tiny DOM helper ----------
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var kid = arguments[i];
      if (kid === null || kid === undefined || kid === false) continue;
      if (Array.isArray(kid)) {
        kid.forEach(function (k) { if (k) node.appendChild(k); });
      } else if (typeof kid === 'string') {
        node.appendChild(document.createTextNode(kid));
      } else {
        node.appendChild(kid);
      }
    }
    return node;
  }

  // ---------- state, in the hash so a filtered view is a link ----------
  var S = { q: '', category: 'all', chain: 'all', source: 'all', sort: 'rank', dir: 1, open: null };

  function readHash() {
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var params = new URLSearchParams(raw);
    ['q', 'category', 'chain', 'source', 'sort', 'p'].forEach(function (k) {
      if (!params.get(k)) return;
      if (k === 'p') S.open = params.get(k);
      else if (k === 'sort') S.sort = params.get('sort');
      else S[k] = params.get(k);
    });
    if (params.get('dir')) S.dir = params.get('dir') === 'desc' ? -1 : 1;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (S.q) params.set('q', S.q);
    if (S.category !== 'all') params.set('category', S.category);
    if (S.chain !== 'all') params.set('chain', S.chain);
    if (S.source !== 'all') params.set('source', S.source);
    if (S.sort !== 'rank') params.set('sort', S.sort);
    if (S.dir !== 1) params.set('dir', S.dir === -1 ? 'desc' : 'asc');
    if (S.open) params.set('p', S.open);
    var next = params.toString();
    try {
      window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
    } catch (e) { /* file:// may refuse; the page still works */ }
  }

  // ---------- columns ----------
  var COLS = [
    { key: 'rank', label: 'Rank', num: true, value: function (r) { return r.rank; } },
    { key: 'name', label: 'Protocol', num: false, value: function (r) { return String(r.name).toLowerCase(); } },
    { key: 'tvl', label: 'TVL', num: true, value: function (r) { return r.tvl_usd; } },
    { key: 'change', label: '7d TVL', num: true, value: function (r) { return r.change_7d === null || r.change_7d === undefined ? null : r.change_7d; } },
    { key: 'age', label: 'No token for', num: true, value: function (r) { return r.age_days === null || r.age_days === undefined ? null : r.age_days; } },
    { key: 'fdv', label: 'Est. token FDV', num: true, value: function (r) { return r.fdv_usd; } },
    { key: 'odds', label: 'Odds', num: true, value: function (r) { return r.odds; } },
    { key: 'ev', label: 'Implied value', num: true, value: function (r) { return r.implied_value_usd; } },
    { key: 'net', label: 'Net /hr', num: true, value: function (r) { var n = netOf(r); return n === undefined ? null : Number(n); } },
    { key: 'source', label: 'Basis', num: false, value: function (r) { return String(r.value_source); } }
  ];
  var DESC_FIRST = { rank: false, name: false, tvl: true, change: true, age: true, fdv: true, odds: true, ev: true, net: true, source: false };

  function byKey(key) { return COLS.filter(function (c) { return c.key === key; })[0] || COLS[0]; }

  function categories() {
    var seen = {};
    D.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    D.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { if (c) seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  function visible() {
    var q = S.q.trim().toLowerCase();
    var list = D.rows.filter(function (r) {
      if (S.category !== 'all' && r.category !== S.category) return false;
      if (S.chain !== 'all' && (r.chains || []).indexOf(S.chain) < 0) return false;
      if (S.source !== 'all' && r.value_source !== S.source) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' '), r.value_source].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    var col = byKey(S.sort);
    return list.sort(function (a, b) {
      var av = col.value(a), bv = col.value(b);
      var an = av === null || av === undefined || (typeof av === 'number' && !isFinite(av));
      var bn = bv === null || bv === undefined || (typeof bv === 'number' && !isFinite(bv));
      if (an && bn) return a.rank - b.rank;
      if (an) return 1;
      if (bn) return -1;
      if (av < bv) return -S.dir;
      if (av > bv) return S.dir;
      return a.rank - b.rank;
    });
  }

  // ---------- masthead ----------
  function paintMasthead() {
    var edition = document.getElementById('edition');
    if (edition) edition.textContent = (D.model_version || 'model') + ' on ' + (D.as_of || 'an unknown date');
    var byline = document.getElementById('byline');
    if (!byline) return;
    byline.textContent = '';
    var floor = D.floor_usd ? '$' + Math.round(D.floor_usd / 1e6) + 'M' : 'the floor';
    [
      ['Snapshot', D.as_of || 'n/a'],
      ['Ranked', plain.format(D.board_size || D.rows.length) + ' protocols'],
      ['Below the ' + floor + ' floor', plain.format(D.early_size || 0) + ' more'],
      ['Already trading', plain.format(D.live_size || 0) + ' set aside']
    ].forEach(function (pair) {
      byline.appendChild(el('span', null, pair[0] + ' ', el('b', { text: pair[1] })));
    });
  }

  // ---------- the model, stated once ----------
  function methodCard() {
    var counts = Object.keys(L).map(function (k) { return k + ' ' + plain.format(L[k]); }).join(' · ');
    var side = el('div', { class: 'note-side' },
      el('h3', { text: 'How well it holds up' }),
      el('p', { class: 'side-sub', text: 'Held-out means the model was scored on protocols it never saw while fitting.' })
    );
    function blind(n) {
      return n === null || n === undefined || !isFinite(n) ? 'not measured' : n.toFixed(3);
    }
    function stat(k, v, cap) {
      side.appendChild(el('dl', { class: 'stat' },
        el('dt', { text: k }),
        el('dd', null, v, cap ? el('span', { class: 'cap', text: cap }) : null)
      ));
    }
    stat('Brier, launch odds vs prior', blind(M.brier), 'prior ' + blind(M.brier_prior) + ' · lower is better');
    function num(x) {
      var n = Number(x);
      return x === null || x === undefined || x === '' || !isFinite(n) ? null : n;
    }
    // Two lines of calibration: the fitted line, and how it did when each traded record was held out.
    function calibration() {
      var lines = [];
      var scaling = num(M.fit_scaling_usd), exponent = num(M.fit_exponent), traded = num(M.n_traded);
      if (scaling !== null && exponent !== null && traded !== null) {
        var exp = exponent.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
        lines.push('Fitted on the ' + plain.format(traded) + ' protocols that already trade: fdv = $' + plain.format(Math.round(scaling)) + ' x tvl^' + exp);
      }
      var miss = num(M.loo_miss_multiple), base = num(M.baseline_miss_multiple), gain = num(M.loo_improvement);
      if (miss !== null && base !== null && gain !== null) {
        lines.push('Held out, leave one out: the median miss is ' + miss.toFixed(1) + 'x; pricing everything at the traded median misses ' + base.toFixed(1) + 'x, so the fit is ' + gain.toFixed(2) + 'x better');
      }
      if (!lines.length) return null;
      return el('div', { class: 'calibration' }, lines.map(function (text) { return el('p', null, text); }));
    }
    stat('R², held-out', blind(M.r2_holdout), 'out-of-sample');
    stat('R², train', blind(M.r2_train));
    stat('n traded', M.n_traded === null || M.n_traded === undefined ? 'not measured' : plain.format(M.n_traded), 'with a token in the snapshot');
    stat('Watchlist protocols', M.n_watchlist === null || M.n_watchlist === undefined ? plain.format(D.watchlist_size) : plain.format(M.n_watchlist));
    stat('Prior launch rate', M.odds_prior === null || M.odds_prior === undefined ? 'not measured' : odds(M.odds_prior));
    stat('As of', M.as_of || D.as_of || 'not measured');

    var exclusions = Array.isArray(M.exclusions) ? M.exclusions : [];
    var main = el('div', { class: 'note-main' },
      el('div', { class: 'note-head' },
        el('h2', { text: 'The model, stated once' }),
        el('span', { class: 'tag', text: 'method · ' + (D.model_version || 'v') })
      ),
      el('div', { class: 'formula', text: M.formula || 'The model did not state its formula.' }),
      calibration(),
      el('p', { class: 'small', text: (M.odds_model ? 'Odds: ' + M.odds_model + '.' : '') }),
      M.farm_basis ? el('p', { class: 'small', text: 'Hourly net: ' + M.farm_basis + '.' }) : null,
      el('div', { class: 'levels' },
        el('span', null, 'Top 20 by level: ', el('b', { text: counts || 'n/a' })),
        el('span', null, 'distinct categories: ', el('b', { text: plain.format(M.top20_categories) }))
      ),
      exclusions.length
        ? el('details', { class: 'exclusions' },
            el('summary', { text: 'Set aside before ranking (' + exclusions.length + ')' }),
            el('ul', null, exclusions.map(function (x) { return el('li', { text: x }); }))
          )
        : null
    );
    var aside = side;
    return el('section', { class: 'note', 'aria-label': 'The valuation model' }, main, aside);
  }

  // ---------- the integrity strip: what this board is made of ----------
  function fact(text, title) {
    return el('span', { class: 'ifact', title: title, text: text });
  }
  function integrityStrip() {
    var chips = [];
    var asOf = M.as_of || D.as_of;
    if (asOf) chips.push(fact('Snapshot ' + asOf, 'The sealed snapshot every number on this page is computed from.'));
    var ranked = D.board_size || D.rows.length;
    var total = firstOf(
      pick(D, ['n_protocols', 'protocol_count', 'pool_size', 'universe_size', 'n_total', 'snapshot_size']),
      pick(M, ['n_protocols', 'n_total', 'pool_size'])
    );
    if (ranked) {
      chips.push(fact(total ? plain.format(ranked) + ' ranked of ' + plain.format(total) : plain.format(ranked) + ' ranked',
        total ? 'Ranked by implied value, out of every protocol in the snapshot.' : 'Ranked by implied value.'));
    }
    var den = D.watchlist_size;
    if (den) {
      var num = M.n_watchlist === null || M.n_watchlist === undefined ? den : M.n_watchlist;
      chips.push(fact('watchlist ' + plain.format(num) + '/' + plain.format(den), 'Watchlist protocols carried into the board, all of them.'));
    }
    var clamped = 0;
    D.rows.forEach(function (r) { if (r.clamped === true) clamped++; });
    if (clamped) chips.push(fact('clamped ' + plain.format(clamped) + ' of ' + plain.format(ranked), 'Rows whose token FDV was held inside the peer band instead of taking the raw median.'));
    var order = ['category', 'sector', 'global'];
    var keys = Object.keys(L || {});
    keys.sort(function (a, b) { return (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9); });
    if (keys.length) {
      chips.push(fact('tier split ' + keys.map(function (k) { return k + ' ' + plain.format(L[k]); }).join(' / '),
        'Where each row’s peer benchmark came from: its category, its sector, or the whole snapshot.'));
    }
    if (M.top20_categories !== null && M.top20_categories !== undefined) {
      chips.push(fact(plain.format(M.top20_categories) + ' categories in the head', 'Distinct categories among the top 20 rows by implied value.'));
    }
    if (!chips.length) return null;
    return el('div', { class: 'integrity', 'aria-label': 'What this board is built from' },
      el('span', { class: 'integrity-tag', text: 'Integrity' }), chips);
  }

  // ---------- controls ----------
  var refs = {};

  function select(id, label, allLabel, options, value, onChange) {
    var sel = el('select', { id: id, 'aria-label': label },
      el('option', { value: 'all', text: allLabel }),
      options.map(function (o) { return el('option', { value: o, text: o }); })
    );
    sel.value = value;
    sel.addEventListener('change', function () { onChange(sel.value); });
    return el('div', { class: 'field' }, el('label', { for: id, text: label }), sel);
  }

  function controls() {
    var search = el('input', { type: 'search', id: 'q', value: S.q, placeholder: 'Name, slug, category, chain', 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { S.q = search.value; writeHash(); paint(); });
    refs.search = search;

    var reset = el('button', { class: 'btn', type: 'button', text: 'Clear filters', onclick: function () {
      S.q = ''; S.category = 'all'; S.chain = 'all'; S.source = 'all';
      search.value = '';
      refs.category.value = 'all';
      refs.chain.value = 'all';
      refs.source.value = 'all';
      writeHash(); paint();
    } });

    refs.category = null;
    var cat = select('category', 'Category', 'All categories', categories(), S.category, function (v) { S.category = v; writeHash(); paint(); });
    refs.category = cat.querySelector('select');
    var ch = select('chain', 'Chain', 'All chains', chains(), S.chain, function (v) { S.chain = v; writeHash(); paint(); });
    refs.chain = ch.querySelector('select');
    var src = select('source', 'Basis', 'Any level', ['category', 'sector', 'global'], S.source, function (v) { S.source = v; writeHash(); paint(); });
    refs.source = src.querySelector('select');

    refs.count = el('span', { class: 'count' });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      cat, ch, src, reset, refs.count
    );
  }

  // ---------- board ----------
  var table = el('table', { 'aria-label': 'Pre-token protocols ranked by implied value' });
  var thead = el('thead');
  var tbody = el('tbody');
  var heads = {};

  function buildHead() {
    var tr = el('tr');
    COLS.forEach(function (c) {
      var arrow = el('i', { 'aria-hidden': 'true' });
      var btn = el('button', { type: 'button' }, c.label, arrow);
      var th = el('th', { class: c.num ? 'num' : null, scope: 'col' }, btn);
      btn.addEventListener('click', function () {
        if (S.sort === c.key) S.dir = -S.dir;
        else { S.sort = c.key; S.dir = DESC_FIRST[c.key] ? -1 : 1; }
        writeHash(); paint();
      });
      heads[c.key] = { th: th, arrow: arrow };
      tr.appendChild(th);
    });
    thead.textContent = '';
    thead.appendChild(tr);
  }

  function markHead() {
    COLS.forEach(function (c) {
      var h = heads[c.key];
      var on = S.sort === c.key;
      h.arrow.textContent = on ? (S.dir === -1 ? '↓' : '↑') : '';
      if (on) h.th.setAttribute('aria-sort', S.dir === -1 ? 'descending' : 'ascending');
      else h.th.removeAttribute('aria-sort');
    });
  }

  function row(r, top) {
    var tr = el('tr', {
      tabindex: '0',
      'aria-selected': S.open === r.slug ? 'true' : 'false',
      onclick: function () { openDetail(r.slug); },
      onkeydown: function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); }
      }
    },
      el('td', { class: 'num' }, el('span', { class: 'rank', text: String(r.rank) })),
      el('td', null, el('div', { class: 'proto' },
        el('b', { text: r.name }),
        el('span', { class: 'meta', text: (r.category || 'Uncategorised') + ' · ' + ((r.chains || []).slice(0, 3).join(', ') || 'chain unnamed') })
      )),
      el('td', { class: 'num', text: usd(r.tvl_usd) }),
      el('td', { class: 'num ' + (r.change_7d === null || r.change_7d === undefined ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
      el('td', { class: 'num', text: age(r.age_days) }),
      el('td', { class: 'num', text: usd(r.fdv_usd) }),
      el('td', { class: 'num', text: odds(r.odds) }),
      el('td', { class: 'num' }, el('div', { class: 'ev' },
        el('div', { class: 'ev-top' },
          el('b', { text: usd(r.implied_value_usd) }),
          el('span', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(2, Math.round((r.implied_value_usd / top) * 100)) + '%' }))
        ),
        band(r) ? el('span', { class: 'range', text: 'range ' + band(r).text, title: 'The middle 80% of what the fit predicts for this record: a central estimate with its spread, not a price.' }) : null
      )),
      el('td', { class: 'num netc', title: 'Net per hour, once the farm costs and the hours are counted', text: perHour(netOf(r)) }),
      el('td', null, el('span', { class: 'chip' + (r.value_source === 'category' ? ' on' : ''), text: String(r.value_source) }))
    );
    return tr;
  }

  function paint() {
    var list = visible();
    var top = 1;
    list.forEach(function (r) { if (r.implied_value_usd > top) top = r.implied_value_usd; });
    tbody.textContent = '';
    if (!list.length) {
      tbody.appendChild(el('tr', null, el('td', { colspan: '10' }, el('div', { class: 'empty' },
        el('h3', { text: 'Nothing matches those filters' }),
        el('p', { text: 'Clear the search, pick another category or chain, or widen the valuation basis to see the board again.' }),
        el('button', { class: 'btn solid', type: 'button', text: 'Clear filters', onclick: function () {
          S.q = ''; S.category = 'all'; S.chain = 'all'; S.source = 'all';
          if (refs.search) refs.search.value = '';
          ['category', 'chain', 'source'].forEach(function (k) { if (refs[k]) refs[k].value = 'all'; });
          writeHash(); paint();
        } })
      ))));
    } else {
      list.forEach(function (r) { tbody.appendChild(row(r, top)); });
    }
    refs.count.textContent = list.length + ' of ' + plain.format(D.rows.length) + ' rows' + (list.length === D.rows.length ? '' : ' · filtered');
    markHead();
  }

  // ---------- already trading: the contrast ----------
  function liveBlock() {
    var live = Array.isArray(D.live) ? D.live : [];
    if (!live.length) return null;
    var rows = live.map(function (r) {
      return el('tr', null,
        el('td', null, el('span', { class: 'chip on', text: 'live token' })),
        el('td', null, el('div', { class: 'proto' },
          el('b', { text: r.name }),
          el('span', { class: 'meta', text: (r.category || 'Uncategorised') + ' · ' + ((r.chains || []).slice(0, 3).join(', ') || 'chain unnamed') })
        )),
        el('td', { class: 'num', text: usd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null || r.change_7d === undefined ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
        el('td', { class: 'num', text: usd(r.mcap_usd) })
      );
    });
    return el('section', { class: 'live-block', 'aria-label': 'Protocols whose token already trades' },
      el('div', { class: 'live-head' },
        el('h2', { text: 'Already trading: the market’s number, not the model’s' }),
        el('p', { text: plain.format(live.length) + ' protocols with a token on record, kept out of the ranking' })
      ),
      el('div', { class: 'table-scroll' },
        el('table', null,
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Status' }),
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { class: 'num', scope: 'col', text: 'TVL' }),
            el('th', { class: 'num', scope: 'col', text: '7d TVL' }),
            el('th', { class: 'num', scope: 'col', text: 'Market cap (fact)' })
          )),
          el('tbody', null, rows)
        )
      )
    );
  }

  // ---------- detail drawer ----------
  var drawer = el('dialog', { class: 'detail', id: 'detail', 'aria-label': 'Protocol detail' });
  var drawerBody = el('div', { class: 'detail-inner' });
  drawer.appendChild(drawerBody);
  drawer.addEventListener('close', function () {
    S.open = null;
    writeHash();
    paint();
  });

  function openDetail(slug) {
    var row = null;
    D.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) { S.open = null; writeHash(); paint(); return; }
    S.open = slug;
    writeHash();
    drawerBody.textContent = '';
    drawerBody.appendChild(el('div', { class: 'drawer-head' },
      el('div', { class: 'proto' },
        el('span', { class: 'rank', text: 'Rank ' + row.rank + ' of ' + plain.format(D.board_size || D.rows.length) }),
        el('h2', { text: row.name || row.slug }),
        el('span', { class: 'meta', text: (row.category || 'Uncategorised') + ' · ' + ((row.chains || []).join(', ') || 'chain unnamed') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { drawer.close(); } })
    ));
    // The drawer opens before its body is built, so a bad field can never leave the reader with a dead click.
    if (!drawer.open) {
      try {
        if (typeof drawer.showModal === 'function') drawer.showModal();
        else drawer.setAttribute('open', '');
      } catch (err) {
        drawer.setAttribute('open', '');
      }
    }
    try {
      drawerBody.appendChild(numbers(row));
      var econ = economics(row);
      if (econ) drawerBody.appendChild(econ);
      drawerBody.appendChild(plan(row));
    } catch (err) {
      drawerBody.appendChild(el('p', { class: 'note-line', text: 'Detail unavailable: ' + (err && err.message ? err.message : String(err)) }));
      if (window.console && console.error) console.error('detail failed for ' + slug, err && err.stack ? err.stack : err);
    }
    paint();
  }

  // ---------- what the number is made of, and what to do about it ----------
  function kvRow(label, value) {
    return el('div', null, el('dt', { text: label }), el('dd', null, value));
  }
  function basisText(row) {
    if (row.value_source === 'category') return 'Valued against the traded protocols in its own category, ' + (row.category || 'unrecorded') + '.';
    if (row.value_source === 'sector') {
      var sector = M.sector_of && M.sector_of[row.category];
      return 'Valued against its sector' + (sector ? ' (' + sector + ')' : '') + ', because the category records too few traded peers to set a median.';
    }
    return 'Valued against every traded protocol in the snapshot, because no closer peer records a token.';
  }
  function numbers(row) {
    var arithmetic = el('div', { class: 'eq' },
      'est. FDV ', el('b', { text: exact(row.fdv_usd) }),
      ' × odds ', el('b', { text: odds(row.odds) }),
      ' = ', el('b', { text: exact(row.expected_value_usd) }),
      ' → ', el('b', { text: exact(row.implied_value_usd) }), ' implied value'
    );
    return el('section', { class: 'detail-section' },
      el('h3', { text: 'What the number is made of' }),
      el('dl', { class: 'kv' },
        kvRow('TVL now', exact(row.tvl_usd)),
        kvRow('TVL, last 7 days', pct(row.change_7d, 2) + ' · growth multiplier ×' + ratio(row.growth_multiplier, 2)),
        kvRow('No token for', age(row.age_days) + ' · maturity multiplier ×' + ratio(row.maturity_multiplier, 2)),
        kvRow('Listed since', row.listed_at || 'not recorded'),
        kvRow('Est. token FDV', exact(row.fdv_usd) + (row.clamped ? ' · clamped to the peer band' : '')),
        kvRow('Launch odds', odds(row.odds)),
        kvRow('Implied value', exact(row.implied_value_usd)),
        band(row) ? kvRow('80% band', band(row).text) : null,
        row.band_p25_usd === null || row.band_p25_usd === undefined ? null : kvRow('Peer band, 25th percentile', exact(row.band_p25_usd))
      ),
      el('p', { class: 'sub', text: basisText(row) + (row.benchmark_usd === null || row.benchmark_usd === undefined ? '' : ' Peer benchmark: ' + exact(row.benchmark_usd) + ' of market cap, scaled by TVL.') }),
      band(row) ? el('p', { class: 'sub', text: 'The implied value is the fit’s central estimate for this record; four in five of its misses on the traded protocols land inside that 80% band. It is a spread around a model, not a price.' }) : null,
      arithmetic
    );
  }
  function economics(row) {
    var net = netOf(row);
    var cost = costOf(row);
    var hrs = hoursOf(row);
    if (net === undefined && cost === undefined && hrs === undefined) return null;
    return el('section', { class: 'detail-section econ' },
      el('h3', { text: 'What the farm pays, per hour' }),
      el('dl', { class: 'kv' },
        kvRow('Cost to farm', cost === undefined ? '—' : typeof cost === 'number' ? exact(cost) : String(cost)),
        kvRow('Time to farm', hours(hrs)),
        kvRow('Net per hour', perHour(net))
      ),
      net === undefined
        ? el('p', { class: 'sub', text: 'This snapshot records cost and time per step, not one hourly figure yet.' })
        : el('p', { class: 'sub', text: (M.farm_basis ? M.farm_basis + '. ' : '') + 'A rate net of gas and the hours the plan costs, before any token is issued, not a payout.' })
    );
  }
  function plan(row) {
    var steps = Array.isArray(row.farm_steps) ? row.farm_steps : [];
    return el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm it before the token' }),
      el('p', { class: 'sub', text: 'The plan follows the record, not the name: category, chain, TVL and age pick the action, the capital and the hold. Costs are estimates in US dollars.' }),
      el('ol', { class: 'steps' }, steps.map(function (step, i) {
        return el('li', { class: 'step' },
          el('span', { class: 'step-n', text: String(i + 1) }),
          el('div', null,
            el('p', { text: step.text }),
            el('small', null,
              el('span', null, el('b', { text: 'Cost ' }), step.cost),
              el('span', null, el('b', { text: 'Time ' }), step.time)
            )
          )
        );
      })),
      el('p', { class: 'note-line', text: 'Implied value is a model of what a token would be worth if this record stayed as it is: not a price, not a forecast that a token is issued, and not advice. The odds are the model’s own estimate.' })
    );
  }

  // ---------- assemble ----------
  paintMasthead();
  root.textContent = '';
  root.appendChild(methodCard());
  root.appendChild(el('div', { class: 'board-head' },
    el('h2', { text: 'The board' }),
    el('span', { class: 'hint', text: 'Every column sorts. Click a row for its arithmetic and farm plan.' })
  ));
  root.appendChild(controls());
  var strip = integrityStrip();
  if (strip) root.appendChild(strip);
  buildHead();
  table.appendChild(thead);
  table.appendChild(tbody);
  root.appendChild(el('div', { class: 'sheet' }, el('div', { class: 'table-scroll' }, table)));
  var live = liveBlock();
  if (live) root.appendChild(live);
  root.appendChild(drawer);

  var colophon = document.getElementById('colophon');
  if (colophon) {
    colophon.textContent = 'Implied value is this entry’s own model, computed from the sealed DefiLlama snapshot of ' + (D.as_of || 'the snapshot date') +
      '. It is an estimate of what a token would be worth if the protocol’s record stayed as it is: not a price, not a promise, and not advice.' +
      (D.source ? ' Snapshot source: ' + D.source + '.' : '');
  }
  root.setAttribute('aria-busy', 'false');

  readHash();
  if (!S.q) { /* hash values already restored above */ }
  if (refs.search) refs.search.value = S.q;
  if (refs.category) refs.category.value = S.category;
  if (refs.chain) refs.chain.value = S.chain;
  if (refs.source) refs.source.value = S.source;
  paint();
  if (S.open) openDetail(S.open);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && drawer.open) drawer.close();
  });
})();
