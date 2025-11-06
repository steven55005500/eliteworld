import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import apiAdmin from "../../api/axiosAdmin";

export default function AdminSettings() {
  const [settings, setSettings] = useState({
    roiDefault: 5.5,
    slab20: 6.0,
    slab300: 6.5,
    maxROIDays: 20,
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  async function load() {
    try {
      const { data } = await apiAdmin.get("/settings");
      setSettings({ ...settings, ...data });
    } catch (e) {
      // first run may 404 -> ignore; defaults stay
    }
  }

  async function save() {
    setSaving(true);
    setMsg("");
    try {
      const { data } = await apiAdmin.put("/settings", settings);
      setMsg("✅ Saved");
      setSettings(data);
    } catch (e) {
      setMsg(e?.response?.data?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow px-6 py-4 sticky top-0 z-10 flex items-center justify-between">
        <div className="text-xl font-semibold">⚙️ System Settings</div>
        <Link to="/admin" className="text-sm text-blue-600 hover:underline">← Back to Admin</Link>
      </header>

      <main className="p-6 space-y-4">
        <div className="bg-white p-5 rounded-2xl shadow space-y-3 max-w-xl">
          <Field label="Default ROI (%)">
            <input type="number" step="0.1" value={settings.roiDefault}
              onChange={(e) => setSettings(s => ({ ...s, roiDefault: +e.target.value }))} className="border rounded px-3 py-2 w-full" />
          </Field>
          <Field label="ROI Slab ≥ $20 (%)">
            <input type="number" step="0.1" value={settings.slab20}
              onChange={(e) => setSettings(s => ({ ...s, slab20: +e.target.value }))} className="border rounded px-3 py-2 w-full" />
          </Field>
          <Field label="ROI Slab ≥ $300 (%)">
            <input type="number" step="0.1" value={settings.slab300}
              onChange={(e) => setSettings(s => ({ ...s, slab300: +e.target.value }))} className="border rounded px-3 py-2 w-full" />
          </Field>
          <Field label="Max ROI Days (per lot)">
            <input type="number" value={settings.maxROIDays}
              onChange={(e) => setSettings(s => ({ ...s, maxROIDays: +e.target.value }))} className="border rounded px-3 py-2 w-full" />
          </Field>

          <div className="flex gap-3">
            <button onClick={save} disabled={saving} className="px-4 py-2 rounded bg-slate-900 text-white disabled:opacity-50">
              {saving ? "Saving..." : "Save Settings"}
            </button>
            {msg && <div className="text-sm">{msg}</div>}
          </div>
        </div>
      </main>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block text-sm">
      <div className="text-slate-600 mb-1">{label}</div>
      {children}
    </label>
  );
}
