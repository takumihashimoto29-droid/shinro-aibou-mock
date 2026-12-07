/* app.js — 画面のしくみ。問いの中身・文言は content.js にある。 */
(function () {
  "use strict";
  var C = window.AIBOU_CONTENT;
  var H = C.habit;
  var Q = C.quick, W0 = C.welcome, R = C.reset;
  var STORE_KEY = "aibou.v1";
  var STEPS = {};
  var CARDS = {};
  var KEYTYPE = {};
  C.steps.forEach(function (s) { STEPS[s.id] = s; if (s.type) KEYTYPE[s.key] = s.type; });
  // 理想カード：cards.js の木を、id 付きの平らな表にする（id は 分類-位置）
  var DECK = window.AIBOU_CARDS, D = DECK.deck;
  var CARD = {}, TOPS = {}, TAGS = [], TAGLABEL = {};
  DECK.categories.forEach(function (cat) {
    TAGS.push(cat.tag); TAGLABEL[cat.tag] = cat.label; TOPS[cat.tag] = [];
    (function walk(nodes, parent, prefix, lvl) {
      nodes.forEach(function (node, i) {
        var text = typeof node === "string" ? node : node[0];
        var kids = typeof node === "string" ? [] : node[1];
        var id = prefix + "-" + i;
        CARD[id] = { id: id, text: text, tag: cat.tag, lvl: lvl, parent: parent, kids: [] };
        if (parent) CARD[parent].kids.push(id); else TOPS[cat.tag].push(id);
        walk(kids, id, id, lvl + 1);
      });
    })(cat.tree, null, cat.tag, 1);
  });
  Object.keys(CARD).forEach(function (id) { CARDS[id] = CARD[id].text; });

  var $screen = document.getElementById("screen");
  var $actions = document.getElementById("actions");
  var $stage = document.getElementById("stage");
  var $sheet = document.getElementById("sheet");
  var $sheetBody = document.getElementById("sheetBody");

  // ---------- 日付（?date=YYYY-MM-DD で今日を変えられる：確かめる用） ----------
  function todayStr() {
    var m = /[?&]date=(\d{4}-\d{2}-\d{2})/.exec(location.search);
    if (m) return m[1];
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function dayNum(str) { var p = str.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  var TODAY = todayStr();

  // ---------- 保存 ----------
  function blank() {
    return {
      answers: {}, marks: {}, cardRun: null, pos: C.config.firstStep, history: [], edit: null,
      seenSafety: false, finished: false, rewritten: false,
      lastOpen: TODAY, days: { last: null, streak: 0, total: 0 }, daily: null,
      ms: {}, milestone: null, reward: null, rewardN: 0,
      customCards: {}, // 組み合わせカード・自分の言葉カード（id → {text, tag}）
      past: {},        // 書き直す前の答え（key → [{text, date}]）
      walked: [],      // 歩んだ一歩（{text, date}）
      walkLast: null,  // 前回の「次の一歩やった？」（{text, date, result}）
      name: "",        // 呼び名（この端末の中だけ）
      started: false,  // 最初の画面で「はじめる」を押した
      quickOpen: false, // はじめての短い流れでロードマップに来て、まだ続き（経験）に入っていない
    };
  }
  function ansOf(s, key) {
    var v = s.answers[key];
    if (v == null) return "";
    if (Array.isArray(v)) return v.map(function (id) { return cardTextOf(s, id); }).join("／");
    if (KEYTYPE[key] === "pick") return v ? cardTextOf(s, v) : "";
    return String(v).trim();
  }
  function cardTextOf(s, id) { return CARDS[id] || (s.customCards && s.customCards[id] && s.customCards[id].text) || ""; }
  function hasProgress(s) { return Object.keys(s.answers).some(function (k) { return ansOf(s, k); }); }
  function isPos(p) { return p === "roadmap" || p === "share" || p === "done" || p === "rest" || p === "walk" || !!STEPS[p]; }

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = Object.assign(blank(), JSON.parse(raw));
        var reopen = s.lastOpen !== TODAY && hasProgress(s) && s.started;
        s.lastOpen = TODAY;
        if (reopen && C.config.onReopen === "daily") startDaily(s);
        else if (reopen && C.config.onReopen === "first") { s.pos = C.config.firstStep; s.history = []; s.edit = null; }
        if (!isPos(s.pos)) s.pos = C.config.firstStep;
        return s;
      }
    } catch (e) { /* 読めないときは新しく始める */ }
    return blank();
  }

  // ---------- 今日の1問：アプリが1つ選ぶ（選択肢は出さない） ----------
  function chooseDaily(s) {
    if (!s.finished) {
      if (STEPS[s.pos]) return s.pos;
      if (s.quickOpen) return Q.resumeAt;
      if (s.daily && STEPS[s.daily.after]) return s.daily.after;
      return C.config.firstStep;
    }
    // 「明日できる一歩」が書いてあれば、まず「やってみた？」を聞く（まだやっていない一歩だけ。「まだ」の次の日は1回休む）
    var nextStep = ansOf(s, "next_step"), last = s.walkLast;
    var doneIt = last && last.text === nextStep && last.result === "done";
    var restAfterNotYet = last && last.text === nextStep && last.result === "notyet" && s.daily && s.daily.step === "walk";
    if (nextStep && !doneIt && !restAfterNotYet) return "walk";
    var items = [];
    C.roadmap.blocks.forEach(function (b) { items = items.concat(b.items); });
    var all = items.concat(C.roadmap.experiences);
    var fix = function (it) { return (it.step === "pick" && !ansOf(s, "ideal_cards")) ? "cards" : it.step; };
    var marked = all.filter(function (it) { return s.marks[it.key]; });
    if (marked.length) return fix(marked[0]);
    var empty = items.filter(function (it) { return !ansOf(s, it.key); });
    if (empty.length) return fix(empty[0]);
    var texts = items.filter(function (it) { return !STEPS[it.step].type; });
    return texts[s.days.total % texts.length].step;
  }
  function startDaily(s) {
    var step = chooseDaily(s);
    s.daily = { date: TODAY, step: step, done: false, after: null };
    s.pos = step; s.edit = null; s.history = [];
    if (STEPS[step] && STEPS[step].type === "cards") s.cardRun = continueRun(s.cardRun, s);
  }
  function dailyNow() {
    return !!(state.daily && !state.daily.done && state.daily.date === TODAY && state.pos === state.daily.step && !state.edit);
  }

  var state = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 保存できない環境でも動かす */ }
  }
  save();

  // ---------- 小道具 ----------
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") n.className = attrs[k];
      else if (k === "text") n.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function ans(key) { return ansOf(state, key); }
  function labelOf(key) {
    var all = [];
    C.roadmap.blocks.forEach(function (b) { all = all.concat(b.items); });
    all = all.concat(C.roadmap.experiences);
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i].label;
    return key;
  }
  function img(pose) { return el("img", { src: "assets/hassy/" + (C.poses[pose] || C.poses.think), alt: "ハッシー" }); }
  // ハッシーの呼びかけ：{name} を入れた名前にする（名前がないときは「{name}、」ごと消す・「{name}の」は「あなたの」）
  function nm(text) {
    if (typeof text !== "string") return text;
    var n = state.name;
    return text.replace(/、?\{name\}(、|の)?/g, function (m, after) {
      if (n) return m.replace("{name}", n);
      if (after === "の") return "あなたの";
      return m.charAt(0) === "、" && after ? "、" : "";
    });
  }
  function buddy(pose, lines) {
    return el("div", { class: "buddy" }, [
      el("div", { class: "buddy-img" }, [img(pose)]),
      el("div", { class: "bubble" }, [el("span", { class: "buddy-name", text: "ハッシー" })].concat(lines.map(nm))),
    ]);
  }
  // ハッシー：節目があれば大きく喜ぶ。答えた直後なら、ごほうびのひとことと絵に変わる
  function hassy(pose, line) {
    if (state.milestone) {
      var m = H.milestones[state.milestone];
      state.milestone = null; state.reward = null; save();
      return el("div", { class: "milestone" }, [
        el("div", { class: "confetti", "aria-hidden": "true" }, [el("i"), el("i"), el("i"), el("i"), el("i"), el("i")]),
        el("div", { class: "ms-img" }, [img(m.pose)]),
        el("div", { class: "ms-body" }, [el("div", { class: "ms-title", text: nm(m.title) }), el("div", { class: "ms-text", text: nm(m.text) })]),
      ]);
    }
    if (state.reward) {
      var r = state.reward;
      state.reward = null; save();
      return buddy(r.pose, [el("b", { class: "reward", text: r.text }), line ? el("br") : null, line || null]);
    }
    return buddy(pose, [line]);
  }
  function btn(text, cls, onclick, extra) {
    var a = { class: "btn " + cls, type: "button", onclick: onclick };
    if (extra) Object.keys(extra).forEach(function (k) { a[k] = extra[k]; });
    return el("button", a, [text]);
  }
  function go(pos, opts) {
    opts = opts || {};
    origin = null;
    if (!opts.noHistory) state.history.push({ pos: state.pos, edit: state.edit });
    if (state.history.length > 60) state.history.shift();
    state.pos = pos;
    if (STEPS[pos]) state.quickOpen = false;
    if (pos === "roadmap") { if (!state.quickOpen) state.finished = true; checkMilestones(); }
    if (STEPS[pos] && STEPS[pos].type === "cards") state.cardRun = newRun([]);
    save(); render();
    window.scrollTo(0, 0);
  }
  function back() {
    origin = null;
    var h = state.history.pop();
    if (!h) return;
    state.pos = h.pos; state.edit = h.edit;
    var st = STEPS[state.pos];
    if (st && st.type === "cards") state.cardRun = continueRun(state.cardRun);
    save(); render(); window.scrollTo(0, 0);
  }

  // ---------- 1歩を数える・ごほうび・節目 ----------
  function recordDay() {
    var d = state.days;
    if (d.last === TODAY) return;
    var gap = d.last ? dayNum(TODAY) - dayNum(d.last) : 0;
    d.streak = (d.last && gap === 1) ? d.streak + 1 : 1;
    d.total += 1;
    d.last = TODAY;
  }
  function roadmapComplete() {
    return C.roadmap.blocks.every(function (b) { return b.items.some(function (it) { return ans(it.key); }); });
  }
  function checkMilestones() {
    if (!state.ms.axis && ans("axis")) { state.ms.axis = true; state.milestone = state.milestone || "axis"; }
    if (!state.ms.roadmap && state.finished && roadmapComplete()) { state.ms.roadmap = true; state.milestone = "roadmap"; }
  }
  // 答えたとき（1行・カード1枚・「うまく言えない」も1歩）
  // ごほうび①：自分の発見（本人の言葉・選んだカードの分類を数えて返す）。絵は順番に変わる
  function answered(key, kind) {
    recordDay();
    keepPast(key);
    if (kind === "unsaid") state.reward = H.unsaidReward;
    else {
      var cur = key === "ideal_cards" || key === "ideal_best" ? lastCardDoc(key) : { text: ans(key), tag: null, kind: "text" };
      state.reward = { pose: H.rewards[state.rewardN % H.rewards.length].pose, text: discoveryLine(cur) };
      state.rewardN++;
      if (key && state.marks[key]) { delete state.marks[key]; state.milestone = "rewrite"; state.rewritten = true; }
    }
    checkMilestones();
  }

  // ---------- 自分の発見：数えるだけ（解釈しない） ----------
  var DS = C.discover;
  function cardDoc(id) {
    var t = cardTextOf(state, id);
    var tag = CARD[id] ? CARD[id].tag : (state.customCards[id] && state.customCards[id].tag);
    return { text: t, tag: tag && tag !== "own" ? tag : null, kind: "card" };
  }
  function lastCardDoc(key) {
    if (key === "ideal_best" && state.answers.ideal_best) return cardDoc(state.answers.ideal_best);
    var near = state.answers.ideal_cards || [];
    return near.length ? cardDoc(near[near.length - 1]) : { text: "", tag: null, kind: "card" };
  }
  // 材料：書いた答え（文字の問い）＋「近い」にしたカード
  function docs() {
    var list = [];
    C.steps.forEach(function (st) {
      if (st.type) return;
      if (list.some(function (d) { return d.key === st.key; })) return;
      var t = ans(st.key);
      if (t) list.push({ key: st.key, text: t, tag: null, kind: "text" });
    });
    (state.answers.ideal_cards || []).forEach(function (id) { var d = cardDoc(id); if (d.text) list.push(d); });
    return list;
  }
  // 言葉の取り出し：漢字2文字以上・カタカナ2文字以上・漢字1文字＋送りがな1文字（伝え・支え など）。答えごとに1回だけ数える
  function words(text) {
    var m = String(text).match(/[一-龠々〆ヵヶ]{2,}|[ァ-ヴー]{2,}|[一-龠々][ぁ-ゖ](?=[ぁ-ゖ])/g) || [];
    var seen = {};
    return m.filter(function (w) { if (seen[w] || DS.stopwords.indexOf(w) >= 0) return false; seen[w] = 1; return true; });
  }
  function counts() {
    var tag = {}, word = {};
    docs().forEach(function (d) {
      if (d.tag) tag[d.tag] = (tag[d.tag] || 0) + 1;
      words(d.text).forEach(function (w) { word[w] = (word[w] || 0) + 1; });
    });
    return { tag: tag, word: word };
  }
  function short(t) { t = String(t); return t.length > 26 ? t.slice(0, 25) + "…" : t; }
  function discoveryLine(cur) {
    var echo = (cur.kind === "card" ? DS.echoCard : DS.echoWrote).replace("{text}", short(cur.text));
    if (!cur.text || docs().length < DS.minMaterials) return echo;
    var c = counts(), best = null;
    if (cur.tag && c.tag[cur.tag] >= 2) best = { n: c.tag[cur.tag], line: DS.tagLine.replace("{label}", TAGLABEL[cur.tag]).replace("{n}", c.tag[cur.tag]) };
    words(cur.text).forEach(function (w) {
      var n = c.word[w];
      if (n >= 2 && (!best || n > best.n)) best = { n: n, line: DS.wordLine.replace("{word}", w).replace("{n}", n) };
    });
    return best ? best.line : echo;
  }
  // 一覧：2回以上出てきたもの（多い順）
  function findsList() {
    var c = counts(), list = [];
    Object.keys(c.tag).forEach(function (t) { if (c.tag[t] >= 2) list.push({ n: c.tag[t], text: DS.tagCount.replace("{label}", TAGLABEL[t]).replace("{n}", c.tag[t]) }); });
    Object.keys(c.word).forEach(function (w) { if (c.word[w] >= 2) list.push({ n: c.word[w], text: DS.wordCount.replace("{word}", w).replace("{n}", c.word[w]) }); });
    return list.sort(function (a, b) { return b.n - a.n; }).slice(0, 12);
  }
  function findsCard(title) {
    var list = findsList();
    return el("div", { class: "finds" }, [
      el("div", { class: "finds-title", text: title }),
      list.length ? el("div", { class: "near-chips" }, list.map(function (f) { return el("span", { class: "chip find", text: f.text }); }))
                  : el("p", { class: "sub", text: DS.empty }),
    ]);
  }

  // ---------- ごほうび②：書き直す前の答えを残す ----------
  var origin = null; // 今の画面を開いたときの答え（{pos, key, val}）
  function keepPast(key) {
    if (!origin || origin.key !== key || DS.historyKeys.indexOf(key) < 0) return;
    var now = ans(key);
    if (origin.val && now && origin.val !== now) {
      var list = state.past[key] || (state.past[key] = []);
      list.push({ text: origin.val, date: TODAY });
    }
    origin = { pos: origin.pos, key: key, val: now };
  }
  function historyCard() {
    var rows = [];
    DS.historyKeys.forEach(function (k) {
      var list = state.past[k];
      if (!list || !list.length) return;
      var items = list.slice(-2).map(function (p) {
        return el("div", { class: "hist-old" }, [el("b", { text: DS.historyBefore.replace("{date}", p.date.slice(5).replace("-", "/")) }), "「" + p.text + "」"]);
      });
      rows.push(el("div", { class: "hist-row" }, [el("div", { class: "hist-label", text: labelOf(k) })].concat(items).concat([
        el("div", { class: "hist-arrow", text: "↓" }),
        el("div", { class: "hist-now" }, [el("b", { text: DS.historyNow }), "「" + ans(k) + "」"]),
      ])));
    });
    if (!rows.length) return null;
    return el("div", { class: "history" }, [el("div", { class: "finds-title", text: DS.historyTitle })].concat(rows));
  }

  // ---------- ごほうび③：「次の一歩やった？」 ----------
  function renderWalk() {
    var W = H.walk, stepText = ans("next_step");
    $stage.textContent = C.sections.next.label + "｜" + H.todayLabel;
    $screen.appendChild(dailyBanner());
    $screen.appendChild(hassy("point", W.line));
    $screen.appendChild(el("h1", { class: "question", text: W.question.replace("{step}", stepText) }));
    if (state.walked.length) $screen.appendChild(el("p", { class: "sub", text: W.trailCount.replace("{n}", state.walked.length) }));
    $screen.appendChild(growthCard());
    var row = el("div", { class: "row" });
    row.appendChild(btn(W.notYet, "btn-secondary btn-choice", function () {
      recordDay();
      state.walkLast = { text: stepText, date: TODAY, result: "notyet" };
      state.reward = W.notYetReward;
      completeDaily(null);
    }));
    row.appendChild(btn(W.done, "btn-primary btn-choice", function () {
      recordDay();
      state.walked.push({ text: stepText, date: TODAY });
      state.walkLast = { text: stepText, date: TODAY, result: "done" };
      state.reward = W.doneReward;
      if (state.walked.length === 1) state.milestone = "firstWalk";
      else if (state.walked.length === 3) state.milestone = "walk3";
      state.daily.walked = true;
      completeDaily(null);
    }));
    $actions.appendChild(row);
    $actions.appendChild(btn(W.rewrite, "btn-ghost", function () {
      // 一歩を書き直す：今日の1問を「明日できる一歩」に切りかえる
      state.daily.step = "next3"; state.daily.rewriteStep = true;
      go("next3", { noHistory: true });
    }));
  }
  function trailCard() {
    if (!state.walked.length) return null;
    var W = H.walk;
    return el("section", { class: "block trail" }, [el("h3", { text: W.trailTitle })].concat(
      state.walked.slice().reverse().map(function (w) {
        return el("div", { class: "trail-item" }, [el("span", { class: "trail-date", text: w.date.slice(5).replace("-", "/") }), w.text]);
      })));
  }
  // 今日の1問が終わった → 「できた」画面へ
  function completeDaily(after) {
    state.daily.done = true;
    state.daily.after = after || null;
    go("done", { noHistory: true });
  }

  // ---------- 問いの画面 ----------
  function dailyBanner() {
    return el("div", { class: "daily-banner" }, [
      el("span", { class: "daily-tag", text: H.todayLabel }),
      state.days.streak ? el("span", { class: "streak-chip", text: "連続 " + state.days.streak + "日" }) : null,
    ]);
  }
  function renderStep(step) {
    if (!origin || origin.pos !== state.pos) origin = { pos: state.pos, key: step.key, val: ans(step.key) };
    var sec = C.sections[step.section];
    var editing = !!state.edit;
    var daily = dailyNow();
    var rewritingMark = (editing && state.edit.queue) || (daily && state.marks[step.key]);
    $stage.textContent = sec.label + "｜" + sec.value;

    var line = step.line;
    if (step.lineIfSkipped && !ans(step.lineIfSkipped.from)) line = step.lineIfSkipped.text;
    if (daily) line = !state.finished ? H.dailyLines.flow : state.marks[step.key] ? H.dailyLines.marked : ans(step.key) ? H.dailyLines.again : H.dailyLines.empty;
    else if (rewritingMark) line = C.rewriteLine;
    if (daily && state.daily.rewriteStep) line = H.walk.rewriteLine;
    if (daily) $screen.appendChild(dailyBanner());
    $screen.appendChild(hassy(rewritingMark ? "idea" : step.pose, line));

    $screen.appendChild(el("div", { class: "section-tag" }, [sec.label, el("span", { class: "value", text: sec.value })]));
    var q = (step.qIfEmpty && !ans(step.key)) ? step.qIfEmpty : step.q;
    if (step.qWithBest && ans("ideal_best")) q = step.qWithBest.replace("{best}", ans("ideal_best"));
    $screen.appendChild(el("h1", { class: "question", text: q }));
    if (step.sub) $screen.appendChild(el("p", { class: "sub", text: step.sub }));

    // 軸を書くときは「自分の発見」を材料として見せる
    if (step.section === "axis") $screen.appendChild(findsCard(DS.axisTitle));
    var refs = (step.refs || []).filter(function (k) { return ans(k); });
    if (refs.length) {
      $screen.appendChild(el("div", { class: "refs" }, [el("div", { class: "refs-title", text: "これまでに書いたこと" })].concat(
        refs.map(function (k) { return el("div", { class: "ref" }, [el("b", { text: labelOf(k) }), ans(k)]); }))));
    }
    if (rewritingMark) {
      $screen.appendChild(el("div", { class: "deepen" }, C.deepen.map(function (d) {
        return el("div", null, [el("b", { text: d.name }), d.q]);
      })));
    }

    var ta = el("textarea", { class: "answer", rows: "4", "aria-label": "答え", placeholder: step.placeholder || "1行でOK" });
    ta.value = state.answers[step.key] || "";
    $screen.appendChild(ta);
    safetyNote();

    var nextBtn = null, label = null;
    if (daily) {
      // 今日の1問：書いたら「これで今日の1歩」、空欄なら「今日はここまで」。ボタンは主に1つ
      label = function () { return ta.value.trim() ? H.oneStep : H.stop; };
      nextBtn = btn(label(), "btn-primary", function () {
        markSafetySeen();
        if (ans(step.key)) { answered(step.key); completeDaily(state.finished ? null : step.next); }
        else go("rest", { noHistory: true });
      });
      $actions.appendChild(nextBtn);
      $actions.appendChild(btn(C.buttons.skip, "btn-ghost", function () {
        markSafetySeen(); state.marks[step.key] = true; answered(step.key, "unsaid");
        completeDaily(state.finished ? null : step.skipNext);
      }));
    } else if (editing) {
      $actions.appendChild(btn(C.buttons.save, "btn-primary", function () { finishEdit(step); }));
      $actions.appendChild(btn(rewritingMark ? "今回はとばす" : C.buttons.backToRoadmap, "btn-ghost", function () { finishEdit(step, true); }));
    } else {
      var row = el("div", { class: "row" });
      if (state.history.length) row.appendChild(btn(C.buttons.back, "btn-secondary btn-back btn-small", back));
      label = function () { return ta.value.trim() ? C.buttons.next : C.buttons.skipEmpty; };
      nextBtn = btn(label(), "btn-primary", function () {
        markSafetySeen();
        if (ans(step.key)) { answered(step.key); go(quickTo(step, step.next)); }
        else go(quickTo(step, step.skipNext));
      });
      row.appendChild(nextBtn);
      $actions.appendChild(row);
      // 「うまく言えない」：そのまま先へ進み、ここに「言えなかった所」の印を自動でつける
      $actions.appendChild(btn(C.buttons.skip, "btn-ghost", function () {
        markSafetySeen();
        state.marks[step.key] = true;
        answered(step.key, "unsaid");
        go(quickTo(step, step.skipNext));
      }));
    }
    ta.addEventListener("input", function () {
      state.answers[step.key] = ta.value; save();
      if (nextBtn && label) nextBtn.textContent = label();
    });
  }
  // はじめての短い流れ：「なんで？」まで来たら、ロードマップに1つ載せて見せる（続きはあとで）
  function quickTo(step, to) {
    if (state.ms.first || step.id !== Q.atStep) return to;
    state.ms.first = true; state.quickOpen = true;
    state.milestone = "first";
    return "roadmap";
  }
  function isQuick() { return !state.ms.first && !state.finished; }
  function safetyNote() {
    if (state.seenSafety) return;
    $screen.appendChild(el("p", { class: "note-safe" }, [
      C.safety[0] + " ",
      el("button", { class: "linkish", type: "button", onclick: openSheet, text: "安心のきまり" }),
    ]));
  }

  // ---------- 理想カードを選ぶ（中核アクション） ----------
  // run：n＝見た枚数 / near＝「近い」/ seen＝出したカード / queue＝次に出す掘り下げ / w＝分類ごとの出しやすさ
  //      roundN＝今の区切りで見た枚数 / rounds＝区切りの数 / brk＝区切り画面 / cur＝今のカード / snaps＝ひとつもどる用
  function newRun(near) {
    return { n: 0, near: (near || []).slice(), seen: [], queue: [], w: {}, roundN: 0, rounds: 0, brk: false, cur: null, snaps: [] };
  }
  function continueRun(run, s) {
    s = s || state;
    if (!run || !run.seen) return newRun(s.answers.ideal_cards || []);
    run.roundN = 0; run.rounds = 0; run.brk = false; run.snaps = [];
    return run;
  }
  function weightOf(run, tag) { return run.w[tag] == null ? 1 : run.w[tag]; }
  function pickWeighted(list, weight) {
    var sum = 0; list.forEach(function (x) { sum += weight(x); });
    if (sum <= 0) return null;
    var r = Math.random() * sum;
    for (var i = 0; i < list.length; i++) { r -= weight(list[i]); if (r <= 0) return list[i]; }
    return list[list.length - 1];
  }
  function cardObj(id) {
    var c = CARD[id];
    if (c) return { id: id, text: c.text, tag: c.tag, kind: c.parent ? "dig" : "base", parent: c.parent };
    var x = state.customCards[id];
    return { id: id, text: x.text, tag: x.tag, kind: x.kind || "mix" };
  }
  function drawMix(run) {
    var M = DECK.mix;
    for (var t = 0; t < 30; t++) {
      var d = pickWeighted(M.doing.map(function (x, i) { return i; }), function (i) { return weightOf(run, M.doing[i].tag); });
      var w = Math.floor(Math.random() * M.where.length), h = Math.floor(Math.random() * M.who.length);
      var id = "mix-" + w + "-" + h + "-" + d;
      if (run.seen.indexOf(id) >= 0) continue;
      state.customCards[id] = { text: M.where[w] + "、" + M.who[h] + "、" + M.doing[d].text, tag: M.doing[d].tag, kind: "mix" };
      return cardObj(id);
    }
    return null;
  }
  function drawBase(run) {
    var tags = TAGS.slice();
    for (var t = 0; t < tags.length * 2; t++) {
      var tag = pickWeighted(tags, function (g) { return weightOf(run, g); });
      if (!tag) break;
      // その分類で、まだ出していないカード（1段めを先に）
      var pool = TOPS[tag].filter(function (id) { return run.seen.indexOf(id) < 0; });
      if (!pool.length) pool = Object.keys(CARD).filter(function (id) { return CARD[id].tag === tag && CARD[id].lvl === 2 && run.seen.indexOf(id) < 0; });
      if (pool.length) return cardObj(pool[Math.floor(Math.random() * pool.length)]);
      tags.splice(tags.indexOf(tag), 1);
    }
    return null;
  }
  // 次のカード：掘り下げ → 「自分の言葉で」→ 組み合わせ → 分類から（「近い」が続いた分類を多めに）
  function nextCard(run) {
    // 組み合わせ・自分の言葉は「前に出してから何枚め」で数える（掘り下げが続いても出てくるように）
    var n = run.n;
    if (run.lastOwn == null) run.lastOwn = -1;
    if (run.lastMix == null) run.lastMix = -1;
    if (n - run.lastOwn >= D.ownEvery) { run.lastOwn = n; return { id: "own", kind: "own", tag: "own" }; }
    if (n - run.lastMix >= D.mixEvery) { var m = drawMix(run); if (m) { run.lastMix = n; return m; } }
    if (run.queue.length) return cardObj(run.queue.shift());
    return drawBase(run) || drawMix(run) || { id: "own", kind: "own", tag: "own" };
  }
  function roundSize() { return isQuick() ? Q.roundSize : D.roundSize; }
  function snapshot(run) { var c = JSON.parse(JSON.stringify(run)); c.snaps = []; return c; }

  function renderCards(step) {
    var sec = C.sections[step.section], U = C.cardsUI;
    var daily = dailyNow();
    var run = state.cardRun && state.cardRun.seen ? state.cardRun : (state.cardRun = newRun(state.answers.ideal_cards || []));
    $stage.textContent = sec.label + "｜" + sec.value;
    if (daily) $screen.appendChild(dailyBanner());
    if (run.brk) return renderCardBreak(step, run);
    if (!run.cur) { run.cur = nextCard(run); save(); }
    var card = run.cur;

    $screen.appendChild(hassy(step.pose, step.line));
    $screen.appendChild(el("h1", { class: "question", text: step.q }));
    if (step.sub) $screen.appendChild(el("p", { class: "sub", text: step.sub }));

    var left = roundSize() - run.roundN;
    var bar = el("div", { class: "progress" }, [el("div", { class: "progress-fill" })]);
    bar.firstChild.style.width = Math.round(run.roundN / roundSize() * 100) + "%";
    $screen.appendChild(el("div", { class: "progress-row" }, [bar,
      el("span", { class: "progress-num", text: U.progress.replace("{n}", left) }),
      el("span", { class: "near-count", text: U.near + " " + run.near.length })]));

    var badge = null, from = null;
    if (card.kind === "dig") { badge = U.digLabel; from = U.digFrom.replace("{parent}", CARDS[card.parent]); }
    else if (card.kind === "mix") badge = U.mixLabel;
    else if (card.kind === "own") badge = U.ownLabel;

    if (card.kind === "own") {
      // 自分の言葉で書くカード
      var ta = el("textarea", { class: "answer own-input", rows: "2", "aria-label": "自分の言葉の理想", placeholder: U.ownPlaceholder });
      var $own = el("div", { class: "idea-card own" }, [
        el("span", { class: "card-badge", text: badge }),
        el("div", { class: "own-text", text: U.ownText }), ta,
      ]);
      $screen.appendChild(el("div", { class: "card-stage" }, [$own]));
      var save1 = btn(U.ownSave, "btn-primary btn-choice", function () {
        var t = ta.value.trim(); if (!t) { ta.focus(); return; }
        var id = "own-" + Date.now();
        state.customCards[id] = { text: t, tag: "own", kind: "own" };
        decide(true, id);
      });
      var row0 = el("div", { class: "row" });
      row0.appendChild(btn(U.ownSkip, "btn-secondary btn-choice", function () { decide(false); }));
      row0.appendChild(save1);
      $actions.appendChild(row0);
    } else {
      var $card = el("div", { class: "idea-card" + (card.kind === "dig" ? " dig" : card.kind === "mix" ? " mix" : ""), role: "group", "aria-label": "理想カード" }, [
        badge ? el("span", { class: "card-badge", text: badge }) : null,
        el("span", { class: "stamp stamp-near", text: U.near }),
        el("span", { class: "stamp stamp-far", text: U.far }),
        from ? el("div", { class: "dig-from", text: from }) : null,
        el("div", { class: "idea-text", text: card.text }),
        el("div", { class: "card-tag", text: TAGLABEL[card.tag] || "" }),
      ]);
      $screen.appendChild(el("div", { class: "card-stage" }, [$card]));
      $screen.appendChild(el("p", { class: "swipe-hint", text: U.swipeHint }));
      // スワイプ（左右）
      var x0 = null, dx = 0;
      $card.addEventListener("pointerdown", function (e) { x0 = e.clientX; dx = 0; $card.setPointerCapture(e.pointerId); $card.classList.add("dragging"); });
      $card.addEventListener("pointermove", function (e) {
        if (x0 === null) return;
        dx = e.clientX - x0;
        $card.style.transform = "translateX(" + dx + "px) rotate(" + (dx / 18) + "deg)";
        $card.classList.toggle("lean-near", dx > 40);
        $card.classList.toggle("lean-far", dx < -40);
      });
      var end = function () {
        if (x0 === null) return;
        x0 = null; $card.classList.remove("dragging");
        if (dx > 80) decide(true);
        else if (dx < -80) decide(false);
        else { $card.style.transform = ""; $card.classList.remove("lean-near", "lean-far"); }
      };
      $card.addEventListener("pointerup", end);
      $card.addEventListener("pointercancel", end);
      var row = el("div", { class: "row" });
      row.appendChild(btn(U.far, "btn-secondary btn-choice", function () { decide(false); }));
      row.appendChild(btn(U.near, "btn-primary btn-choice", function () { decide(true); }));
      $actions.appendChild(row);
    }
    safetyNote();

    var sub = el("div", { class: "row" });
    if (run.snaps.length) sub.appendChild(btn(U.undo, "btn-ghost btn-mini", function () { undoCard(); save(); render(); }));
    var quick = isQuick() && !daily;
    var enough = daily ? H.cardsEnoughNear : quick ? Q.enoughNear : U.enoughNear;
    if (run.near.length >= enough) sub.appendChild(btn((quick ? Q.finishEarly : U.finishEarly) + "（" + run.near.length + "）",
      quick ? "btn-secondary btn-mini btn-quick" : "btn-ghost btn-mini", function () { finishCards(step); }));
    sub.appendChild(btn(U.stop, "btn-ghost btn-mini", function () { stopCards(); }));
    $actions.appendChild(sub);

    var busy = false;
    function decide(isNear, ownId) {
      if (busy) return; busy = true;
      markSafetySeen();
      var $c = $screen.querySelector(".idea-card");
      if ($c) $c.classList.add(isNear ? "fly-right" : "fly-left");
      setTimeout(function () {
        var snap = snapshot(run);
        var id = ownId || card.id;
        if (card.id !== "own") run.seen.push(card.id);
        if (isNear) {
          if (run.near.indexOf(id) < 0) run.near.push(id);
          state.answers.ideal_cards = run.near.slice();
          state.reward = { pose: H.rewards[state.rewardN % H.rewards.length].pose, text: discoveryLine(cardDoc(id)) };
          state.rewardN++;
          recordDay();
          if (card.tag !== "own") run.w[card.tag] = Math.min(D.weightMax, weightOf(run, card.tag) * D.weightUp);
          // 掘り下げ：一段具体的なカードを次に出す
          var kids = CARD[id] ? CARD[id].kids.filter(function (k) { return run.seen.indexOf(k) < 0 && run.queue.indexOf(k) < 0; }) : [];
          kids.sort(function () { return Math.random() - 0.5; });
          run.queue = kids.slice(0, D.digMax).concat(run.queue);
        } else if (card.tag !== "own") {
          run.w[card.tag] = Math.max(D.weightMin, weightOf(run, card.tag) * D.weightDown);
        }
        run.n++; run.roundN++; run.cur = null;
        run.snaps.push(snap); if (run.snaps.length > 10) run.snaps.shift();
        state.answers.ideal_cards = run.near.slice();
        if (run.roundN >= roundSize()) { run.brk = true; run.rounds++; run.roundN = 0; }
        save(); render(); window.scrollTo(0, 0);
      }, 220);
    }
  }
  // 区切り：いちばん近い1枚へ進むか、もう少し見るか（上限あり）、今日はここまで
  function renderCardBreak(step, run) {
    var U = C.cardsUI, n = run.near.length, canMore = run.rounds < D.maxRounds;
    $screen.appendChild(hassy(n ? "guts" : "think", n ? (canMore ? U.breakLine : U.breakLast) : U.breakLineNone));
    $screen.appendChild(el("h1", { class: "question", text: n ? U.breakTitle.replace("{n}", n) : U.breakTitleNone }));
    if (n) $screen.appendChild(el("div", { class: "near-chips" }, run.near.slice(-12).map(function (id) { return el("span", { class: "chip", text: cardTextOf(state, id) }); })));
    $screen.appendChild(growthCard());
    if (n) $actions.appendChild(btn(U.toPick, "btn-primary", function () { finishCards(step); }));
    else if (canMore) $actions.appendChild(btn(U.more, "btn-primary", function () { run.brk = false; save(); render(); }));
    else $actions.appendChild(btn(U.toExp, "btn-primary", function () { finishCards(step); }));
    var sub = el("div", { class: "row" });
    if (n && canMore) sub.appendChild(btn(U.more, "btn-ghost btn-mini", function () { run.brk = false; save(); render(); }));
    sub.appendChild(btn(U.stop, "btn-ghost btn-mini", function () { stopCards(); }));
    $actions.appendChild(sub);
  }
  function undoCard() {
    var run = state.cardRun;
    if (!run.snaps || !run.snaps.length) return;
    var prev = run.snaps.pop();
    var snaps = run.snaps;
    state.cardRun = prev; prev.snaps = snaps;
    state.answers.ideal_cards = prev.near.slice();
  }
  // 「今日はここまで」：選んだ所までを残して休む（1枚でも選んでいれば今日の1歩）
  function stopCards() {
    var run = state.cardRun;
    state.answers.ideal_cards = run.near.slice();
    if (run.n > 0) { recordDay(); }
    run.cur = null;
    if (state.daily && state.pos === state.daily.step) state.daily.done = run.n > 0;
    state.edit = null;
    go("rest", { noHistory: true });
  }
  function finishCards(step) {
    var daily = dailyNow();
    var run = state.cardRun;
    var near = run.near.slice();
    run.brk = false; run.cur = null; run.roundN = 0;
    state.answers.ideal_cards = near;
    answered(step.key);
    var to;
    if (!near.length) { state.answers.ideal_best = null; to = step.skipNext; }
    else if (near.length === 1) { state.answers.ideal_best = near[0]; to = STEPS[step.next].next; }
    else { if (near.indexOf(state.answers.ideal_best) < 0) state.answers.ideal_best = null; to = step.next; }
    if (daily) return completeDaily(near.length > 1 || !state.finished ? to : null);
    if (state.edit) {
      if (near.length > 1) { state.history.push({ pos: state.pos, edit: state.edit }); state.pos = step.next; save(); render(); window.scrollTo(0, 0); return; }
      return finishEdit(step);
    }
    go(to);
  }

  // ---------- 近いカードから1枚選ぶ ----------
  function renderPick(step) {
    if (!origin || origin.pos !== state.pos) origin = { pos: state.pos, key: step.key, val: ans(step.key) };
    var sec = C.sections[step.section];
    var daily = dailyNow();
    var near = state.answers.ideal_cards || [];
    $stage.textContent = sec.label + "｜" + sec.value;
    if (daily) $screen.appendChild(dailyBanner());
    $screen.appendChild(hassy(step.pose, step.line));
    $screen.appendChild(el("h1", { class: "question", text: step.q }));
    if (step.sub) $screen.appendChild(el("p", { class: "sub", text: step.sub }));
    if (!near.length) {
      $screen.appendChild(el("p", { class: "sub", text: "まだ「近い」にしたカードがありません。" }));
      $actions.appendChild(btn("カードを選びなおす", "btn-primary", function () { go("cards"); }));
      return;
    }
    $screen.appendChild(el("div", { class: "pick-list" }, near.map(function (id) {
      var on = state.answers.ideal_best === id;
      return el("button", { class: "pick" + (on ? " on" : ""), type: "button", onclick: function () {
        state.answers.ideal_best = id;
        answered(step.key);
        if (daily) completeDaily(state.finished ? null : step.next);
        else if (state.edit) finishEdit(step);
        else go(step.next);
      } }, [cardTextOf(state, id)]);
    })));
    if (state.history.length && !state.edit && !daily) $actions.appendChild(btn(C.buttons.back, "btn-secondary btn-small", back));
  }
  function markSafetySeen() { if (!state.seenSafety) { state.seenSafety = true; save(); } }

  function startEdit(stepId, queue) {
    state.history.push({ pos: state.pos, edit: state.edit });
    state.edit = queue ? { queue: queue } : { returnTo: state.pos };
    state.pos = stepId;
    if (STEPS[stepId].type === "cards") state.cardRun = newRun(state.answers.ideal_cards || []);
    save(); render(); window.scrollTo(0, 0);
  }
  function finishEdit(step, skipped) {
    var isCardStep = !!step.type; // カード・1枚選びは answered 済み
    if (!skipped && !isCardStep && ans(step.key)) answered(step.key);
    if (state.edit && state.edit.queue) {
      if (!skipped) {
        var head = STEPS[state.edit.queue[0]];
        [step.key, head && head.key].forEach(function (k) {
          if (k && state.marks[k]) { delete state.marks[k]; state.milestone = "rewrite"; }
        });
        state.rewritten = true;
      }
      var rest = state.edit.queue.slice(1);
      if (rest.length) { state.edit = { queue: rest }; state.pos = rest[0]; save(); render(); window.scrollTo(0, 0); return; }
      state.edit = null;
      go("roadmap", { noHistory: true });
      return;
    }
    var to = (state.edit && state.edit.returnTo) || "roadmap";
    state.edit = null;
    go(to, { noHistory: true });
  }

  // ---------- 育ち具合・連続日数 ----------
  function growth() {
    var parts = C.roadmap.blocks.map(function (b) {
      var n = b.items.filter(function (it) { return ans(it.key); }).length;
      return { title: b.title, ratio: n / b.items.length };
    });
    // 歩んだ一歩も育ち具合に入れる
    parts.push({ title: H.walk.growthLabel, ratio: Math.min(1, state.walked.length / H.walk.growthGoal) });
    var total = parts.reduce(function (a, p) { return a + p.ratio; }, 0) / parts.length;
    var stage = H.stages[0];
    H.stages.forEach(function (s) { if (total >= s.min) stage = s; });
    return { parts: parts, total: total, stage: stage };
  }
  function treeSvg(p) {
    // 簡単な木：埋まるほど幹がのび、葉がふくらむ
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 80 80"); svg.setAttribute("class", "tree"); svg.setAttribute("aria-hidden", "true");
    function add(tag, at) { var n = document.createElementNS(ns, tag); Object.keys(at).forEach(function (k) { n.setAttribute(k, at[k]); }); svg.appendChild(n); return n; }
    add("rect", { x: 8, y: 70, width: 64, height: 4, rx: 2, fill: "#D3DDEE" });
    if (p <= 0) { add("ellipse", { cx: 40, cy: 66, rx: 6, ry: 4, fill: "#55688C" }); return svg; }
    var h = 8 + 34 * p, top = 70 - h;
    var r = 6 + 18 * p;
    add("rect", { x: 37, y: top + r * 0.5, width: 6, height: 70 - top - r * 0.5, rx: 3, fill: "#55688C" });
    add("circle", { cx: 40, cy: top, r: r, fill: "#003DA5", "fill-opacity": 0.25 + 0.6 * p });
    if (p >= 1) [[30, top - 4], [48, top + 2], [40, top + 10]].forEach(function (c) { add("circle", { cx: c[0], cy: c[1], r: 3.5, fill: "#F5A524" }); });
    return svg;
  }
  function growthCard() {
    var g = growth();
    return el("div", { class: "growth" }, [
      treeSvg(g.total),
      el("div", { class: "growth-body" }, [
        el("div", { class: "growth-head" }, [el("span", { text: H.growthTitle }), el("b", { text: g.stage.name + "（" + Math.round(g.total * 100) + "%）" })]),
        el("div", { class: "growth-bars" }, g.parts.map(function (p) {
          var fill = el("span", { class: "gbar-fill" }); fill.style.width = Math.round(p.ratio * 100) + "%";
          return el("div", { class: "gbar" }, [el("span", { class: "gbar-label", text: p.title }), el("span", { class: "gbar-track" }, [fill])]);
        })),
      ]),
    ]);
  }
  function streakCard(withMessage) {
    var d = state.days;
    var msg = d.total <= 1 ? H.streakFirst : d.streak === 1 ? H.streakRestart.replace("{total}", d.total - 1) : H.streakKeep;
    return el("div", { class: "streak" }, [
      el("div", { class: "streak-num" }, [el("b", { text: String(d.streak) }), el("span", { text: H.streakUnit })]),
      el("div", { class: "streak-total", text: H.totalLabel.replace("{total}", d.total) }),
      withMessage ? el("p", { class: "streak-msg", text: msg }) : null,
    ]);
  }

  // ---------- 今日の1歩：できた ----------
  function renderDone() {
    $stage.textContent = H.todayLabel;
    var r = state.reward;
    $screen.appendChild(hassy(r ? r.pose : "guts", null));
    $screen.appendChild(el("h1", { class: "rm-title center", text: H.doneTitle }));
    $screen.appendChild(streakCard(true));
    $screen.appendChild(growthCard());
    // 次にやることは1つだけ ＋「今日はここまで」
    var after = state.daily && state.daily.after;
    if (state.daily && state.daily.walked) {
      $screen.appendChild(trailCard());
      $actions.appendChild(btn(H.walk.nextButton, "btn-primary", function () { state.daily.walked = false; state.pos = "roadmap"; startEdit("next3"); }));
    } else if (after && STEPS[after]) $actions.appendChild(btn(H.continueFlow, "btn-primary", function () { go(after, { noHistory: true }); }));
    else $actions.appendChild(btn(H.toRoadmap, "btn-primary", function () { go("roadmap", { noHistory: true }); }));
    $actions.appendChild(btn(H.stop, "btn-ghost", function () { go("rest", { noHistory: true }); }));
  }
  function renderRest() {
    $stage.textContent = H.restTitle;
    $screen.appendChild(hassy(H.restPose, H.restLine));
    $screen.appendChild(el("h1", { class: "rm-title center", text: H.restTitle }));
    if (state.days.total) $screen.appendChild(streakCard(false));
    $screen.appendChild(growthCard());
    $actions.appendChild(btn(H.toRoadmap, "btn-ghost", function () { go("roadmap"); }));
    $screen.appendChild(resetLink());
  }

  // ---------- 最初の画面：名前を入れて、はじめる ----------
  function renderWelcome() {
    $stage.textContent = "";
    $screen.appendChild(buddy(W0.pose, [W0.line]));
    $screen.appendChild(el("h1", { class: "question", text: W0.q }));
    $screen.appendChild(el("p", { class: "sub", text: W0.sub }));
    var inp = el("input", { class: "name-input", type: "text", id: "nameInput", "aria-label": "名前（ニックネーム）",
      placeholder: W0.placeholder, maxlength: String(W0.maxLength), autocomplete: "off", enterkeyhint: "go" });
    inp.value = state.name || "";
    var form = el("form", { class: "welcome-form", onsubmit: function (e) { e.preventDefault(); start(); } }, [inp]);
    $screen.appendChild(form);
    $screen.appendChild(el("p", { class: "privacy", text: W0.privacy }));
    function start() {
      state.name = inp.value.trim().slice(0, W0.maxLength);
      state.started = true;
      if (!STEPS[state.pos] && !hasProgress(state)) state.pos = C.config.firstStep;
      state.history = [];
      save(); inp.blur(); render(); window.scrollTo(0, 0);
    }
    $actions.appendChild(btn(W0.start, "btn-primary", start));
  }

  // ---------- はじめからやり直す（同じ端末で次の人が使うとき）。目立たない所に置き、2回押すと消える ----------
  function resetAll() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) {}
    origin = null;
    state = blank(); save(); $sheet.hidden = true; render(); window.scrollTo(0, 0);
  }
  function resetLink() {
    var b = el("button", { class: "reset-link", type: "button", text: R.link });
    b.addEventListener("click", function () {
      if (!b.classList.contains("armed")) { b.classList.add("armed"); b.textContent = R.confirm; return; }
      resetAll();
    });
    return el("div", { class: "reset-wrap" }, [b]);
  }

  // ---------- ロードマップ ----------
  function item(it, opts) {
    var v = ans(it.key);
    var marked = !!state.marks[it.key];
    var lbl = el("span", { class: "lbl" }, [
      el("span", null, [it.label, marked ? el("span", { class: "badge", text: "印" }) : null]),
      opts.editable ? el("span", { class: "edit", text: v ? "書き直す" : "書く" }) : null,
    ]);
    var body = el("span", { class: "val" + (v ? "" : " empty"), text: v || C.roadmap.emptyText });
    var tag = opts.editable ? "button" : "div";
    var a = { class: "item" + (marked ? " marked" : "") };
    if (opts.editable) { a.type = "button"; a.onclick = function () { startEdit(it.step); }; }
    return el(tag, a, [lbl, body]);
  }
  function markQueue() {
    var q = [];
    shareBlocks().forEach(function (b) { b.items.forEach(function (it) { if (state.marks[it.key]) q.push(it.step); }); });
    return q;
  }

  function renderRoadmap() {
    $stage.textContent = "ロードマップ";
    var line = state.rewritten ? C.roadmap.lineAfterRewrite : C.roadmap.line;
    if (state.quickOpen) line = Q.roadmapLine;
    $screen.appendChild(hassy(C.roadmap.pose, line));
    $screen.appendChild(el("h1", { class: "rm-title", text: C.roadmap.title }));
    var row = el("div", { class: "rm-meta" }, [state.days.streak ? el("span", { class: "streak-chip", text: "連続 " + state.days.streak + "日" }) : null]);
    $screen.appendChild(row);
    $screen.appendChild(growthCard());
    $screen.appendChild(el("p", { class: "sub", text: "タップすると、その問いに戻って書き直せます。" }));
    C.roadmap.blocks.forEach(function (b, bi) {
      $screen.appendChild(el("section", { class: "block" }, [el("h3", { text: b.title })].concat(
        b.items.map(function (it) { return item(it, { editable: true }); })).concat([bi === 0 ? historyCard() : null])));
    });
    var trail = trailCard(); if (trail) $screen.appendChild(trail);
    $screen.appendChild(findsCard(DS.title));
    var exps = C.roadmap.experiences.filter(function (it) { return ans(it.key) || state.marks[it.key]; });
    if (exps.length) {
      $screen.appendChild(el("details", { class: "exps" }, [el("summary", { text: "たまった経験（" + exps.length + "）" })].concat(
        exps.map(function (it) { return item(it, { editable: true }); }))));
    }
    $screen.appendChild(el("p", { class: "foot-credit", text: C.credit }));
    $screen.appendChild(resetLink());

    // 次にやることは1つだけ：はじめての流れなら続き、印があれば書き直し、なければ人に見せる。＋「今日はここまで」
    var q = markQueue();
    if (state.quickOpen) $actions.appendChild(btn(Q.continueButton, "btn-primary", function () { go(Q.resumeAt); }));
    else if (q.length) $actions.appendChild(btn(C.buttons.rewriteMarked + "（" + q.length + "）", "btn-primary", function () { state.rewritten = false; startEdit(q[0], q); }));
    else $actions.appendChild(btn(C.buttons.share, "btn-primary", function () { state.rewritten = false; go("share"); }));
    $actions.appendChild(btn(H.stop, "btn-ghost", function () { state.rewritten = false; go("rest"); }));
  }

  // ---------- 人に見せる ----------
  function renderShare() {
    var S = C.share;
    $stage.textContent = S.title + "｜" + S.value;
    $screen.appendChild(hassy(S.pose, S.line));
    $screen.appendChild(el("div", { class: "section-tag" }, [S.title, el("span", { class: "value", text: S.value })]));
    $screen.appendChild(el("p", { class: "sub", text: S.lead }));
    $screen.appendChild(el("div", { class: "share-qs" }, [
      el("div", { class: "refs-title", text: "聞き手に聞いてもらうこと" }),
      el("ol", null, S.questions.map(function (q) { return el("li", { text: q }); })),
    ]));
    $screen.appendChild(el("div", { class: "section-tag" }, ["印をつける", el("span", { class: "value", text: S.markValue })]));
    $screen.appendChild(el("p", { class: "sub", text: S.markLead }));

    shareBlocks().forEach(function (b) {
      var rows = b.items.map(function (it) {
        var on = !!state.marks[it.key];
        var t = el("button", { class: "mark-toggle", type: "button", "aria-pressed": on ? "true" : "false",
          onclick: function () { if (state.marks[it.key]) delete state.marks[it.key]; else state.marks[it.key] = true; save(); render(); } },
          [on ? S.markOn : S.markOff]);
        return el("div", { class: "mark-row" }, [item(it, { editable: false }), t]);
      });
      $screen.appendChild(el("section", { class: "block" }, [el("h3", { text: b.title })].concat(rows)));
    });

    var queue = markQueue();
    var b1 = btn(C.buttons.rewriteMarked + "（" + queue.length + "）", "btn-primary", function () { if (queue.length) startEdit(queue[0], queue); });
    if (!queue.length) { b1.disabled = true; b1.style.opacity = ".45"; }
    $actions.appendChild(b1);
    $actions.appendChild(btn(C.buttons.backToRoadmap, "btn-ghost", function () { go("roadmap"); }));
  }

  // 人に見せる画面で並べるもの：ロードマップ＋（書いたか印のある）経験
  function shareBlocks() {
    var exps = C.roadmap.experiences.filter(function (it) { return ans(it.key) || state.marks[it.key]; });
    return exps.length ? C.roadmap.blocks.concat([{ title: "経験", items: exps }]) : C.roadmap.blocks;
  }

  // ---------- メニュー（安心のきまり・消す・クレジット） ----------
  function openSheet() {
    $sheetBody.innerHTML = "";
    $sheetBody.appendChild(el("p", { text: C.normal }));
    $sheetBody.appendChild(el("ul", null, C.safety.map(function (s) { return el("li", { text: s }); })));
    $sheetBody.appendChild(el("p", { class: "sub", text: C.storageNote }));

    $sheetBody.appendChild(el("h3", { text: "メニュー" }));
    $sheetBody.appendChild(btn(C.buttons.toRoadmap, "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go("roadmap"); }));
    $sheetBody.appendChild(btn(C.buttons.share, "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go("share"); }));
    $sheetBody.appendChild(btn("最初の問いへ", "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go(C.config.firstStep); }));
    var del = btn(R.link, "btn-danger btn-small", function () {
      if (!del.classList.contains("armed")) { del.classList.add("armed"); del.textContent = R.confirm; return; }
      resetAll();
    });
    $sheetBody.appendChild(del);
    $sheetBody.appendChild(el("p", { class: "sub", text: R.note }));
    $sheetBody.appendChild(el("p", { class: "credit", text: C.credit }));
    $sheet.hidden = false;
  }
  function closeSheet() { $sheet.hidden = true; markSafetySeen(); render(); }
  document.getElementById("menuBtn").addEventListener("click", openSheet);
  document.getElementById("sheetClose").addEventListener("click", closeSheet);
  $sheet.addEventListener("click", function (e) { if (e.target === $sheet) closeSheet(); });

  // ---------- 描画 ----------
  function render() {
    $screen.innerHTML = ""; $actions.innerHTML = "";
    document.getElementById("brand").textContent = C.appName;
    if (!state.started) renderWelcome();
    else if (state.pos === "roadmap") renderRoadmap();
    else if (state.pos === "share") renderShare();
    else if (state.pos === "done") renderDone();
    else if (state.pos === "rest") renderRest();
    else if (state.pos === "walk") renderWalk();
    else {
      var st = STEPS[state.pos] || STEPS[C.config.firstStep];
      if (st.type === "cards") renderCards(st);
      else if (st.type === "pick") renderPick(st);
      else renderStep(st);
    }
  }
  render();
})();
