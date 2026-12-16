// ============================================================
// 設定値（あとから変えたいときは、ここだけを書きかえる）
// ============================================================
const CONFIG = {
  KELLY_FRACTION: 0.25,       // 控えめケリーの割合（0.25 = 1/4ケリー）
  MAX_RATIO_PER_HORSE: 0.3,   // 1頭あたりの上限（0.3 = 予算の30%まで）
  BET_UNIT: 100,              // 馬券の最小単位（円）。金額はこの単位に丸める
  WIN_RATE_WARN_TOTAL: 110,   // 勝率の合計がこの値(%)を超えたら警告する
  INITIAL_ROWS: 5,            // 最初に用意する行の数
  MAX_HORSES: 18,             // 1レースの最大頭数（JRAは最大18頭）
};

// ============================================================
// 画面の部品を取得
// ============================================================
const budgetInput = document.getElementById("budget");
const budgetWarning = document.getElementById("budget-warning");
const horseRows = document.getElementById("horse-rows");
const addRowButton = document.getElementById("add-row");
const addRowHint = document.getElementById("add-row-hint");
const rateTotal = document.getElementById("rate-total");
const rateTotalValue = document.getElementById("rate-total-value");
const horseWarnings = document.getElementById("horse-warnings");
const evSummary = document.getElementById("ev-summary");
const evRows = document.getElementById("ev-rows");
const methodButtons = document.querySelectorAll(".method-button");
const allocDescription = document.getElementById("alloc-description");
const allocKellyNote = document.getElementById("alloc-kelly-note");
const allocMessage = document.getElementById("alloc-message");
const allocResult = document.getElementById("alloc-result");
const allocRows = document.getElementById("alloc-rows");
const allocTotal = document.getElementById("alloc-total");
const allocLeftover = document.getElementById("alloc-leftover");
const allocScaledNote = document.getElementById("alloc-scaled-note");
const allocZeroNote = document.getElementById("alloc-zero-note");

// ============================================================
// 数字の読み取り
// ============================================================

