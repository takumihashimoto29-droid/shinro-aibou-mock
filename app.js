/* app.js — 画面のしくみ。問いの中身は content.js にある。 */
(function () {
  "use strict";
  var C = window.AIBOU_CONTENT;
  var STORE_KEY = "aibou.v1";
  var STEPS = {};
  var CARDS = {};
  var KEYTYPE = {};
  C.steps.forEach(function (s) { STEPS[s.id] = s; if (s.type) KEYTYPE[s.key] = s.type; });
  C.ideaCards.forEach(function (c) { CARDS[c.id] = c.text; });

  var $screen = document.getElementById("screen");
  var $actions = document.getElementById("actions");
  var $stage = document.getElementById("stage");
  var $sheet = document.getElementById("sheet");
  var $sheetBody = document.getElementById("sheetBody");

  // ---------- 保存 ----------
  function blank() {
    return { answers: {}, marks: {}, cardRun: { i: 0, near: [] }, pos: C.config.firstStep, history: [], edit: null, seenSafety: false, finished: false, rewritten: false };
  }
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = Object.assign(blank(), JSON.parse(raw));
        if (C.config.onReopen === "first") { s.pos = C.config.firstStep; s.history = []; s.edit = null; }
        if (s.pos !== "roadmap" && s.pos !== "share" && !STEPS[s.pos]) s.pos = C.config.firstStep;
        return s;
      }
    } catch (e) { /* 読めないときは新しく始める */ }
    return blank();
  }
  var state = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 保存できない環境でも動かす */ }
  }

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
  // 答えを文字にする（カードは id の配列・id で保存しているので、文言に直す）
  function ans(key) {
    var v = state.answers[key];
    if (v == null) return "";
    if (Array.isArray(v)) return v.map(function (id) { return CARDS[id] || id; }).join("／");
    if (KEYTYPE[key] === "pick") return CARDS[v] || "";
    return String(v).trim();
  }
  function labelOf(key) {
    var all = [];
    C.roadmap.blocks.forEach(function (b) { all = all.concat(b.items); });
    all = all.concat(C.roadmap.experiences);
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i].label;
    return key;
  }
  function buddy(pose, line) {
    return el("div", { class: "buddy" }, [
      el("div", { class: "buddy-img" }, [el("img", { src: "assets/hassy/" + (C.poses[pose] || C.poses.think), alt: "ハッシー" })]),
      el("div", { class: "bubble" }, [el("span", { class: "buddy-name", text: "ハッシー" }), line]),
    ]);
  }
  function btn(text, cls, onclick, extra) {
    var a = { class: "btn " + cls, type: "button", onclick: onclick };
    if (extra) Object.keys(extra).forEach(function (k) { a[k] = extra[k]; });
    return el("button", a, [text]);
  }
  function go(pos, opts) {
    opts = opts || {};
    if (!opts.noHistory) state.history.push({ pos: state.pos, edit: state.edit });
    if (state.history.length > 60) state.history.shift();
    state.pos = pos;
    if (pos === "roadmap") state.finished = true;
    if (STEPS[pos] && STEPS[pos].type === "cards") state.cardRun = { i: 0, near: [] };
    save(); render();
    window.scrollTo(0, 0);
  }
  function back() {
    var h = state.history.pop();
    if (!h) return;
    state.pos = h.pos; state.edit = h.edit;
    var st = STEPS[state.pos];
    if (st && st.type === "cards" && state.cardRun.i >= C.ideaCards.length) undoCard(true);
    save(); render(); window.scrollTo(0, 0);
  }

  // ---------- 問いの画面 ----------
  function renderStep(step) {
    var sec = C.sections[step.section];
    var editing = !!state.edit;
    var rewritingMark = editing && state.edit.queue;
    $stage.textContent = sec.label + "｜" + sec.value;

    var line = step.line;
    if (step.lineIfSkipped && !ans(step.lineIfSkipped.from)) line = step.lineIfSkipped.text;
    if (rewritingMark) line = C.rewriteLine;
    $screen.appendChild(buddy(rewritingMark ? "idea" : step.pose, line));

    $screen.appendChild(el("div", { class: "section-tag" }, [sec.label, el("span", { class: "value", text: sec.value })]));
    var q = (step.qIfEmpty && !ans(step.key)) ? step.qIfEmpty : step.q;
    if (step.qWithBest && ans("ideal_best")) q = step.qWithBest.replace("{best}", ans("ideal_best"));
    $screen.appendChild(el("h1", { class: "question", text: q }));
    if (step.sub) $screen.appendChild(el("p", { class: "sub", text: step.sub }));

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

    // 下のボタン
    if (editing) {
      $actions.appendChild(btn(C.buttons.save, "btn-primary", function () { finishEdit(step); }));
      $actions.appendChild(btn(rewritingMark ? "今回はとばす" : C.buttons.backToRoadmap, "btn-ghost", function () { finishEdit(step, true); }));
    } else {
      var row = el("div", { class: "row" });
      if (state.history.length) row.appendChild(btn(C.buttons.back, "btn-secondary btn-back btn-small", back));
      // 空欄なら「とばして次へ」、書いたら「次へ」
      var nextBtn = btn(ans(step.key) ? C.buttons.next : C.buttons.skipEmpty, "btn-primary", function () {
        markSafetySeen();
        if (ans(step.key)) { delete state.marks[step.key]; go(step.next); }
        else go(step.skipNext);
      });
      row.appendChild(nextBtn);
      $actions.appendChild(row);
      // 「うまく言えない」：そのまま先へ進み、ここに「言えなかった所」の印を自動でつける
      $actions.appendChild(btn(C.buttons.skip, "btn-ghost", function () {
        markSafetySeen();
        state.marks[step.key] = true;
        go(step.skipNext);
      }));
    }
    ta.addEventListener("input", function () {
      state.answers[step.key] = ta.value; save();
      if (nextBtn) nextBtn.textContent = ta.value.trim() ? C.buttons.next : C.buttons.skipEmpty;
    });
  }
  function safetyNote() {
    if (state.seenSafety) return;
    $screen.appendChild(el("p", { class: "note-safe" }, [
      C.safety[0] + " ",
      el("button", { class: "linkish", type: "button", onclick: openSheet, text: "安心のきまり" }),
    ]));
  }

  // ---------- 理想カードを選ぶ（中核アクション） ----------
  function renderCards(step) {
    var sec = C.sections[step.section], U = C.cardsUI, cards = C.ideaCards;
    var run = state.cardRun || (state.cardRun = { i: 0, near: [] });
    if (run.i >= cards.length) run.i = cards.length - 1;
    var card = cards[run.i];
    $stage.textContent = sec.label + "｜" + sec.value;
    $screen.appendChild(buddy(step.pose, step.line));
    $screen.appendChild(el("h1", { class: "question", text: step.q }));
    if (step.sub) $screen.appendChild(el("p", { class: "sub", text: step.sub }));

    var bar = el("div", { class: "progress" }, [el("div", { class: "progress-fill" })]);
    bar.firstChild.style.width = Math.round(run.i / cards.length * 100) + "%";
    $screen.appendChild(el("div", { class: "progress-row" }, [bar,
      el("span", { class: "progress-num", text: (run.i + 1) + " / " + cards.length }),
      el("span", { class: "near-count", text: U.near + " " + run.near.length })]));

    var $card = el("div", { class: "idea-card", role: "group", "aria-label": "理想カード" }, [
      el("span", { class: "stamp stamp-near", text: U.near }),
      el("span", { class: "stamp stamp-far", text: U.far }),
      el("div", { class: "idea-text", text: card.text }),
    ]);
    $screen.appendChild(el("div", { class: "card-stage" }, [$card]));
    $screen.appendChild(el("p", { class: "swipe-hint", text: U.swipeHint }));
    safetyNote();

    var busy = false;
    function decide(isNear) {
      if (busy) return; busy = true;
      markSafetySeen();
      $card.classList.add(isNear ? "fly-right" : "fly-left");
      setTimeout(function () {
        if (isNear) run.near.push(card.id);
        run.i++;
        save();
        if (run.i >= cards.length) finishCards(step); else { render(); }
      }, 220);
    }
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
    function end() {
      if (x0 === null) return;
      x0 = null; $card.classList.remove("dragging");
      if (dx > 80) decide(true);
      else if (dx < -80) decide(false);
      else { $card.style.transform = ""; $card.classList.remove("lean-near", "lean-far"); }
    }
    $card.addEventListener("pointerup", end);
    $card.addEventListener("pointercancel", end);

    var row = el("div", { class: "row" });
    row.appendChild(btn(U.far, "btn-secondary btn-choice", function () { decide(false); }));
    row.appendChild(btn(U.near, "btn-primary btn-choice", function () { decide(true); }));
    $actions.appendChild(row);
    var sub = el("div", { class: "row" });
    if (run.i > 0) sub.appendChild(btn(U.undo, "btn-ghost", function () { undoCard(); save(); render(); }));
    if (run.near.length >= U.enoughNear) sub.appendChild(btn(U.finishEarly + "（" + run.near.length + "）", "btn-ghost", function () { finishCards(step); }));
    if (sub.childNodes.length) $actions.appendChild(sub);
  }
  function undoCard(fromEnd) {
    var run = state.cardRun;
    if (!run || run.i <= 0) return;
    run.i = Math.min(run.i, C.ideaCards.length) - 1;
    var id = C.ideaCards[run.i].id, k = run.near.indexOf(id);
    if (k >= 0) run.near.splice(k, 1);
  }
  function finishCards(step) {
    var near = state.cardRun.near.slice();
    state.answers.ideal_cards = near;
    if (!near.length) {
      state.answers.ideal_best = null;
      if (state.edit) return finishEdit(step);
      return go(step.skipNext);
    }
    if (near.length === 1) {
      state.answers.ideal_best = near[0];
      if (state.edit) return finishEdit(step);
      return go(STEPS[step.next].next);
    }
    if (near.indexOf(state.answers.ideal_best) < 0) state.answers.ideal_best = null;
    if (state.edit) { state.history.push({ pos: state.pos, edit: state.edit }); state.pos = step.next; save(); render(); window.scrollTo(0, 0); return; }
    go(step.next);
  }

  // ---------- 近いカードから1枚選ぶ ----------
  function renderPick(step) {
    var sec = C.sections[step.section];
    var near = state.answers.ideal_cards || [];
    $stage.textContent = sec.label + "｜" + sec.value;
    $screen.appendChild(buddy(step.pose, step.line));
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
        state.answers.ideal_best = id; save();
        if (state.edit) finishEdit(step); else go(step.next);
      } }, [CARDS[id] || id]);
    })));
    if (state.history.length && !state.edit) $actions.appendChild(btn(C.buttons.back, "btn-secondary btn-small", back));
  }
  function markSafetySeen() { if (!state.seenSafety) { state.seenSafety = true; save(); } }

  function startEdit(stepId, queue) {
    state.history.push({ pos: state.pos, edit: state.edit });
    state.edit = queue ? { queue: queue } : { returnTo: state.pos };
    state.pos = stepId;
    save(); render(); window.scrollTo(0, 0);
  }
  function finishEdit(step, skipped) {
    if (state.edit && state.edit.queue) {
      if (!skipped) {
        delete state.marks[step.key];
        var head = STEPS[state.edit.queue[0]]; if (head) delete state.marks[head.key];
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

  function renderRoadmap() {
    $stage.textContent = "ロードマップ";
    var line = state.rewritten ? C.roadmap.lineAfterRewrite : C.roadmap.line;
    $screen.appendChild(buddy(C.roadmap.pose, line));
    $screen.appendChild(el("h1", { class: "rm-title", text: C.roadmap.title }));
    $screen.appendChild(el("p", { class: "sub", text: "タップすると、その問いに戻って書き直せます。" }));
    C.roadmap.blocks.forEach(function (b) {
      $screen.appendChild(el("section", { class: "block" }, [el("h3", { text: b.title })].concat(
        b.items.map(function (it) { return item(it, { editable: true }); }))));
    });
    var exps = C.roadmap.experiences.filter(function (it) { return ans(it.key) || state.marks[it.key]; });
    if (exps.length) {
      $screen.appendChild(el("details", { class: "exps" }, [el("summary", { text: "たまった経験（" + exps.length + "）" })].concat(
        exps.map(function (it) { return item(it, { editable: true }); }))));
    }
    $screen.appendChild(el("p", { class: "foot-credit", text: C.credit }));

    $actions.appendChild(btn(C.buttons.share, "btn-primary", function () { state.rewritten = false; go("share"); }));
    $actions.appendChild(btn("最初の問いから、もう一度考える", "btn-ghost", function () { state.rewritten = false; go(C.config.firstStep); }));
  }

  // ---------- 人に見せる ----------
  function renderShare() {
    var S = C.share;
    $stage.textContent = S.title + "｜" + S.value;
    $screen.appendChild(buddy(S.pose, S.line));
    $screen.appendChild(el("div", { class: "section-tag" }, [S.title, el("span", { class: "value", text: S.value })]));
    $screen.appendChild(el("p", { class: "sub", text: S.lead }));
    $screen.appendChild(el("div", { class: "share-qs" }, [
      el("div", { class: "refs-title", text: "聞き手に聞いてもらうこと" }),
      el("ol", null, S.questions.map(function (q) { return el("li", { text: q }); })),
    ]));
    $screen.appendChild(el("div", { class: "section-tag" }, ["印をつける", el("span", { class: "value", text: S.markValue })]));
    $screen.appendChild(el("p", { class: "sub", text: S.markLead }));

    var count = 0;
    shareBlocks().forEach(function (b) {
      var rows = b.items.map(function (it) {
        var on = !!state.marks[it.key];
        if (on) count++;
        var t = el("button", { class: "mark-toggle", type: "button", "aria-pressed": on ? "true" : "false",
          onclick: function () { if (state.marks[it.key]) delete state.marks[it.key]; else state.marks[it.key] = true; save(); render(); } },
          [on ? S.markOn : S.markOff]);
        return el("div", { class: "mark-row" }, [item(it, { editable: false }), t]);
      });
      $screen.appendChild(el("section", { class: "block" }, [el("h3", { text: b.title })].concat(rows)));
    });

    var queue = [];
    shareBlocks().forEach(function (b) { b.items.forEach(function (it) { if (state.marks[it.key]) queue.push(it.step); }); });
    var b1 = btn(C.buttons.rewriteMarked + "（" + count + "）", "btn-primary", function () { if (queue.length) startEdit(queue[0], queue); });
    if (!count) b1.disabled = true, b1.style.opacity = ".45";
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
    $sheetBody.appendChild(btn("最初の問いへ", "btn-secondary btn-small", function () { closeSheet(); state.edit = null; go(C.config.firstStep); }));
    var del = btn("書いたことを全部消す", "btn-danger btn-small", function () {
      if (!del.classList.contains("armed")) { del.classList.add("armed"); del.textContent = "本当に消す（もう一度押す）"; return; }
      try { localStorage.removeItem(STORE_KEY); } catch (e) {}
      state = blank(); closeSheet(); render(); window.scrollTo(0, 0);
    });
    $sheetBody.appendChild(del);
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
    if (state.pos === "roadmap") renderRoadmap();
    else if (state.pos === "share") renderShare();
    else {
      var st = STEPS[state.pos] || STEPS[C.config.firstStep];
      if (st.type === "cards") renderCards(st);
      else if (st.type === "pick") renderPick(st);
      else renderStep(st);
    }
  }
  render();
})();
