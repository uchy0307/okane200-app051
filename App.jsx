// 配当再投資シミュ — お金Note 200本シリーズ app051
// δ方式（差分保存）／ API呼び出しゼロ／ localStorage完結 ／ 永久動作
import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";

// === アプリ設定（ビルド時に注入される） ===
const APP_CONFIG = {
  "id": "app051",
  "title": "配当再投資シミュ",
  "desc": "配当を再投資した複利効果",
  "kind": "calc",
  "formulaKey": "default",
  "inputs": [
    {
      "key": "a",
      "label": "金額A",
      "suffix": "円",
      "default": 0
    },
    {
      "key": "b",
      "label": "金額B",
      "suffix": "円",
      "default": 0
    }
  ]
};

// === 計算公式レジストリ（API不要・端末内完結） ===
const FORMULAS = {
  sum: (v) => ({ "合計": Object.values(v).reduce((a,b)=>a+(+b||0),0) }),
  diff: (v) => ({ "差額": (+v.a||0) - (+v.b||0) }),
  ratio: (v) => {
    const a = +v.a||0, b = +v.b||0;
    return { "比率(%)": b ? Math.round(a/b*1000)/10 : 0 };
  },
  compound: (v) => {
    const principal = +v.principal||0, monthly = +v.monthly||0;
    const rate = (+v.rate||0)/100, years = +v.years||0;
    const n = years*12, r = rate/12;
    const fvP = principal * Math.pow(1+r, n);
    const fvM = r ? monthly * (Math.pow(1+r,n)-1)/r : monthly*n;
    const total = Math.round(fvP + fvM);
    return { "想定最終額": total, "元本累計": Math.round(principal+monthly*n), "想定運用益": total - Math.round(principal+monthly*n) };
  },
  loan: (v) => {
    const P = +v.principal||0, yr = +v.rate||0, yrs = +v.years||0;
    const r = (yr/100)/12, n = yrs*12;
    const m = (r && n) ? Math.round(P*r/(1-Math.pow(1+r,-n))) : (n? Math.round(P/n):0);
    return { "月返済額": m, "総支払額": m*n, "支払利息": m*n - P };
  },
  takehome: (v) => {
    const gross = +v.gross||0;
    const social = Math.round(gross*0.15);
    const taxable = Math.max(0, gross - social - 480000);
    const incomeTax = Math.round(taxable*0.05);
    const residentTax = Math.round(taxable*0.10);
    return { "手取り(年)": gross-social-incomeTax-residentTax, "社保概算": social, "所得税概算": incomeTax, "住民税概算": residentTax };
  },
  furusato: (v) => {
    const income = +v.income||0;
    return { "年間寄付上限の目安": Math.round(income*0.015), "実質負担": 2000 };
  },
  medical: (v) => {
    const paid = +v.paid||0, insurance = +v.insurance||0;
    return { "控除対象額": Math.max(0, paid - insurance - 100000) };
  },
  rent_ratio: (v) => {
    const i = +v.income||0, r = +v.rent||0;
    const ratio = i ? Math.round(r/i*1000)/10 : 0;
    let verdict = "適正";
    if (ratio > 35) verdict = "過大";
    else if (ratio > 25) verdict = "やや高め";
    else if (ratio < 15) verdict = "余裕あり";
    return { "家賃比率(%)": ratio, "判定": verdict };
  },
  rule72: (v) => ({ "資産2倍までの目安(年)": (+v.rate||0) ? Math.round(72/(+v.rate)*10)/10 : 0 }),
  fire: (v) => {
    const monthly = +v.monthly||0;
    return { "年間生活費": monthly*12, "FIRE必要資産(4%)": monthly*12*25 };
  },
  pct: (v) => ({ "月額積立目安": (+v.months||0) ? Math.round((+v.target||0)/(+v.months||0)) : 0 }),
  vol_inflation: (v) => {
    const nominal = (+v.rate||0)/100, inflation = (+v.inflation||0)/100;
    return { "実質リターン(%)": Math.round(((1+nominal)/(1+inflation)-1)*10000)/100 };
  },
  fx_yen: (v) => ({ "円換算": Math.round((+v.usd||0)*(+v.rate||0)) }),
  default: (v) => ({ "合計": Object.values(v).reduce((a,b)=>a+(+b||0),0) }),
};
function runFormula(vals) {
  const key = APP_CONFIG.formulaKey || "default";
  const fn = FORMULAS[key] || FORMULAS.default;
  try { return fn(vals); } catch { return { "結果": "計算エラー" }; }
}