// 全角の数字・小数点（１２．５）を半角（12.5）に変える
function toHalfWidth(text) {
  return text.replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

// 入力欄の文字を数字に変える
//   空欄 → null（まだ入力していない）
//   数字でない → NaN（入力ミス）
function parseNumber(text) {
  const s = toHalfWidth(text).trim();
  if (s === "") return null;
  // 「12」「12.5」「12.」（入力の途中）「.5」を数字として認める
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}

// 小数点以下を最大1桁にして、見やすい文字にする（85 → "85"、85.25 → "85.3"）
function formatPercent(value) {
  return String(Math.round(value * 10) / 10);
}

// ============================================================
// 行の追加・削除
// ============================================================

// 1行分（1頭分）の入力欄を作る
function createRow(horseNumber) {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td class="col-number">
      <input class="input in-number" type="text" inputmode="numeric" autocomplete="off" aria-label="馬番">
    </td>
    <td>
      <input class="input in-odds" type="text" inputmode="decimal" autocomplete="off" placeholder="例：5.2" aria-label="オッズ（倍）">
    </td>
    <td>
      <input class="input in-rate" type="text" inputmode="decimal" autocomplete="off" placeholder="例：20" aria-label="予想勝率（%）">
    </td>
    <td class="col-delete">
      <button type="button" class="btn-delete" aria-label="この行を削除">×</button>
    </td>
  `;
  tr.querySelector(".in-number").value = horseNumber;
  return tr;
}

// 次の馬番（入力済みの最大の馬番 + 1）を決める
function nextHorseNumber() {
  let max = 0;
  for (const row of readRows()) {
    if (Number.isInteger(row.number) && row.number > max) max = row.number;
  }
  return Math.min(max + 1, CONFIG.MAX_HORSES);
}

function addRow() {
  if (horseRows.rows.length >= CONFIG.MAX_HORSES) return;
  const tr = createRow(nextHorseNumber());
  horseRows.appendChild(tr);
  tr.querySelector(".in-odds").focus();
  update();
}

function deleteRow(tr) {
  if (horseRows.rows.length <= 1) {
    // 最後の1行は消さずに、中身だけ空にする
    tr.querySelectorAll(".in-odds, .in-rate").forEach((input) => (input.value = ""));
  } else {
    tr.remove();
  }
  update();
}

// ============================================================
// 入力の読み取りとチェック
// ============================================================

// 表のすべての行を読み取る
function readRows() {
  return Array.from(horseRows.rows).map((tr, index) => ({
    tr,
    index,
    number: parseNumber(tr.querySelector(".in-number").value),
    odds: parseNumber(tr.querySelector(".in-odds").value),
    rate: parseNumber(tr.querySelector(".in-rate").value),
  }));
}

// 入力欄に「要確認」の印をつける／外す
function markInput(input, isInvalid) {
  input.classList.toggle("is-invalid", isInvalid);
  input.setAttribute("aria-invalid", isInvalid ? "true" : "false");
}

// すべての入力をチェックして、警告と勝率の合計を表示する
function validate() {
  // --- 予算 ---
  const budget = parseNumber(budgetInput.value);
  let budgetMessage = "";
  if (Number.isNaN(budget)) {
    budgetMessage = "予算は数字で入力してください。";
  } else if (budget !== null && !Number.isInteger(budget)) {
    budgetMessage = "予算は1円単位（小数なし）で入力してください。";
  } else if (budget !== null && budget < CONFIG.BET_UNIT) {
    budgetMessage = `馬券は${CONFIG.BET_UNIT}円から買えるので、予算は${CONFIG.BET_UNIT}円以上にしてみましょう。`;
  }
  markInput(budgetInput, budgetMessage !== "");
  budgetWarning.textContent = budgetMessage;
  budgetWarning.hidden = budgetMessage === "";

  // --- 馬ごと ---
  const rows = readRows();
  const messages = [];
  let total = 0;

  // 同じ馬番が2回以上あるかを数える
  const numberCount = {};
  for (const row of rows) {
    if (row.number !== null) numberCount[row.number] = (numberCount[row.number] || 0) + 1;
  }

  const reportedDuplicates = new Set(); // 重複の警告を1回だけ出すための記録

  for (const row of rows) {
    const numberOk = Number.isInteger(row.number) && row.number >= 1 && row.number <= CONFIG.MAX_HORSES;
    // 警告文の頭につける名前（馬番が正しければ「3番」、そうでなければ「3行目」）
    const label = numberOk ? `${row.number}番` : `${row.index + 1}行目`;

    // 馬番
    let numberBad = false;
    if (row.number === null) {
      numberBad = true;
      messages.push(`${label}：馬番を入力してください。`);
    } else if (!numberOk) {
      numberBad = true;
      messages.push(`${label}：馬番は1〜${CONFIG.MAX_HORSES}の整数で入力してください。`);
    } else if (numberCount[row.number] > 1) {
      numberBad = true;
      if (!reportedDuplicates.has(row.number)) {
        reportedDuplicates.add(row.number);
        messages.push(`${label}：同じ馬番が複数あります。`);
      }
    }
    markInput(row.tr.querySelector(".in-number"), numberBad);

    // オッズ
    let oddsBad = false;
    if (Number.isNaN(row.odds)) {
      oddsBad = true;
      messages.push(`${label}：オッズは数字で入力してください。`);
    } else if (row.odds !== null && row.odds < 1.0) {
      oddsBad = true;
      messages.push(`${label}：オッズは1.0以上で入力してください（単勝の最低は1.0倍です）。`);
    }
    markInput(row.tr.querySelector(".in-odds"), oddsBad);

    // 予想勝率
    let rateBad = false;
    if (Number.isNaN(row.rate)) {
      rateBad = true;
      messages.push(`${label}：予想勝率は数字で入力してください。`);
    } else if (row.rate !== null && row.rate <= 0) {
      rateBad = true;
      messages.push(`${label}：予想勝率は0より大きい数字にしてください。`);
    } else if (row.rate !== null && row.rate > 100) {
      rateBad = true;
      messages.push(`${label}：予想勝率は100以下にしてください。`);
    } else if (row.rate !== null) {
      total += row.rate; // 正しい勝率だけを合計する
    }
    markInput(row.tr.querySelector(".in-rate"), rateBad);

    // この行の状態を記録しておく（期待値の計算で使う）
    row.hasError = numberBad || oddsBad || rateBad;
    row.isReady = !row.hasError && row.odds !== null && row.rate !== null;
  }

  // --- 勝率の合計 ---
  rateTotalValue.textContent = formatPercent(total);
  const overTotal = total > CONFIG.WIN_RATE_WARN_TOTAL;
  rateTotal.classList.toggle("is-over", overTotal);
  if (overTotal) {
    messages.unshift(
      `勝率の合計が${CONFIG.WIN_RATE_WARN_TOTAL}%を超えています（いま${formatPercent(total)}%）。` +
        "全頭の勝率を足すと本来は100%前後になるので、見直してみましょう。"
    );
  }

  // --- 警告の表示 ---
  horseWarnings.replaceChildren(
    ...messages.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    })
  );

  // --- 「馬を追加」ボタン ---
  const isFull = horseRows.rows.length >= CONFIG.MAX_HORSES;
  addRowButton.disabled = isFull;
  addRowHint.textContent = isFull ? `最大${CONFIG.MAX_HORSES}頭まで入力できます。` : "";
  addRowHint.hidden = !isFull;

  // 予算は、警告が出ていないときだけ使う（空欄や入力ミスなら null）
  return { rows, budget: budgetMessage === "" ? budget : null };
}

// ============================================================
// 期待値の計算
// ============================================================

// 期待値 = 勝率 × オッズ（小数第2位までに丸める）
//   例：勝率25%・オッズ5.0倍 → 0.25 × 5.0 = 1.25
//   勝率は「%」なので、オッズ×勝率 を100で割る。
//   先に整数に丸めてから100で割ることで、小数の計算誤差を防ぐ
function calcExpectedValue(odds, rate) {
  return Math.round(odds * rate + 1e-9) / 100;
}

// オッズから見た勝率（%）= 1 ÷ オッズ（小数第1位までに丸める）
//   例：オッズ5.0倍 → 1 ÷ 5.0 = 20.0%
function calcOddsRate(odds) {
  return Math.round(1000 / odds) / 10;
}

// 期待値からプラス／マイナスを判定する（表示と同じ小数第2位の値で判定する）
function judgeExpectedValue(ev) {
  if (ev > 1) return { key: "plus", label: "＋ プラス" };
  if (ev < 1) return { key: "minus", label: "－ マイナス" };
  return { key: "even", label: "± トントン" };
}

// ============================================================
// 期待値の表示
// ============================================================

// 表の1行を作る（cells は [文字, クラス名] の並び）
function createResultRow(cells, rowClass) {
  const tr = document.createElement("tr");
  if (rowClass) tr.className = rowClass;
  for (const [text, className] of cells) {
    const td = document.createElement("td");
    td.textContent = text;
    if (className) td.className = className;
    tr.appendChild(td);
  }
  return tr;
}

function renderExpectedValues(rows) {
  // 計算できる行と、できない行に分ける
  const ready = rows
    .filter((row) => row.isReady)
    .map((row) => ({
      number: row.number,
      odds: row.odds,
      rate: row.rate,
      oddsRate: calcOddsRate(row.odds),
      ev: calcExpectedValue(row.odds, row.rate),
    }));
  const waiting = rows.filter((row) => !row.isReady);

  // 期待値の高い順に並べる（同じ値なら馬番の小さい順）
  ready.sort((a, b) => b.ev - a.ev || a.number - b.number);

  // --- 表の中身 ---
  const trs = ready.map((item) => {
    const judge = judgeExpectedValue(item.ev);
    return createResultRow(
      [
        [`${item.number}`, "col-number"],
        [`${formatPercent(item.rate)}%`],
        [`${item.oddsRate.toFixed(1)}%`],
        [item.ev.toFixed(2), "ev-value"],
        [judge.label, "ev-judge"],
      ],
      `is-${judge.key}`
    );
  });

  // 計算できない行は下にまとめる
  for (const row of waiting) {
    const numberOk = Number.isInteger(row.number) && row.number >= 1 && row.number <= CONFIG.MAX_HORSES;
    const rateOk = typeof row.rate === "number" && row.rate > 0 && row.rate <= 100;
    const oddsOk = typeof row.odds === "number" && row.odds >= 1;
    trs.push(
      createResultRow(
        [
          [numberOk ? `${row.number}` : "—", "col-number"],
          [rateOk ? `${formatPercent(row.rate)}%` : "—"],
          [oddsOk ? `${calcOddsRate(row.odds).toFixed(1)}%` : "—"],
          ["—", "ev-value"],
          [row.hasError ? "入力を確認" : "入力待ち", "ev-judge"],
        ],
        row.hasError ? "is-error" : "is-waiting"
      )
    );
  }
  evRows.replaceChildren(...trs);

  // --- 表の上のまとめ ---
  const plusNumbers = ready.filter((item) => judgeExpectedValue(item.ev).key === "plus").map((item) => `${item.number}番`);
  if (ready.length === 0) {
    evSummary.textContent = "オッズと予想勝率を入力すると、ここに期待値が表示されます。";
    evSummary.className = "summary";
  } else if (plusNumbers.length === 0) {
    evSummary.textContent = "このレースは見送り推奨（期待値がプラスの馬がいません）";
    evSummary.className = "summary is-skip";
  } else {
    evSummary.textContent = `期待値がプラスの馬：${plusNumbers.join("、")}`;
    evSummary.className = "summary is-plus";
  }

  // 資金配分で使うため、計算できた馬（期待値の高い順）を返す
  return ready;
}

// ============================================================
// 資金配分の計算
// ============================================================

// 方式ごとの名前と説明
const METHODS = {
  equal: {
    name: "均等買い",
    description: "期待値がプラスの馬に、予算を同じ額ずつ分けます。いちばんシンプルな方法です。",
  },
  proportional: {
    name: "期待値比例",
    description: "「期待値−1」（プラスの大きさ）に比例して分けます。期待値が高い馬ほど多く買います。",
  },
  kelly: {
    name: "控えめケリー",
    description:
      `ケリー基準（長い目で資金が最も増えやすい賭け金の割合を出す計算式）の1/${Math.round(1 / CONFIG.KELLY_FRACTION)}だけ買います。` +
      "当たる見込みが低い馬には少なく、予算を使い切らないことも多い、安全寄りの方法です。",
  },
};

let currentMethod = "equal"; // いま選ばれている方式

// 金額を100円単位に切り捨てる（例：3333円 → 3300円）
function floorToUnit(yen) {
  return Math.floor(yen / CONFIG.BET_UNIT + 1e-9) * CONFIG.BET_UNIT;
}

// 予算を配分する
//   targets：期待値がプラスの馬（odds と rate を持つ）
//   戻り値：馬ごとの購入額（amount）と、合計・残り
function allocate(method, targets, budget) {
  // 1. 方式ごとに、まず金額のもと（1円未満も含む）を出す
  const raw = targets.map((t) => {
    const evExact = (t.rate / 100) * t.odds; // 丸める前の期待値
    if (method === "equal") {
      return budget / targets.length;
    }
    if (method === "proportional") {
      const totalPlus = targets.reduce((sum, x) => sum + ((x.rate / 100) * x.odds - 1), 0);
      return (budget * (evExact - 1)) / totalPlus;
    }
    // kelly：f =（勝率×オッズ − 1）÷（オッズ − 1）に、1/4を掛ける
    const f = (evExact - 1) / (t.odds - 1);
    return budget * f * CONFIG.KELLY_FRACTION;
  });

  // 2. 1頭あたりの上限（予算の30%）をこえた分は使わない
  const cap = budget * CONFIG.MAX_RATIO_PER_HORSE;
  let amounts = raw.map((yen) => Math.min(yen, cap));

  // 3. 合計が予算をこえたら、全体を同じ割合で縮める
  const sum = amounts.reduce((a, b) => a + b, 0);
  if (sum > budget) {
    amounts = amounts.map((yen) => (yen * budget) / sum);
  }

  // 4. 100円単位に切り捨てる
  const items = targets.map((t, i) => ({ ...t, amount: floorToUnit(amounts[i]) }));
  const total = items.reduce((s, item) => s + item.amount, 0);
  return { items, total, leftover: budget - total, scaled: sum > budget };
}

// ============================================================
// 資金配分の表示
// ============================================================

// 金額を「1,234円」の形にする
function formatYen(yen) {
  return `${yen.toLocaleString("ja-JP")}円`;
}

// 収支を「+1,234円」「−1,234円」の形にする
function formatProfit(yen) {
  if (yen > 0) return `+${formatYen(yen)}`;
  if (yen < 0) return `−${formatYen(-yen)}`;
  return formatYen(0);
}

function renderAllocation(ready, budget) {
  // 方式の説明
  allocDescription.textContent = METHODS[currentMethod].description;
  allocKellyNote.hidden = currentMethod !== "kelly";

  const targets = ready.filter((item) => judgeExpectedValue(item.ev).key === "plus");

  // 配分を出せないときは、理由だけ表示する
  let message = "";
  if (ready.length === 0) {
    message = "期待値を計算できる馬がいると、ここに配分が表示されます。";
  } else if (targets.length === 0) {
    message = "このレースは見送り推奨のため、配分は出しません。";
  } else if (budget === null) {
    message = "予算を入力すると、配分が表示されます。";
  }
  allocMessage.textContent = message;
  allocMessage.hidden = message === "";
  allocResult.hidden = message !== "";
  if (message !== "") return;

  const result = allocate(currentMethod, targets, budget);

  // 馬ごとの行
  const trs = result.items.map((item) => {
    if (item.amount === 0) {
      const tr = createResultRow([[`${item.number}`, "col-number"], ["買わない（金額が小さすぎるため）", "no-buy"]], "is-nobuy");
      tr.cells[1].colSpan = 3;
      return tr;
    }
    const payout = Math.round(item.amount * item.odds); // 当たったときの払戻
    const profit = payout - result.total; // 当たったときの収支
    return createResultRow(
      [
        [`${item.number}`, "col-number"],
        [formatYen(item.amount), "alloc-amount"],
        [formatYen(payout)],
        [formatProfit(profit), profit > 0 ? "is-gain" : profit < 0 ? "is-loss" : ""],
      ],
      ""
    );
  });
  allocRows.replaceChildren(...trs);

  // 全体
  allocTotal.textContent = formatYen(result.total);
  allocLeftover.textContent = formatYen(result.leftover);
  allocScaledNote.hidden = !result.scaled;
  allocZeroNote.hidden = result.total > 0;
}

// ============================================================
// 入力のチェック・期待値・資金配分の表示を、まとめてやり直す
// ============================================================
function update() {
  const { rows, budget } = validate();
  const ready = renderExpectedValues(rows);
  renderAllocation(ready, budget);
}

// ============================================================
// 操作したときの動き
// ============================================================

// 入力するたびにチェックし直す
horseRows.addEventListener("input", update);
budgetInput.addEventListener("input", update);

// 入力欄から離れたとき、全角数字を半角に直して表示する
document.getElementById("input-section").addEventListener("change", (event) => {
  if (event.target.matches("input")) {
    event.target.value = toHalfWidth(event.target.value).trim();
    update();
  }
});

// 削除ボタン
horseRows.addEventListener("click", (event) => {
  const button = event.target.closest(".btn-delete");
  if (button) deleteRow(button.closest("tr"));
});

addRowButton.addEventListener("click", addRow);

// 資金配分の方式の切りかえ
for (const button of methodButtons) {
  button.addEventListener("click", () => {
    currentMethod = button.dataset.method;
    for (const b of methodButtons) {
      b.setAttribute("aria-pressed", b === button ? "true" : "false");
    }
    update();
  });
}

// ============================================================
// 最初の表示
// ============================================================
// 配分のルールの説明（CONFIG の値を変えると、この文も自動で変わる）
document.getElementById("alloc-rules").textContent =
  `期待値がプラスの馬だけが対象です。1頭あたり予算の${Math.round(CONFIG.MAX_RATIO_PER_HORSE * 100)}%までで、` +
  `金額は${CONFIG.BET_UNIT}円単位に切り捨てます。`;

for (let i = 1; i <= CONFIG.INITIAL_ROWS; i++) {
  horseRows.appendChild(createRow(i));
}
update();
