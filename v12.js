/* PWA v12 view model (pure: no DOM, no network, no storage, no timers). It turns fields the desk ALREADY sends into short text:
   - F2.1a/b decision facts: the rule that decided (measured value vs the limit in force then), the signal, the wait cause, whether the
     limit changed since, and the limits in force now (decisions:<agent>.thresholds);
   - A/B stop labels on a Risk exit: stop level, exit move and the gap below the stop (facts.stop_move_pct / exit_move_pct / gap_*);
   - the Scanner's exact waiting room (pulse.focus.scanner, F2.1b) and the F3 watchlist when the pulse carries it (pulse.focus.watchlist).
   A field that is missing renders as nothing (never a guess). Nothing here can place, change or cancel anything: PAPER desk. */
(function (root) {
  "use strict";
  var OPS = { ">=": "≥", "<=": "≤", ">": ">", "<": "<", "==": "=" };

  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function trim(s) { return s.indexOf(".") >= 0 ? s.replace(/0+$/, "").replace(/\.$/, "") : s; }
  function usd(v) {
    var a = Math.abs(v), s = v < 0 ? "-$" : "$";
    if (a >= 1e6) return s + trim((a / 1e6).toFixed(1)) + "M";
    if (a >= 1e3) return s + trim((a / 1e3).toFixed(1)) + "K";
    return s + trim(a.toFixed(2));
  }
  function price(v) {
    if (v === 0) return "0";
    if (Math.abs(v) < 1e-6) return v.toExponential(2);
    return String(Number(v.toPrecision(3)));
  }
  function val(v, unit) {
    if (v === null || v === undefined) return null;
    if (typeof v === "boolean") return v ? "on" : "off";
    if (!isNum(v)) return String(v);
    switch (unit) {
      case "usd": return usd(v);
      case "pct": return trim(v.toFixed(2)) + "%";
      case "ratio": return v.toFixed(2);
      case "price": return price(v);
      case "min": return trim(v.toFixed(1)) + " min";
      case "h": return trim(v.toFixed(1)) + " h";
      default: return trim(v.toFixed(Math.abs(v) < 1 ? 4 : 2));
    }
  }
  function signedPct(v, nd) { return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(nd === undefined ? 1 : nd) + "%"; }

  /* "Pool liquidity floor: $10.9K measured, needs ≥ $40K (not met)" */
  function ruleText(rule) {
    if (!rule || typeof rule !== "object" || !rule.label) return null;
    var v = val(rule.value, rule.unit), lim = val(rule.limit, rule.unit), op = OPS[rule.op] || null;
    var t = String(rule.label);
    if (v !== null && lim !== null && rule.unit === "price") t += ": exit price " + v + ", stop level " + lim;
    else if (v !== null && lim !== null) t += ": " + v + " measured, " + (op ? "needs " + op + " " : "limit ") + lim;
    else if (lim !== null) t += ": limit " + (op ? op + " " : "") + lim + " (value not recorded)";
    else if (v !== null) t += ": " + v + " measured";
    if (rule.met === false) t += " (not met)";
    else if (rule.met === true) t += " (met)";
    return t;
  }

  /* A/B stop labels (Risk exit): stop level, exit move, gap below the stop. Needs both moves; else nothing. */
  function stopText(facts) {
    if (!facts || !isNum(facts.stop_move_pct) || !isNum(facts.exit_move_pct)) return null;
    var t = "Stop level " + signedPct(facts.stop_move_pct) + " · exit " + signedPct(facts.exit_move_pct);
    if (isNum(facts.gap_pts) && facts.gap_pts > 0) t += " · gap " + facts.gap_pts.toFixed(1) + " pts" + (isNum(facts.gap_below_stop_pct) ? " (" + facts.gap_below_stop_pct.toFixed(1) + "% below the stop)" : "");
    else t += " · filled at the stop";
    return t;
  }

  function signalText(s) {
    if (s === "BUY") return "Simulated BUY (PAPER)";
    if (s === "SELL") return "Simulated SELL (PAPER)";
    if (s === "HOLD") return "Holding (PAPER)";
    return null;
  }

  /* Up to four short lines for one decision row, most important first. */
  function decisionLines(d) {
    if (!d || typeof d !== "object") return [];
    var out = [], r = ruleText(d.rule), st = stopText(d.facts), sg = signalText(d.signal);
    if (r) out.push(r);
    if (st) out.push(st);
    if (d.wait_cause && typeof d.wait_cause === "object" && d.wait_cause.label) out.push("Waited: " + d.wait_cause.label);
    if (d.limit_changed_since === true) out.push("This limit has changed since the decision (shown: the value in force then)");
    if (sg && !r) out.push(sg);
    return out.slice(0, 4);
  }

  function keyLabel(k) { var s = String(k); var i = s.indexOf("."); return (i >= 0 ? s.slice(i + 1) : s).replace(/_/g, " "); }
  /* The limits in force now (settings), as [label, value] pairs. */
  function thresholdRows(th) {
    if (!th || typeof th !== "object" || !th.values || typeof th.values !== "object") return [];
    return Object.keys(th.values).sort().map(function (k) {
      var v = th.values[k];
      return [keyLabel(k), v === null || v === undefined ? "not set" : typeof v === "boolean" ? (v ? "on" : "off") : String(v)];
    });
  }

  /* pulse.focus.scanner (F2.1b): exact waiting room, or the honest note when no exact list is recorded. */
  function roomModel(focus) {
    var sc = focus && focus.scanner;
    if (!sc || typeof sc !== "object") return { state: "none" };
    if (sc.exact !== true) return { state: "note", note: sc.note ? String(sc.note) : "No exact waiting-room list is recorded." };
    var items = (Array.isArray(sc.items) ? sc.items : []).map(function (it) {
      return { mint: it.mint || null, coin: String(it.coin || (it.mint || "").slice(0, 6) || "coin"), since: it.since || null, polled: !!it.polled,
               text: it.wait_cause_text ? String(it.wait_cause_text) : (it.polled ? "polled, still below the filters" : "not polled yet") };
    });
    var count = isNum(sc.count) ? sc.count : items.length;
    return { state: "exact", count: count, shown: items.length, truncated: !!sc.truncated || count > items.length,
             waitLimitMin: isNum(sc.wait_limit_min) ? sc.wait_limit_min : null, items: items };
  }

  /* pulse.focus.watchlist (F3, only when the desk runs with it on). Absent => null => the card is not shown at all. */
  function watchModel(focus, max, nowMs) {
    var w = focus && focus.watchlist;
    if (!w || typeof w !== "object" || !Array.isArray(w.items)) return null;
    var rules = w.rules && typeof w.rules === "object" ? w.rules : {};
    var lim = isNum(max) ? max : 12;
    /* an item past its expiry stamp is dropped here too (a late pulse must not keep showing it) */
    var current = w.items.filter(function (it) { var e = it && it.exp ? Date.parse(it.exp) : NaN; return !isNum(nowMs) || !isFinite(e) || e > nowMs; });
    var expired = w.items.length - current.length;
    var items = current.slice(0, lim).map(function (it) {
      var unit = it.rule === "W2" ? "pct" : "usd";
      var measured = val(it.v, unit), thr = val(it.thr, unit);
      return { mint: it.mint || null, coin: String(it.coin || (it.mint || "").slice(0, 6) || "coin"), rule: String(it.rule || ""),
               ruleLabel: rules[it.rule] ? String(rules[it.rule]) : String(it.rule || ""), why: it.why ? String(it.why) : null,
               measured: measured, threshold: thr, ts: it.ts || null, exp: it.exp || null, sid: isNum(it.sid) ? it.sid : null };
    });
    var count = Math.max(0, (isNum(w.count) ? w.count : w.items.length) - expired);
    var counts = w.counts && typeof w.counts === "object" ? Object.keys(w.counts).sort().filter(function (k) { return w.counts[k] > 0; })
      .map(function (k) { return [rules[k] ? k + " " + rules[k] : k, w.counts[k]]; }) : [];
    return { count: count, shown: items.length, truncated: count > items.length, expired: expired, counts: counts,
             note: w.note ? String(w.note) : "Informational only. Not used by any rule.", items: items };
  }

  root.DeskV12 = { VERSION: "12.1", val: val, ruleText: ruleText, stopText: stopText, signalText: signalText, decisionLines: decisionLines,
                   thresholdRows: thresholdRows, roomModel: roomModel, watchModel: watchModel };
})(typeof window !== "undefined" ? window : this);