// === localStorage キー ===
const STORE_KEY = `okane200:${APP_CONFIG.id}`;
const SHARED_KEY = "okane200:shared";

// === δ方式: 差分マージで状態保存 ===
function loadStore() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : { history: [], current: {}, meta: {} };
  } catch { return { history: [], current: {}, meta: {} }; }
}
function saveStore(s) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch {}
}
function pushShared(record) {
  try {
    const raw = localStorage.getItem(SHARED_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    if (!obj[APP_CONFIG.id]) obj[APP_CONFIG.id] = [];
    obj[APP_CONFIG.id].push({ ts: Date.now(), ...record });
    if (obj[APP_CONFIG.id].length > 200) obj[APP_CONFIG.id].shift();
    localStorage.setItem(SHARED_KEY, JSON.stringify(obj));
  } catch {}
}

// === 共通入力 ===
function NumInput({ label, value, onChange, suffix }) {
  return (
    <label style={{ display: "block", margin: "8px 0" }}>
      <div style={{ fontSize: 13, color: "#475569" }}>{label}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input type="number" inputMode="decimal"
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? 0 : parseFloat(e.target.value))}
          style={{ flex: 1, padding: "10px 12px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 16 }} />
        {suffix && <span style={{ color: "#64748b", fontSize: 13 }}>{suffix}</span>}
      </div>
    </label>
  );
}

// === KIND別ビュー ===
function CalcView({ store, setStore }) {
  const inputs = APP_CONFIG.inputs || [{key:"a",label:"金額A",suffix:"円",default:0},{key:"b",label:"金額B",suffix:"円",default:0}];
  const [vals, setVals] = useState(() => {
    const v = {}; inputs.forEach(i => v[i.key] = (store.current[i.key] ?? i.default ?? 0)); return v;
  });
  useEffect(() => { setStore(s => ({ ...s, current: { ...s.current, ...vals } })); }, [vals]);
  const result = useMemo(() => runFormula(vals), [vals]);
  const save = () => {
    setStore(s => ({ ...s, history: [{ ts: Date.now(), vals, result }, ...s.history].slice(0, 100) }));
    pushShared({ kind: "calc", vals, result });
  };
  return (
    <div>
      {inputs.map(i => (
        <NumInput key={i.key} label={i.label} suffix={i.suffix} value={vals[i.key]} onChange={v => setVals(s => ({ ...s, [i.key]: v }))} />
      ))}
      <ResultPanel result={result} />
      <button onClick={save} style={btnPrimary}>記録する</button>
      <HistoryList items={store.history} renderItem={(it) =>
        <div>{new Date(it.ts).toLocaleString()} — {fmtRecord(it)}</div>
      } />
    </div>
  );
}

function ChecklistView({ store, setStore }) {
  const items = APP_CONFIG.items || [];
  const [checked, setChecked] = useState(() => store.current.checked || {});
  useEffect(() => { setStore(s => ({ ...s, current: { ...s.current, checked } })); }, [checked]);
  const score = Object.values(checked).filter(Boolean).length;
  const ratio = items.length ? Math.round(score / items.length * 100) : 0;
  const save = () => {
    setStore(s => ({ ...s, history: [{ ts: Date.now(), score, ratio, total: items.length }, ...s.history].slice(0, 100) }));
    pushShared({ kind: "checklist", score, ratio, total: items.length });
  };
  return (
    <div>
      <div style={meterBox}>
        <div>達成: <b>{score} / {items.length}</b>（{ratio}%）</div>
        <div style={meterBar}><div style={{ ...meterFill, width: `${ratio}%` }} /></div>
      </div>
      <ul style={{ listStyle: "none", padding: 0 }}>
        {items.map((it, i) => (
          <li key={i} style={{ padding: "8px 0", borderBottom: "1px solid #e2e8f0" }}>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <input type="checkbox" checked={!!checked[i]} onChange={e => setChecked(s => ({ ...s, [i]: e.target.checked }))} />
              <span>{it}</span>
            </label>
          </li>
        ))}
      </ul>
      <button onClick={save} style={btnPrimary}>進捗を記録</button>
      <HistoryList items={store.history} renderItem={it =>
        <div>{new Date(it.ts).toLocaleString()} — {it.score}/{it.total} ({it.ratio}%)</div>
      } />
    </div>
  );
}

function QuizView({ store, setStore }) {
  const items = APP_CONFIG.items || [];
  const [answers, setAnswers] = useState(() => store.current.answers || {});
  useEffect(() => { setStore(s => ({ ...s, current: { ...s.current, answers } })); }, [answers]);
  const score = useMemo(() => items.reduce((acc, q, i) => acc + (answers[i] != null ? +answers[i] : 0), 0), [answers, items]);
  const verdict = (() => {
    const max = items.length * 4; const r = max ? score / max : 0;
    if (r < 0.33) return { label: "守備型", desc: "リスクを抑えた選択を好む傾向" };
    if (r < 0.66) return { label: "バランス型", desc: "状況に応じて柔軟に判断" };
    return { label: "攻め型", desc: "リターン重視・高ボラ許容" };
  })();
  const save = () => {
    setStore(s => ({ ...s, history: [{ ts: Date.now(), score, verdict }, ...s.history].slice(0, 100) }));
    pushShared({ kind: "quiz", score, verdict });
  };
  return (
    <div>
      {items.map((q, i) => (
        <div key={i} style={{ padding: 10, border: "1px solid #e2e8f0", borderRadius: 8, margin: "8px 0" }}>
          <div style={{ fontSize: 14, marginBottom: 6 }}>{i + 1}. {q}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[["全くそう思わない", 0], ["あまり", 1], ["どちらとも", 2], ["まあそう", 3], ["強くそう", 4]].map(([lbl, val]) => (
              <button key={val} onClick={() => setAnswers(s => ({ ...s, [i]: val }))}
                style={{ padding: "6px 10px", border: "1px solid #94a3b8", borderRadius: 6, background: answers[i] === val ? "#0ea5e9" : "white", color: answers[i] === val ? "white" : "#334155", fontSize: 12, cursor: "pointer" }}>{lbl}</button>
            ))}
          </div>
        </div>
      ))}
      <ResultPanel result={{ "スコア": score, "判定": verdict.label, "傾向": verdict.desc }} />
      <button onClick={save} style={btnPrimary}>診断を記録</button>
      <HistoryList items={store.history} renderItem={it =>
        <div>{new Date(it.ts).toLocaleString()} — {it.verdict?.label} ({it.score})</div>
      } />
    </div>
  );
}

