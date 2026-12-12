// Outstanding: confirmed orders nobody has planned yet (UAT findings S1, S2, F3).
// The planner ticks orders and chooses the day they are produced; the plan then lists them by that
// day and shows the delivery day beside them. Orders nobody selects appear in no plan.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { todayBkk, addDaysISO } from "@shared/date";

interface Row {
  id: number;
  order_number: string;
  po_number: string | null;
  delivery_date: string | null;
  delivery_time: string | null;
  status: string;
  partner_id: number;
  partner_name: string;
  site_name: string | null;
  province: string | null;
  total_eggs: string | number;
  line_count: number;
  held_count: number;
}

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const WEEKDAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
function fmtDay(iso: string | null | undefined): string {
  const d = (iso ?? "").slice(0, 10);
  if (d.length < 10) return "—";
  const [y, m, day] = d.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  return `${WEEKDAYS[dow]} ${day} ${MONTHS[m - 1]}`;
}
const fmtNum = (n: number) => Math.round(n).toLocaleString("th-TH");

export default function OutstandingPlan({ onPlanned, onShowDrafts, onCount, reloadKey }: {
  onPlanned: () => void;
  onShowDrafts: () => void;
  onCount?: (n: number) => void;     // how many orders are waiting (shown on the tab)
  reloadKey?: unknown;               // changes when the orders were refreshed elsewhere (upload, confirm)
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [draftCount, setDraftCount] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [custFilter, setCustFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("all");
  const [pickDate, setPickDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const today = todayBkk();
  const tomorrow = addDaysISO(today, 1);

  const load = useCallback(async () => {
    const r = await fetch("/api/orders/outstanding");
    if (r.ok) {
      const j = await r.json();
      setRows(j.orders ?? []);
      setDraftCount(j.draftCount ?? 0);
    } else {
      setRows([]);
    }
  }, []);
  useEffect(() => { load(); }, [load, reloadKey]);
  useEffect(() => { if (rows) onCount?.(rows.length); }, [rows, onCount]);

  const customers = useMemo(() => Array.from(new Set((rows ?? []).map(r => r.partner_name))).sort(), [rows]);
  const dates = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) { const d = (r.delivery_date ?? "").slice(0, 10) || "—"; m.set(d, (m.get(d) ?? 0) + 1); }
    return Array.from(m.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [rows]);

  const view = useMemo(() => (rows ?? []).filter(r =>
    (custFilter === "all" || r.partner_name === custFilter) &&
    (dateFilter === "all" || ((r.delivery_date ?? "").slice(0, 10) || "—") === dateFilter)), [rows, custFilter, dateFilter]);

  const urgency = (r: Row): "late" | "today" | "tomorrow" | null => {
    const d = (r.delivery_date ?? "").slice(0, 10);
    if (!d) return null;
    return d < today ? "late" : d === today ? "today" : d === tomorrow ? "tomorrow" : null;
  };
  const urgentUnselected = (rows ?? []).filter(r => urgency(r) && !selected.has(r.id));

  const allInView = view.length > 0 && view.every(r => selected.has(r.id));
  const toggleAllInView = () => setSelected(prev => {
    const n = new Set(prev);
    if (allInView) view.forEach(r => n.delete(r.id)); else view.forEach(r => n.add(r.id));
    return n;
  });
  const toggle = (id: number) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const selectedRows = (rows ?? []).filter(r => selected.has(r.id));
  const selectedEggs = selectedRows.reduce((s, r) => s + Number(r.total_eggs || 0), 0);

  const plan = async (date: string) => {
    if (!date || selectedRows.length === 0) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/orders/plan-production", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderIds: selectedRows.map(x => x.id), date }),
      });
      const j = await r.json();
      if (!r.ok) { setMsg({ ok: false, text: j.message ?? "บันทึกไม่สำเร็จ" }); return; }
      setMsg({ ok: true, text: `วางแผนแล้ว ${j.updated} ออเดอร์ → ผลิตวัน ${fmtDay(date)}${j.skipped ? ` · ข้าม ${j.skipped} (ไม่ใช่สถานะยืนยัน หรืออยู่ในรอบแล้ว)` : ""}` });
      setSelected(new Set());
      await load();
      onPlanned();
    } finally { setBusy(false); }
  };

  if (rows === null) {
    return <div className="flex items-center justify-center py-16 bg-white rounded-xl border border-[#e3e5e8]"><Loader2 className="w-5 h-5 animate-spin text-[#aaa]" /></div>;
  }

  return (
    <div className="space-y-3 pb-24">
      {draftCount > 0 && (
        <div className="flex items-center gap-3 px-4 py-2.5 bg-[#F1F5F9] border border-[#CBD5E1] rounded-xl text-[12.5px] text-[#334155]">
          <span>📝 มี <b>{draftCount}</b> ออเดอร์ยังเป็นร่าง (ยังไม่ยืนยัน) — ยังไม่อยู่ในรายการนี้</span>
          <button onClick={onShowDrafts} className="ml-auto px-3 py-1 rounded-lg border border-[#94A3B8] bg-white text-[12px] font-medium hover:bg-[#F8FAFC]">ดูรายการร่าง</button>
        </div>
      )}

      {urgentUnselected.length > 0 && (
        <div className="flex items-center gap-3 px-4 py-2.5 bg-[#FFFBEB] border border-[#FCD34D] rounded-xl flex-wrap text-[12.5px] text-[#92400E]">
          <span>⚠ <b>{urgentUnselected.length}</b> ออเดอร์ส่งวันนี้/พรุ่งนี้ (หรือเลยกำหนด) ยังไม่ได้เลือกวันผลิต</span>
          <button
            onClick={() => setSelected(prev => { const n = new Set(prev); urgentUnselected.forEach(r => n.add(r.id)); return n; })}
            className="ml-auto px-3 py-1 rounded-lg bg-[#92400E] text-white text-[12px] font-semibold hover:bg-[#78350F]"
          >
            เลือกทั้งหมดที่ส่งวันนี้/พรุ่งนี้
          </button>
        </div>
      )}

      {msg && (
        <div className={`px-4 py-2 rounded-lg text-[12.5px] border ${msg.ok ? "bg-green-50 text-green-800 border-green-200" : "bg-red-50 text-red-700 border-red-200"}`}>{msg.text}</div>
      )}

      <div className="bg-white rounded-xl border border-[#e3e5e8] overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#ecedf0] flex-wrap">
          <div className="text-[13px] font-semibold text-[#1a1a1a]">รอวางแผน <span className="text-[#888] font-normal">({rows.length} ออเดอร์ยืนยันแล้ว ยังไม่เลือกวันผลิต)</span></div>
          <div className="ml-auto flex items-center gap-2 flex-wrap">
            <select value={custFilter} onChange={e => setCustFilter(e.target.value)} className="border border-[#d6d8dc] rounded px-2 py-1 text-[12px]">
              <option value="all">ทุกลูกค้า</option>
              {customers.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={dateFilter} onChange={e => setDateFilter(e.target.value)} className="border border-[#d6d8dc] rounded px-2 py-1 text-[12px]">
              <option value="all">ทุกวันส่ง</option>
              {dates.map(([d, n]) => <option key={d} value={d}>{d === "—" ? "ไม่ระบุวันส่ง" : fmtDay(d)} ({n})</option>)}
            </select>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="py-14 text-center text-sm text-[#888]">ไม่มีออเดอร์ค้างวางแผน 🎉</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="bg-[#f6f7f9] text-left text-[11px] uppercase tracking-wide text-[#888]">
                  <th className="px-3 py-2 w-8"><input type="checkbox" checked={allInView} onChange={toggleAllInView} title="เลือกทั้งหมดที่แสดง" /></th>
                  <th className="px-3 py-2 font-medium">ลูกค้า</th>
                  <th className="px-3 py-2 font-medium">PO</th>
                  <th className="px-3 py-2 font-medium">สถานที่ส่ง</th>
                  <th className="px-3 py-2 font-medium">วันส่ง</th>
                  <th className="px-3 py-2 font-medium text-right">ไข่ (ฟอง)</th>
                  <th className="px-3 py-2 font-medium text-right">รายการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f0]">
                {view.map(r => {
                  const u = urgency(r);
                  return (
                    <tr key={r.id} className={`hover:bg-[#fafbfc] ${selected.has(r.id) ? "bg-[#EFF6FF]" : ""}`} onClick={() => toggle(r.id)}>
                      <td className="px-3 py-2"><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} onClick={e => e.stopPropagation()} /></td>
                      <td className="px-3 py-2 font-medium text-[#333] whitespace-nowrap">{r.partner_name}</td>
                      <td className="px-3 py-2">
                        <code className="font-mono text-xs text-[#0C447C]">{r.po_number ?? r.order_number}</code>
                        {r.held_count > 0 && <span className="ml-1.5 text-[10px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded" title="มีรายการรอจับคู่สินค้า">⏳ {r.held_count}</span>}
                      </td>
                      <td className="px-3 py-2">
                        <div className="text-[#333]">{r.site_name}</div>
                        {r.province && <div className="text-[11px] text-[#aaa]">{r.province}</div>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {fmtDay(r.delivery_date)}{r.delivery_time ? <span className="text-[#aaa]"> {r.delivery_time}</span> : null}
                        {u === "late" && <span className="ml-1.5 text-[10px] font-semibold text-red-700 bg-red-100 px-1.5 py-0.5 rounded">เลยกำหนด</span>}
                        {u === "today" && <span className="ml-1.5 text-[10px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">วันนี้</span>}
                        {u === "tomorrow" && <span className="ml-1.5 text-[10px] font-semibold text-sky-800 bg-sky-100 px-1.5 py-0.5 rounded">พรุ่งนี้</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmtNum(Number(r.total_eggs || 0))}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-[#888]">{r.line_count}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedRows.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 flex items-center gap-3 px-6 py-3 bg-[#EFF6FF] border-t border-[#93C5FD] shadow-lg flex-wrap">
          <span className="text-sm font-semibold text-[#1E3A8A]">เลือก {selectedRows.length} ออเดอร์ · {fmtNum(selectedEggs)} ฟอง</span>
          <div className="w-px h-5 bg-[#93C5FD]" />
          <span className="text-[12px] text-[#1E3A8A]">ผลิตวัน:</span>
          <button onClick={() => plan(today)} disabled={busy} className="px-3 py-1.5 rounded-lg bg-[#1E40AF] text-white text-[12px] font-semibold hover:bg-[#1A35A0] disabled:opacity-50">วันนี้ ({fmtDay(today)})</button>
          <button onClick={() => plan(tomorrow)} disabled={busy} className="px-3 py-1.5 rounded-lg bg-[#1E40AF] text-white text-[12px] font-semibold hover:bg-[#1A35A0] disabled:opacity-50">พรุ่งนี้ ({fmtDay(tomorrow)})</button>
          <input type="date" value={pickDate} onChange={e => setPickDate(e.target.value)} className="border border-[#93C5FD] rounded px-2 py-1 text-[12px] bg-white" />
          <button onClick={() => plan(pickDate)} disabled={busy || !pickDate} className="px-3 py-1.5 rounded-lg border border-[#1E40AF] text-[#1E40AF] bg-white text-[12px] font-semibold hover:bg-[#EFF6FF] disabled:opacity-40">วางแผนวันที่เลือก</button>
          <button onClick={() => setSelected(new Set())} className="ml-auto text-[12px] text-[#555] hover:text-[#111]">ล้างที่เลือก</button>
        </div>
      )}
    </div>
  );
}
