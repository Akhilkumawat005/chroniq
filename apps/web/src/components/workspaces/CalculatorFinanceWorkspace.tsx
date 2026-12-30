import { Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import {
  UNIT_FACTORS,
  computeEmi,
  computeSip,
  convertUnit,
  countWorkingDays,
  evaluateMathExpression,
  factorial,
  gcd,
  isPrime,
  isoWeekNumber,
  lcm,
  numberToWords,
  primeFactors,
  solveQuadratic,
  toRoman,
  type UnitFamily
} from '../../lib/ops/calc-ops.ts';
import { WorkspaceFrame } from './WorkspaceFrame.tsx';

interface Props {
  readonly tool: ChroniqTool;
  readonly isFavorite: boolean;
  readonly onToggleFavorite: (id: string) => void;
  readonly onOpenTool: (t: ChroniqTool) => void;
  readonly onSelectCategory: (cat: ChroniqTool['category']) => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPipeline: () => void;
}

const CALC_DEFAULTS: Readonly<Record<string, readonly [number, number, number, string, string, string]>> = {
  emi: [500000, 8.5, 60, 'Principal', 'Annual Rate (%)', 'Tenure (months)'],
  sip: [5000, 12, 10, 'Monthly Deposit', 'Expected Return (%)', 'Duration (years)'],
  cagr: [10000, 18000, 5, 'Start Value', 'End Value', 'Years'],
  'simple-int': [10000, 8, 3, 'Principal', 'Rate (%)', 'Years'],
  'compound-int': [10000, 8, 5, 'Principal', 'Annual Rate (%)', 'Years'],
  rule72: [10000, 9, 0, 'Amount', 'Annual Return (%)', 'Unused'],
  inflation: [1000, 6, 10, 'Current Cost', 'Inflation (%)', 'Years'],
  savings: [12000, 0, 12, 'Goal Amount', 'Unused', 'Months'],
  salary: [60000, 0, 0, 'Annual Salary', 'Unused', 'Unused'],
  discount: [1000, 20, 0, 'Original Price', 'Discount (%)', 'Unused'],
  vat: [1000, 18, 0, 'Net Amount', 'Tax (%)', 'Unused'],
  tip: [120, 15, 4, 'Bill Total', 'Tip (%)', 'People'],
  'unit-price': [120, 500, 750, 'Pack A Price', 'Pack A Qty', 'Pack B Qty'],
  fuel: [300, 15, 100, 'Distance (km)', 'Efficiency (km/L)', 'Fuel Price / L'],
  electricity: [500, 8, 0.15, 'Power (W)', 'Hours / Day', 'Cost / kWh'],
  bmi: [70, 175, 0, 'Weight (kg)', 'Height (cm)', 'Unused'],
  calorie: [70, 175, 26, 'Weight (kg)', 'Height (cm)', 'Age (years)'],
  pace: [10, 50, 0, 'Distance (km)', 'Time (min)', 'Unused'],
  percent: [1000, 15, 0, 'Value A', 'Percent / Value B', 'Unused'],
  'percent-chg': [100, 125, 0, 'Initial Value', 'New Value', 'Unused'],
  ratio: [16, 9, 0, 'Value A', 'Value B', 'Unused'],
  proportion: [2, 5, 10, 'A', 'B', 'C'],
  modulo: [17, 5, 0, 'Dividend', 'Divisor', 'Unused'],
  gcd: [48, 18, 0, 'Integer A', 'Integer B', 'Unused'],
  prime: [97, 0, 0, 'Integer', 'Unused', 'Unused'],
  factorial: [12, 0, 0, 'n (0–170)', 'Unused', 'Unused'],
  log: [1000, 10, 0, 'Value', 'Base', 'Unused'],
  quadratic: [1, -3, 2, 'a (x²)', 'b (x)', 'c'],
  roman: [2026, 0, 0, 'Number (1–3999)', 'Unused', 'Unused'],
  words: [2026, 0, 0, 'Number', 'Unused', 'Unused'],
  margin: [60, 100, 0, 'Cost', 'Revenue', 'Unused'],
  markup: [60, 100, 0, 'Cost', 'Selling Price', 'Unused'],
  breakeven: [10000, 50, 30, 'Fixed Costs', 'Unit Price', 'Unit Cost'],
  roi: [1000, 1450, 0, 'Invested', 'Returned', 'Unused'],
  roas: [500, 2200, 0, 'Ad Spend', 'Ad Revenue', 'Unused'],
  cpc: [500, 250, 0, 'Ad Spend', 'Clicks', 'Unused'],
  cpm: [500, 100000, 0, 'Ad Spend', 'Impressions', 'Unused'],
  ctr: [10000, 320, 0, 'Impressions', 'Clicks', 'Unused'],
  conv: [500, 24, 0, 'Visits', 'Conversions', 'Unused'],
  commission: [25000, 8, 0, 'Sales Total', 'Rate (%)', 'Unused'],
  revenue: [250, 49, 0, 'Units', 'Unit Price', 'Unused'],
  freelance: [80000, 30, 48, 'Target Annual', 'Billable Hrs/Wk', 'Weeks/Yr'],
  'invoice-hours': [12, 95, 0, 'Hours', 'Hourly Rate', 'Unused']
};

export default function CalculatorFinanceWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;
  const def = CALC_DEFAULTS[p] ?? [100000, 8.5, 60, 'Input A', 'Input B', 'Input C'];

  const [expr, setExpr] = useState('sqrt(144) + (2^5) * 3');
  const [a, setA] = useState(def[0]);
  const [b, setB] = useState(def[1]);
  const [c, setC] = useState(def[2]);
  const [packBPrice, setPackBPrice] = useState(165);
  const [baseIn, setBaseIn] = useState('255');
  const [dateA, setDateA] = useState('2026-01-01');
  const [dateB, setDateB] = useState('2026-12-31');
  const [daysOffset, setDaysOffset] = useState(90);
  const [epochSec, setEpochSec] = useState(Math.floor(Date.now() / 1000));

  // Timer / Stopwatch / Pomodoro
  const [seconds, setSeconds] = useState(p === 'pomodoro' ? 1500 : p === 'timer' ? 300 : 0);
  const [running, setRunning] = useState(false);

  // Unit converter (exclude 'unit-price', which is a price-per-unit calculator)
  const isUnitConverter = p.startsWith('unit-') && p !== 'unit-price';
  const initialUnitFamily: UnitFamily =
    isUnitConverter && (p.slice(5) === 'temperature' || p.slice(5) in UNIT_FACTORS)
      ? (p.slice(5) as UnitFamily)
      : 'storage';
  const [unitFamily, setUnitFamily] = useState<UnitFamily>(initialUnitFamily);
  const unitOptions = unitFamily === 'temperature' ? ['C', 'F', 'K'] : Object.keys(UNIT_FACTORS[unitFamily]);
  const [uFrom, setUFrom] = useState(unitOptions[0] ?? 'B');
  const [uTo, setUTo] = useState(unitOptions[2] ?? unitOptions[1] ?? 'KB');
  const [uVal, setUVal] = useState(1024);

  // Printable Business Document Builder
  const [docVendor, setDocVendor] = useState('Chroniq Studio');
  const [docClient, setDocClient] = useState('Client Name Ltd.');
  const [docNumber, setDocNumber] = useState('CHQ-2026-001');
  const [docItems, setDocItems] = useState('Architecture Review, 4, 150\nLocal Deployment Setup, 6, 125');
  const [taxPct, setTaxPct] = useState(10);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSeconds((s) => {
        if (p === 'stopwatch') return s + 1;
        const next = Math.max(0, s - 1);
        if (next === 0) setRunning(false);
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, p]);

  const parsedDocRows = useMemo(() => {
    return docItems
      .split(/\r?\n/)
      .map((line) => line.split(',').map((s) => s.trim()))
      .filter((parts) => parts.length >= 3)
      .map(([desc, qty, price]) => {
        const q = Number(qty) || 0;
        const pr = Number(price) || 0;
        return { desc: desc ?? 'Item', qty: q, price: pr, total: q * pr };
      });
  }, [docItems]);
  const docSub = parsedDocRows.reduce((acc, r) => acc + r.total, 0);
  const docTax = (docSub * taxPct) / 100;

  const parseIsoDateUtc = (s: string): Date => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    if (!m) return new Date(NaN);
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  };

  const result = useMemo((): string => {
    try {
      if (p === 'sci') return `${evaluateMathExpression(expr)}`;
      if (p === 'percent') {
        if (b === 0) return `${b}% of ${a} = 0.0000\nCannot divide by zero for percentage share.`;
        return `${b}% of ${a} = ${((a * b) / 100).toFixed(4)}\n${a} is ${((a / b) * 100).toFixed(2)}% of ${b}`;
      }
      if (p === 'percent-chg') return a === 0 ? 'Cannot divide by zero when initial value is 0.' : `Change from ${a} to ${b}: ${(((b - a) / a) * 100).toFixed(2)}%`;
      if (p === 'ratio') {
        const g = gcd(a, b);
        if (g === 0) return 'Enter at least one non-zero integer.';
        return `Simplified: ${Math.trunc(a) / g} : ${Math.trunc(b) / g} (GCD = ${g})`;
      }
      if (p === 'proportion') return a === 0 ? 'Cannot solve proportion when A = 0.' : `${a} : ${b} = ${c} : x  ⇒  x = ${((b * c) / a).toFixed(4)}`;
      if (p === 'modulo') return b === 0 ? 'Cannot divide by zero.' : `Quotient = ${Math.trunc(a / b)} | Remainder = ${a % b}`;
      if (p === 'gcd') return `GCD(${Math.trunc(a)}, ${Math.trunc(b)}) = ${gcd(a, b)}\nLCM = ${lcm(a, b)}`;
      if (p === 'prime') return `${Math.trunc(a)} is ${isPrime(a) ? 'PRIME' : 'COMPOSITE'}\nFactors: ${primeFactors(a).join(' × ') || 'none'}`;
      if (p === 'factorial') {
        const n = Math.trunc(a);
        if (!Number.isFinite(a) || n < 0 || n !== a) return 'Enter a non-negative integer n (0–170).';
        if (n > 170) return 'Overflow: values above 170! exceed IEEE-754 double range.';
        return `${n}! = ${factorial(n)}`;
      }
      if (p === 'log') {
        if (a <= 0 || b <= 0 || b === 1) return 'Value and base must be > 0, and base cannot equal 1.';
        return `log10(${a}) = ${Math.log10(a).toFixed(6)}\nln(${a}) = ${Math.log(a).toFixed(6)}\nlog_${b}(${a}) = ${(Math.log(a) / Math.log(b)).toFixed(6)}`;
      }
      if (p === 'quadratic') return solveQuadratic(a, b, c);
      if (p === 'roman') return `${Math.trunc(a)} → ${toRoman(a)}`;
      if (p === 'words') return numberToWords(a);
      if (p === 'base') {
        const n = parseInt(baseIn, 10);
        if (!Number.isFinite(n)) return 'Enter valid integer';
        return `DEC: ${n}\nHEX: 0x${n.toString(16).toUpperCase()}\nOCT: 0o${n.toString(8)}\nBIN: 0b${n.toString(2)}`;
      }
      if (isUnitConverter) {
        return `${uVal} ${uFrom} = ${convertUnit(unitFamily, uVal, uFrom, uTo).toFixed(6)} ${uTo}`;
      }
      if (p === 'date-diff') {
        const da = parseIsoDateUtc(dateA); const db = parseIsoDateUtc(dateB);
        if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return 'Select valid start and end dates.';
        const days = Math.round((db.getTime() - da.getTime()) / 86400000);
        return `Difference: ${days} days (${(days / 7).toFixed(1)} weeks, ~${(days / 30.4375).toFixed(1)} months)`;
      }
      if (p === 'add-days') {
        const d = parseIsoDateUtc(dateA);
        if (Number.isNaN(d.getTime())) return 'Select a valid base date.';
        d.setUTCDate(d.getUTCDate() + Math.trunc(daysOffset));
        return `${dateA} + (${Math.trunc(daysOffset)} days) = ${d.toISOString().slice(0, 10)}`;
      }
      if (p === 'age') {
        const dob = parseIsoDateUtc(dateA); const now = new Date();
        if (Number.isNaN(dob.getTime())) return 'Select a valid birth date.';
        const yrs = Math.floor((now.getTime() - dob.getTime()) / (365.2425 * 86400000));
        return `Approximate age: ${yrs} years`;
      }
      if (p === 'working-days') {
        const da = parseIsoDateUtc(dateA); const db = parseIsoDateUtc(dateB);
        if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return 'Select valid start and end dates.';
        return `Mon–Fri working days: ${countWorkingDays(da, db)}`;
      }
      if (p === 'week') {
        const d = parseIsoDateUtc(dateA);
        if (Number.isNaN(d.getTime())) return 'Select a valid date.';
        return `ISO Week Number of ${dateA}: W${String(isoWeekNumber(d)).padStart(2, '0')}`;
      }
      if (p === 'timestamp') {
        const d = new Date(epochSec * 1000);
        return `Epoch (s): ${epochSec}\nISO UTC: ${d.toISOString()}\nLocal: ${d.toString()}`;
      }
      if (p === 'timezone') {
        const d = new Date();
        return ['UTC', 'America/New_York', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Tokyo']
          .map((tz) => `${tz.padEnd(20, ' ')} ${new Intl.DateTimeFormat('en-GB', { timeZone: tz, dateStyle: 'short', timeStyle: 'medium' }).format(d)}`)
          .join('\n');
      }
      if (p === 'emi') {
        const r = computeEmi(a, b, c);
        return `Monthly Payment: ${r.emi.toFixed(2)}\nTotal Interest: ${r.totalInterest.toFixed(2)}\nTotal Payment: ${r.totalPayment.toFixed(2)}`;
      }
      if (p === 'sip') {
        const r = computeSip(a, b, c);
        return `Invested: ${r.invested.toFixed(2)}\nProjected Value: ${r.maturity.toFixed(2)}\nEstimated Gain: ${r.gain.toFixed(2)}`;
      }
      if (p === 'cagr') return a <= 0 || b < 0 || c <= 0 ? 'Start value and years must be > 0.' : `CAGR: ${((Math.pow(b / a, 1 / c) - 1) * 100).toFixed(2)}%`;
      if (p === 'simple-int') return `Interest: ${((a * b * c) / 100).toFixed(2)}\nTotal: ${(a + (a * b * c) / 100).toFixed(2)}`;
      if (p === 'compound-int') return `Future Value (annual comp): ${(a * Math.pow(1 + b / 100, c)).toFixed(2)}`;
      if (p === 'rule72') return b <= 0 ? 'Annual return (%) must be > 0.' : `At ${b}% annual return, funds double in ~${(72 / b).toFixed(1)} years.`;
      if (p === 'inflation') return `Future cost equiv: ${(a * Math.pow(1 + b / 100, c)).toFixed(2)}`;
      if (p === 'savings') return c <= 0 ? 'Months must be > 0.' : `Monthly deposit needed (approx): ${(a / c).toFixed(2)}`;
      if (p === 'salary') return `Annual: ${a.toFixed(2)}\nMonthly: ${(a / 12).toFixed(2)}\nWeekly: ${(a / 52).toFixed(2)}\nHourly (2080h): ${(a / 2080).toFixed(2)}`;
      if (p === 'discount') return `Discount: ${((a * b) / 100).toFixed(2)}\nFinal Price: ${(a - (a * b) / 100).toFixed(2)}`;
      if (p === 'vat') return `Net: ${a.toFixed(2)}\nTax (${b}%): ${((a * b) / 100).toFixed(2)}\nGross: ${(a * (1 + b / 100)).toFixed(2)}`;
      if (p === 'tip') return `Tip (${b}%): ${((a * b) / 100).toFixed(2)}\nTotal: ${(a * (1 + b / 100)).toFixed(2)}\nPer Person (${Math.max(1, c)}): ${((a * (1 + b / 100)) / Math.max(1, c)).toFixed(2)}`;
      if (p === 'unit-price') {
        if (b <= 0 || c <= 0) return 'Pack quantities must be > 0.';
        const unitA = a / b;
        const unitB = packBPrice / c;
        const winner = unitA < unitB ? 'Pack A is cheaper per unit' : unitB < unitA ? 'Pack B is cheaper per unit' : 'Both packs cost the same per unit';
        return `Pack A: ${unitA.toFixed(4)} / unit\nPack B: ${unitB.toFixed(4)} / unit\n${winner}`;
      }
      if (p === 'fuel') return b <= 0 ? 'Efficiency (km/L) must be > 0.' : `Estimated Fuel Cost: ${((a / b) * c).toFixed(2)}`;
      if (p === 'electricity') return `Monthly kWh: ${((a * b * 30) / 1000).toFixed(2)}\nEst. Cost: ${(((a * b * 30) / 1000) * c).toFixed(2)}`;
      if (p === 'bmi') {
        if (b <= 0) return 'Height (cm) must be > 0.';
        const bmi = a / Math.pow(b / 100, 2);
        return `BMI: ${bmi.toFixed(1)} (${bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Normal' : bmi < 30 ? 'Overweight' : 'Obese'})`;
      }
      if (p === 'calorie') {
        const bmrMale = 10 * a + 6.25 * b - 5 * c + 5;
        const bmrFemale = 10 * a + 6.25 * b - 5 * c - 161;
        return `Mifflin-St Jeor (Moderate activity ×1.55):\nMale est.: BMR ${Math.round(bmrMale)} / TDEE ${Math.round(bmrMale * 1.55)} kcal/day\nFemale est.: BMR ${Math.round(bmrFemale)} / TDEE ${Math.round(bmrFemale * 1.55)} kcal/day`;
      }
      if (p === 'pace') return a <= 0 || b <= 0 ? 'Distance and time must be > 0.' : `Pace: ${(b / a).toFixed(2)} min/km · Speed: ${((a / b) * 60).toFixed(2)} km/h`;
      if (p === 'margin') return b === 0 ? 'Revenue cannot be 0.' : `Profit: ${(b - a).toFixed(2)}\nGross Margin: ${(((b - a) / b) * 100).toFixed(2)}%`;
      if (p === 'markup') return a === 0 || b === 0 ? 'Cost and selling price must be non-zero.' : `Markup: ${(((b - a) / a) * 100).toFixed(2)}%\nMargin: ${(((b - a) / b) * 100).toFixed(2)}%`;
      if (p === 'breakeven') return b <= c ? 'Unit price must exceed unit cost to break even.' : `Break-even units: ${Math.ceil(a / (b - c))}`;
      if (p === 'roi') return a === 0 ? 'Invested amount cannot be 0.' : `Net Gain: ${(b - a).toFixed(2)}\nROI: ${(((b - a) / a) * 100).toFixed(2)}%`;
      if (p === 'roas') return a === 0 ? 'Ad spend cannot be 0.' : `ROAS: ${(b / a).toFixed(2)}×`;
      if (p === 'cpc') return b === 0 ? 'Clicks cannot be 0.' : `CPC: ${(a / b).toFixed(4)}`;
      if (p === 'cpm') return b === 0 ? 'Impressions cannot be 0.' : `CPM: ${((a / b) * 1000).toFixed(2)}`;
      if (p === 'ctr') return a === 0 ? 'Impressions cannot be 0.' : `CTR: ${((b / a) * 100).toFixed(2)}%`;
      if (p === 'conv') return a === 0 ? 'Visits cannot be 0.' : `Conversion Rate: ${((b / a) * 100).toFixed(2)}%`;
      if (p === 'commission') return `Commission (${b}%): ${((a * b) / 100).toFixed(2)}`;
      if (p === 'revenue') return `Projected Revenue: ${(a * b).toFixed(2)}`;
      if (p === 'freelance') return b <= 0 || c <= 0 ? 'Billable hours and weeks must be > 0.' : `Target Hourly Rate: ${(a / (b * c)).toFixed(2)} / hr`;
      if (p === 'invoice-hours') return `Total Billable: ${(a * b).toFixed(2)}`;
      return '';
    } catch (err) {
      return `Error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }, [p, expr, a, b, c, packBPrice, baseIn, dateA, dateB, daysOffset, epochSec, unitFamily, uVal, uFrom, uTo]);

  const isDoc = p.startsWith('doc-');
  const isTimer = p === 'timer' || p === 'stopwatch' || p === 'pomodoro';

  return (
    <WorkspaceFrame {...props} statusText="Deterministic offline math — zero eval() / zero telemetry">
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5 text-xs">
        {isDoc ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <input type="text" value={docVendor} onChange={(e) => setDocVendor(e.target.value)} aria-label="Vendor name" placeholder="From / Vendor" className="cq-well rounded-lg px-3 py-2" />
                <input type="text" value={docClient} onChange={(e) => setDocClient(e.target.value)} aria-label="Client name" placeholder="Bill To / Client" className="cq-well rounded-lg px-3 py-2" />
                <input type="text" value={docNumber} onChange={(e) => setDocNumber(e.target.value)} aria-label="Document number" placeholder="Doc #" className="cq-well rounded-lg px-3 py-2 font-mono" />
                <input type="number" value={taxPct} onChange={(e) => setTaxPct(Number(e.target.value))} aria-label="Tax percentage" placeholder="Tax %" className="cq-well rounded-lg px-3 py-2 font-mono" />
              </div>
              <label className="block space-y-1">
                <span className="cq-text-dim font-mono uppercase">Line items (Description, Qty, Unit Price)</span>
                <textarea rows={5} value={docItems} onChange={(e) => setDocItems(e.target.value)} className="cq-well w-full rounded-xl p-3 font-mono" />
              </label>
              <button type="button" onClick={() => window.print()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                <Printer className="h-3.5 w-3.5" /> Print / Save as PDF
              </button>
            </div>

            <div className="cq-print-card space-y-4 p-5">
              <div className="flex items-start justify-between border-b border-slate-200 pb-3">
                <div>
                  <div className="text-lg font-bold">{tool.name}</div>
                  <div className="text-xs text-slate-600">{docVendor}</div>
                </div>
                <div className="text-end font-mono text-xs text-slate-600">
                  <div>{docNumber}</div>
                  <div>{new Date().toISOString().slice(0, 10)}</div>
                </div>
              </div>
              <div className="text-xs text-slate-700">To: <strong>{docClient}</strong></div>
              <table className="w-full text-start text-xs">
                <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-1">Item</th><th>Qty</th><th>Rate</th><th className="text-end">Total</th></tr></thead>
                <tbody>
                  {parsedDocRows.map((r, i) => (
                    <tr key={i} className="border-b border-slate-100"><td className="py-1.5">{r.desc}</td><td>{r.qty}</td><td>{r.price.toFixed(2)}</td><td className="text-end font-mono">{r.total.toFixed(2)}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="space-y-1 text-end font-mono text-xs">
                <div>Subtotal: {docSub.toFixed(2)}</div>
                <div>Tax ({taxPct}%): {docTax.toFixed(2)}</div>
                <div className="text-base font-bold">Total: {(docSub + docTax).toFixed(2)}</div>
              </div>
            </div>
          </div>
        ) : isTimer ? (
          <div className="flex flex-col items-center gap-4 py-8 text-center">
            <div className="font-mono text-6xl font-bold cq-tabular">
              {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setRunning((r) => !r)} className="cq-btn-brand rounded-lg px-5 py-2 font-semibold">{running ? 'Pause' : 'Start'}</button>
              <button type="button" onClick={() => { setRunning(false); setSeconds(p === 'pomodoro' ? 1500 : p === 'timer' ? 300 : 0); }} className="cq-btn-ghost rounded-lg px-4 py-2 font-medium">Reset</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {p === 'sci' && (
              <input type="text" value={expr} onChange={(e) => setExpr(e.target.value)} className="cq-well w-full rounded-xl px-4 py-3 font-mono text-sm outline-none" aria-label="Math expression" />
            )}
            {p === 'base' && (
              <input type="text" value={baseIn} onChange={(e) => setBaseIn(e.target.value)} className="cq-well w-48 rounded-lg px-3 py-2 font-mono" aria-label="Decimal integer" />
            )}
            {isUnitConverter && (
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Unit family" value={unitFamily} onChange={(e) => {
                  const fam = e.target.value as UnitFamily;
                  setUnitFamily(fam);
                  const opts = fam === 'temperature' ? ['C', 'F', 'K'] : Object.keys(UNIT_FACTORS[fam]);
                  setUFrom(opts[0] ?? '');
                  setUTo(opts[1] ?? opts[0] ?? '');
                }} className="cq-well rounded-lg px-2 py-2">
                  {['storage', 'length', 'area', 'volume', 'weight', 'speed', 'temperature'].map((f) => <option key={f}>{f}</option>)}
                </select>
                <input type="number" aria-label="Unit value" value={uVal} onChange={(e) => setUVal(Number(e.target.value))} className="cq-well w-32 rounded-lg px-3 py-2 font-mono" />
                <select aria-label="From unit" value={uFrom} onChange={(e) => setUFrom(e.target.value)} className="cq-well rounded-lg px-2 py-2">{unitOptions.map((u) => <option key={u}>{u}</option>)}</select>
                <span>→</span>
                <select aria-label="To unit" value={uTo} onChange={(e) => setUTo(e.target.value)} className="cq-well rounded-lg px-2 py-2">{unitOptions.map((u) => <option key={u}>{u}</option>)}</select>
              </div>
            )}
            {(p === 'date-diff' || p === 'working-days' || p === 'add-days' || p === 'age' || p === 'week') && (
              <div className="flex flex-wrap gap-2">
                <input type="date" aria-label="Start date" value={dateA} onChange={(e) => setDateA(e.target.value)} className="cq-well rounded-lg px-3 py-2 font-mono" />
                {(p === 'date-diff' || p === 'working-days') && <input type="date" aria-label="End date" value={dateB} onChange={(e) => setDateB(e.target.value)} className="cq-well rounded-lg px-3 py-2 font-mono" />}
                {p === 'add-days' && <input type="number" aria-label="Days offset" value={daysOffset} onChange={(e) => setDaysOffset(Number(e.target.value))} className="cq-well w-28 rounded-lg px-3 py-2 font-mono" />}
              </div>
            )}
            {p === 'timestamp' && (
              <input type="number" aria-label="Unix timestamp in seconds" value={epochSec} onChange={(e) => setEpochSec(Number(e.target.value))} className="cq-well w-48 rounded-lg px-3 py-2 font-mono" />
            )}
            {!['sci', 'base', 'date-diff', 'working-days', 'add-days', 'age', 'week', 'timestamp', 'timezone'].includes(p) && !isUnitConverter && (
              <div className={`grid grid-cols-1 gap-3 ${p === 'unit-price' ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
                {def[3] !== 'Unused' && (
                  <label className="space-y-1"><span className="cq-text-dim font-mono uppercase">{def[3]}</span><input type="number" step="any" value={a} onChange={(e) => setA(Number(e.target.value))} className="cq-well w-full rounded-lg px-3 py-2 font-mono" /></label>
                )}
                {def[4] !== 'Unused' && (
                  <label className="space-y-1"><span className="cq-text-dim font-mono uppercase">{def[4]}</span><input type="number" step="any" value={b} onChange={(e) => setB(Number(e.target.value))} className="cq-well w-full rounded-lg px-3 py-2 font-mono" /></label>
                )}
                {p === 'unit-price' && (
                  <label className="space-y-1"><span className="cq-text-dim font-mono uppercase">Pack B Price</span><input type="number" step="any" value={packBPrice} onChange={(e) => setPackBPrice(Number(e.target.value))} className="cq-well w-full rounded-lg px-3 py-2 font-mono" /></label>
                )}
                {def[5] !== 'Unused' && (
                  <label className="space-y-1"><span className="cq-text-dim font-mono uppercase">{def[5]}</span><input type="number" step="any" value={c} onChange={(e) => setC(Number(e.target.value))} className="cq-well w-full rounded-lg px-3 py-2 font-mono" /></label>
                )}
              </div>
            )}

            <pre className="cq-panel-elevated rounded-xl p-5 font-mono text-sm leading-relaxed cq-tabular">
              {result}
            </pre>
          </div>
        )}
      </div>
    </WorkspaceFrame>
  );
}