function TrackerView({ store, setStore }) {
  const cats = APP_CONFIG.categories || ["項目A", "項目B"];
  const [amount, setAmount] = useState(0);
  const [cat, setCat] = useState(cats[0]);
  const [memo, setMemo] = useState("");
  const add = () => {
    if (!(amount > 0)) return;
    const rec = { ts: Date.now(), amount, cat, memo };
    setStore(s => ({ ...s, history: [rec, ...s.history].slice(0, 500) }));
    pushShared({ kind: "tracker", amount, cat });
    setAmount(0); setMemo("");
  };
  const summary = useMemo(() => {
    const m = {}; store.history.forEach(h => { m[h.cat] = (m[h.cat] || 0) + (+h.amount || 0); }); return m;
  }, [store.history]);
  const total = Object.values(summary).reduce((a,b)=>a+b,0);
  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <div style={{ flex: 1 }}><NumInput label="金額" value={amount} onChange={setAmount} suffix="円" /></div>
        <div>
          <div style={{ fontSize: 13, color: "#475569" }}>カテゴリ</div>
          <select value={cat} onChange={e=>setCat(e.target.value)} style={{ padding: "10px 8px", border: "1px solid #cbd5e1", borderRadius: 8 }}>
            {cats.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>
      <input value={memo} onChange={e=>setMemo(e.target.value)} placeholder="メモ（任意）" style={{ width: "100%", padding: "8px 10px", border: "1px solid #cbd5e1", borderRadius: 8, margin: "8px 0" }} />
      <button onClick={add} style={btnPrimary}>追加</button>
      <div style={{ marginTop: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>合計: {total.toLocaleString()} 円</div>
        {Object.entries(summary).map(([k,v]) => {
          const r = total ? Math.round(v/total*100) : 0;
          return (
            <div key={k} style={{ margin: "6px 0" }}>
              <div style={{ fontSize: 12 }}>{k}: {v.toLocaleString()} 円 ({r}%)</div>
              <div style={meterBar}><div style={{ ...meterFill, width: `${r}%` }} /></div>
            </div>
          );
        })}
      </div>
      <HistoryList items={store.history.slice(0, 30)} renderItem={it =>
        <div>{new Date(it.ts).toLocaleString()} — {it.cat} {(+it.amount).toLocaleString()}円 {it.memo}</div>
      } />
    </div>
  );
}

function SplitView({ store, setStore }) {
  const slots = APP_CONFIG.slots || ["生活費", "貯金", "投資", "自己投資", "予備"];
  const [total, setTotal] = useState(store.current.total || 100000);
  const [ratios, setRatios] = useState(() => store.current.ratios || slots.map(()=>Math.round(100/slots.length)));
  useEffect(() => { setStore(s => ({ ...s, current: { ...s.current, total, ratios } })); }, [total, ratios]);
  const sumR = ratios.reduce((a,b)=>a+(+b||0),0);
  const adj = (i, v) => { const arr = ratios.slice(); arr[i] = Math.max(0, Math.min(100, v|0)); setRatios(arr); };
  const save = () => {
    setStore(s => ({ ...s, history: [{ ts: Date.now(), total, ratios: ratios.slice(), sumR }, ...s.history].slice(0,100) }));
    pushShared({ kind: "split", total, ratios });
  };
  return (
    <div>
      <NumInput label="総額" value={total} onChange={setTotal} suffix="円" />
      <div style={{ fontSize: 12, color: sumR===100?"#16a34a":"#dc2626" }}>配分合計: {sumR}%（100% にしてください）</div>
      {slots.map((s, i) => (
        <div key={s} style={{ margin: "8px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>{s}</span>
            <span>{Math.round(total * (ratios[i]||0) / 100).toLocaleString()} 円</span>
          </div>
          <input type="range" min={0} max={100} value={ratios[i]||0} onChange={e => adj(i, +e.target.value)} style={{ width: "100%" }} />
          <div style={{ fontSize: 12, color: "#475569" }}>{ratios[i]||0}%</div>
        </div>
      ))}
      <button onClick={save} disabled={sumR!==100} style={{ ...btnPrimary, opacity: sumR===100?1:0.4 }}>配分を記録</button>
      <HistoryList items={store.history} renderItem={it =>
        <div>{new Date(it.ts).toLocaleString()} — 総額{(+it.total).toLocaleString()}円 / [{it.ratios.join("/")}]%</div>
      } />
    </div>
  );
}

function JournalView({ store, setStore }) {
  const prompts = APP_CONFIG.prompts || ["今日のお金で気づいたこと"];
  const [text, setText] = useState("");
  const [tag, setTag] = useState(prompts[0]);
  const add = () => {
    if (!text.trim()) return;
    setStore(s => ({ ...s, history: [{ ts: Date.now(), tag, text: text.trim() }, ...s.history].slice(0,300) }));
    pushShared({ kind: "journal", tag, len: text.length });
    setText("");
  };
  return (
    <div>
      <select value={tag} onChange={e=>setTag(e.target.value)} style={{ width: "100%", padding: 10, border: "1px solid #cbd5e1", borderRadius: 8 }}>
        {prompts.map(p => <option key={p} value={p}>{p}</option>)}
      </select>
      <textarea value={text} onChange={e=>setText(e.target.value)} placeholder="自由に書く（端末内のみ保存）" rows={5} style={{ width: "100%", padding: 10, border: "1px solid #cbd5e1", borderRadius: 8, margin: "8px 0", fontSize: 14 }} />
      <button onClick={add} style={btnPrimary}>記録する</button>
      <HistoryList items={store.history.slice(0,20)} renderItem={it =>
        <div>
          <div style={{ fontSize: 11, color: "#64748b" }}>{new Date(it.ts).toLocaleString()} ／ {it.tag}</div>
          <div style={{ whiteSpace: "pre-wrap" }}>{it.text}</div>
        </div>
      } />
    </div>
  );
}

function CompareView({ store, setStore }) {
  const cols = APP_CONFIG.columns || ["案A", "案B"];
  const rows = APP_CONFIG.rows || [
    { key: "cost", label: "月額コスト", suffix: "円" },
    { key: "merit", label: "メリット", type: "text" },
    { key: "demerit", label: "デメリット", type: "text" },
  ];
  const [data, setData] = useState(() => store.current.data || {});
  useEffect(() => { setStore(s => ({ ...s, current: { ...s.current, data } })); }, [data]);
  const upd = (c, k, v) => setData(d => ({ ...d, [c+":"+k]: v }));
  const save = () => {
    setStore(s => ({ ...s, history: [{ ts: Date.now(), data: { ...data } }, ...s.history].slice(0,30) }));
    pushShared({ kind: "compare", cols });
  };
  return (
    <div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead><tr><th style={th}>項目</th>{cols.map(c => <th key={c} style={th}>{c}</th>)}</tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.key}>
              <td style={td}>{r.label}{r.suffix?` (${r.suffix})`:""}</td>
              {cols.map(c => (
                <td key={c} style={td}>
                  <input type={r.type === "text" ? "text" : "number"} value={data[c+":"+r.key] || ""} onChange={e => upd(c, r.key, e.target.value)} style={{ width: "100%", padding: 6, border: "1px solid #cbd5e1", borderRadius: 4 }} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <button onClick={save} style={btnPrimary}>比較表を保存</button>
    </div>
  );
}

function CounterView({ store, setStore }) {
  const unit = APP_CONFIG.unit || 150;
  const label = APP_CONFIG.label || "1タップ";
  const today = new Date().toDateString();
  const cnt = store.current.counts && store.current.counts[today] || 0;
  const tap = () => {
    setStore(s => {
      const counts = { ...(s.current.counts || {}) };
      counts[today] = (counts[today] || 0) + 1;
      return { ...s, current: { ...s.current, counts }, history: [{ ts: Date.now(), unit }, ...s.history].slice(0,500) };
    });
    pushShared({ kind: "counter", unit });
  };
  const total = Object.values(store.current.counts || {}).reduce((a,b)=>a+b,0);
  const totalY = total * unit;
  return (
    <div style={{ textAlign: "center" }}>
      <div style={{ fontSize: 14, color: "#475569" }}>1タップ = {unit.toLocaleString()}円</div>
      <button onClick={tap} style={{ margin: "20px 0", padding: "30px 40px", fontSize: 24, fontWeight: 700, background: "#0ea5e9", color: "white", border: "none", borderRadius: 16, cursor: "pointer", boxShadow: "0 6px 16px rgba(14,165,233,0.35)" }}>{label}（今日 {cnt} 回）</button>
      <div>累計タップ: <b>{total}</b> 回／累計 <b>{totalY.toLocaleString()}</b> 円</div>
    </div>
  );
}

function BudgetView({ store, setStore }) {
  const slots = APP_CONFIG.slots || ["食費", "日用品", "交際", "予備"];
  const [budgets, setBudgets] = useState(store.current.budgets || slots.map(()=>30000));
  const [spents, setSpents] = useState(store.current.spents || slots.map(()=>0));
  useEffect(() => { setStore(s => ({ ...s, current: { ...s.current, budgets, spents } })); }, [budgets, spents]);
  const setB = (i,v) => { const a = budgets.slice(); a[i]=v; setBudgets(a); };
  const setS = (i,v) => { const a = spents.slice(); a[i]=v; setSpents(a); };
  const reset = () => setSpents(slots.map(()=>0));
  return (
    <div>
      {slots.map((s,i) => {
        const left = (budgets[i]||0) - (spents[i]||0);
        const r = budgets[i] ? Math.min(100, Math.round((spents[i]||0)/budgets[i]*100)) : 0;
        return (
          <div key={s} style={{ padding: 8, border: "1px solid #e2e8f0", borderRadius: 8, margin: "6px 0" }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <b>{s}</b>
              <span style={{ color: left<0?"#dc2626":"#16a34a" }}>残 {left.toLocaleString()} 円</span>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <NumInput label="予算" value={budgets[i]||0} onChange={v=>setB(i,v)} suffix="円" />
              <NumInput label="使った" value={spents[i]||0} onChange={v=>setS(i,v)} suffix="円" />
            </div>
            <div style={meterBar}><div style={{ ...meterFill, width: `${r}%`, background: r>=100?"#dc2626":"#0ea5e9" }} /></div>
          </div>
        );
      })}
      <button onClick={reset} style={btnSecondary}>使用額をリセット（次月へ）</button>
    </div>
  );
}

function TreeView({ store, setStore }) {
  const [spouse, setSpouse] = useState(store.current.spouse || "");
  const [children, setChildren] = useState(store.current.children || "");
  const [parents, setParents] = useState(store.current.parents || "");
  const [siblings, setSiblings] = useState(store.current.siblings || "");
  useEffect(() => { setStore(s => ({ ...s, current: { ...s.current, spouse, children, parents, siblings } })); }, [spouse, children, parents, siblings]);
  const heirs = (() => {
    if (children) return `第1順位：配偶者${spouse?"あり":"なし"} ＋ 子`;
    if (parents) return `第2順位：配偶者${spouse?"あり":"なし"} ＋ 直系尊属`;
    if (siblings) return `第3順位：配偶者${spouse?"あり":"なし"} ＋ 兄弟姉妹`;
    if (spouse) return "配偶者のみ";
    return "未入力";
  })();
  return (
    <div>
      <input placeholder="配偶者の名前/有無" value={spouse} onChange={e=>setSpouse(e.target.value)} style={inp} />
      <input placeholder="子（カンマ区切り）" value={children} onChange={e=>setChildren(e.target.value)} style={inp} />
      <input placeholder="父母" value={parents} onChange={e=>setParents(e.target.value)} style={inp} />
      <input placeholder="兄弟姉妹（カンマ区切り）" value={siblings} onChange={e=>setSiblings(e.target.value)} style={inp} />
      <ResultPanel result={{ "想定の相続人区分": heirs }} />
      <div style={{ fontSize: 12, color: "#64748b" }}>※ あくまで概要表示。実際の相続は専門家にご相談ください。</div>
    </div>
  );
}

function ResultPanel({ result }) {
  return (
    <div style={{ background: "#f1f5f9", padding: 12, borderRadius: 8, margin: "10px 0" }}>
      {Object.entries(result).map(([k,v]) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "2px 0" }}>
          <span style={{ color: "#475569", fontSize: 13 }}>{k}</span>
          <b>{typeof v === "number" ? v.toLocaleString() : String(v)}</b>
        </div>
      ))}
    </div>
  );
}

function HistoryList({ items, renderItem }) {
  if (!items || !items.length) return <div style={{ color: "#94a3b8", fontSize: 12, marginTop: 12 }}>まだ履歴がありません。</div>;
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ fontWeight: 600, fontSize: 13, color: "#334155" }}>履歴</div>
      <ul style={{ listStyle: "none", padding: 0, fontSize: 12 }}>
        {items.map((it, i) => <li key={i} style={{ padding: "4px 0", borderBottom: "1px dashed #e2e8f0" }}>{renderItem(it)}</li>)}
      </ul>
    </div>
  );
}

function fmtRecord(it) {
  if (it.result) return Object.entries(it.result).map(([k,v])=>`${k}:${typeof v==="number"?v.toLocaleString():v}`).join(" / ");
  return "";
}

const btnPrimary = { display: "block", width: "100%", padding: 12, marginTop: 12, background: "#0ea5e9", color: "white", border: "none", borderRadius: 8, fontWeight: 600, fontSize: 14, cursor: "pointer" };
const btnSecondary = { display: "block", width: "100%", padding: 10, marginTop: 8, background: "white", color: "#0ea5e9", border: "1px solid #0ea5e9", borderRadius: 8, fontSize: 13, cursor: "pointer" };
const inp = { width: "100%", padding: "8px 10px", margin: "4px 0", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 14 };
const meterBox = { padding: 10, background: "#f8fafc", borderRadius: 8, margin: "8px 0" };
const meterBar = { height: 8, background: "#e2e8f0", borderRadius: 4, overflow: "hidden" };
const meterFill = { height: "100%", background: "#0ea5e9", transition: "width .25s" };
const th = { padding: 6, background: "#f1f5f9", textAlign: "left", border: "1px solid #e2e8f0" };
const td = { padding: 4, border: "1px solid #e2e8f0", verticalAlign: "top" };

const KIND_VIEWS = { calc: CalcView, checklist: ChecklistView, quiz: QuizView, tracker: TrackerView, split: SplitView, journal: JournalView, compare: CompareView, counter: CounterView, budget: BudgetView, tree: TreeView };

export default function App() {
  const [store, setStore] = useState(loadStore);
  useEffect(() => { saveStore(store); }, [store]);
  const View = KIND_VIEWS[APP_CONFIG.kind] || CalcView;
  const reset = () => { if (confirm("このアプリの保存データを消しますか？")) { localStorage.removeItem(STORE_KEY); location.reload(); } };
  return (
    <div style={{ fontFamily: "system-ui, -apple-system, 'Hiragino Kaku Gothic ProN', sans-serif", maxWidth: 640, margin: "0 auto", padding: 16, color: "#0f172a" }}>
      <header style={{ borderBottom: "2px solid #0ea5e9", paddingBottom: 8, marginBottom: 12 }}>
        <div style={{ fontSize: 11, color: "#0ea5e9", fontWeight: 700, letterSpacing: 1 }}>お金Note 200本シリーズ {APP_CONFIG.id}</div>
        <h1 style={{ margin: "4px 0", fontSize: 22 }}>{APP_CONFIG.title}</h1>
        <div style={{ fontSize: 12, color: "#64748b" }}>{APP_CONFIG.desc}</div>
      </header>
      <View store={store} setStore={setStore} />
      <footer style={{ marginTop: 24, fontSize: 11, color: "#94a3b8", textAlign: "center" }}>
        <div>※ シミュレーションは概算。投資・保険・税の判断はご自身の責任で。</div>
        <div style={{ marginTop: 4 }}>API呼び出しゼロ／端末内保存／オフライン動作</div>
        <button onClick={reset} style={{ marginTop: 8, fontSize: 11, background: "transparent", border: "1px solid #cbd5e1", borderRadius: 6, padding: "4px 10px", color: "#64748b", cursor: "pointer" }}>このアプリの保存を消す</button>
      </footer>
    </div>
  );
}
