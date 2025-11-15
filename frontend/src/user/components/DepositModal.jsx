import React, { useEffect, useMemo, useRef, useState } from "react";
import api from "../../api/userAxios";
import { QRCodeCanvas } from "qrcode.react";

export default function DepositWizardModal({ isOpen, onClose, onDepositSuccess }) {
  const [step, setStep] = useState(1);
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [session, setSession] = useState(null);   // { ref, amount, address, network, expiresAtISO }
  const [status, setStatus] = useState("pending"); // 'pending' | 'received' | 'expired'
  const [secondsLeft, setSecondsLeft] = useState(0);

  const [copied, setCopied] = useState(false);
  const [reveal, setReveal] = useState(false);

  const tokenRef = useRef(null);
  const countdownRef = useRef(null);
  const pollRef = useRef(null);
  const finalizeCalledRef = useRef(false); // prevents double finalize
  const isMountedRef = useRef(true);

  // helpers
  const isValidBSC = (addr) => /^0x[a-fA-F0-9]{40}$/.test(addr || "");

  const copyText = async (txt) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(txt);
      } else {
        throw new Error("no async clipboard");
      }
    } catch {
      // Fallback for HTTP / old browsers
      const ta = document.createElement("textarea");
      ta.value = txt;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  useEffect(() => {
    tokenRef.current = localStorage.getItem("token");
  }, []);

  // Reset when modal closes
  useEffect(() => {
    if (!isOpen) {
      setStep(1);
      setAmount("");
      setSubmitting(false);
      setSession(null);
      setStatus("pending");
      setSecondsLeft(0);
      setReveal(false);
      finalizeCalledRef.current = false;
      if (countdownRef.current) clearInterval(countdownRef.current);
      if (pollRef.current) clearInterval(pollRef.current);
    }
    // keep mounted flag
    isMountedRef.current = !!isOpen;
  }, [isOpen]);

  // cleanup on unmount
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      if (countdownRef.current) clearInterval(countdownRef.current);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // ROI calc (6% daily, 20 days)
  const calc = useMemo(() => {
    const a = parseFloat(amount || "0");
    const daily = a > 0 ? a * 0.06 : 0;
    const twenty = daily * 20;
    const profit = twenty - a;
    const f3 = (n) => (Math.round(n * 1000) / 1000).toFixed(3);
    const f2 = (n) => (Math.round(n * 100) / 100).toFixed(2);
    return {
      a,
      dailyTxt: `$${f3(daily)}`,
      twentyTxt: `$${f3(twenty)}`,
      profitTxt: `$${f2(profit)}`
    };
  }, [amount]);

  const minOk = parseFloat(amount || "0") >= 0;

  // Best-effort user refresh (calls your profile endpoint; adjust if your route differs)
  const tryRefreshUser = async () => {
    try {
      const r = await api.get("/user/profile");
      // optional: update localStorage or app-level state here if needed
      // localStorage.setItem('user', JSON.stringify(r.data));
    } catch (e) {
      // try alternative endpoints silently if you have them
      try {
        await api.get("/auth/me");
      } catch (e2) { /* ignore */ }
    }
  };

  const startPayment = async () => {
    if (!minOk) return alert("Min $0 USDT required.");
    try {
      setSubmitting(true);

      const token = tokenRef.current;
      if (!token) throw new Error("Session expired. Please log in again.");

      // Backend should return { ref, amount, address, network, expiresAtISO }
      const res = await api.post("/deposit/initiate", { amount: parseFloat(amount) });
      const data = res.data;
      setSession(data);
      setStep(2);
      setStatus("pending");
      finalizeCalledRef.current = false;

      // countdown
      const expiry = new Date(data.expiresAtISO).getTime();
      const tick = () => {
        const left = Math.max(0, Math.floor((expiry - Date.now()) / 1000));
        if (isMountedRef.current) setSecondsLeft(left);
        if (left === 0 && isMountedRef.current) setStatus((s) => (s === "received" ? s : "expired"));
      };
      tick();
      if (countdownRef.current) clearInterval(countdownRef.current);
      countdownRef.current = setInterval(tick, 1000);

      // start polling status every 5s
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        try {
          const r = await api.get("/deposit/status", { params: { ref: data.ref } });
          const s = r.data?.status || "pending";
          if (isMountedRef.current) setStatus(s);
          // if received -> stop polling
          if (s === "received" || s === "expired") {
            if (pollRef.current) {
              clearInterval(pollRef.current);
              pollRef.current = null;
            }
          }
        } catch (err) {
          // NEW: treat 404 as likely finalized (scanner deleted pending after finalize)
          const code = err?.response?.status;
          if (code === 404) {
            // stop polling
            if (pollRef.current) {
              clearInterval(pollRef.current);
              pollRef.current = null;
            }
            // treat as received: set status and invoke success refresh
            if (isMountedRef.current) setStatus("received");
            try {
              // inform parent/app to refresh user state
              if (typeof onDepositSuccess === "function") onDepositSuccess();
              // best-effort attempt to refresh profile locally
              await tryRefreshUser();
            } catch (e) { /* ignore */ }
            return;
          }
          // keep polling even on other transient errors
        }
      }, 5000);
    } catch (e) {
      console.error(e);
      alert(e?.response?.data?.message || e.message || "Failed to start deposit");
    } finally {
      if (isMountedRef.current) setSubmitting(false);
    }
  };

  // finalize function (idempotent guard)
 const finalize = async (opts = {}) => {
  if (!session || !session.ref) return alert("No session to finalize");
  if (finalizeCalledRef.current) return;
  try {
    finalizeCalledRef.current = true;
    setSubmitting(true);

    const res = await api.post("/deposit/finalize", { ref: session.ref });
    const { message } = res.data || {};
    onDepositSuccess?.();
    alert(message || "✅ Deposit successful!");
    onClose?.();
  } catch (err) {
    console.error(err);

    const code = err?.response?.status;

    // If backend returns 404, try a one-time status check — scanner may have already finalized
    if (code === 404) {
      try {
        const r = await api.get("/deposit/status", { params: { ref: session.ref } });
        if (r.data?.status === "received") {
          // Treat as success (already finalized by scanner)
          onDepositSuccess?.();
          alert("✅ Deposit successful (already finalized).");
          onClose?.();
          return;
        }
        // if status is still pending/expired, fall through to error handling below
      } catch (e2) {
        // ignore and fall through to generic error message below
        console.warn("Status check after 404 failed:", e2);
      }
      finalizeCalledRef.current = false;
      alert("Deposit not found. Please try again or contact support.");
      return;
    }

    // allow retry if finalize failed for other reasons
    finalizeCalledRef.current = false;
    alert(err?.response?.data?.message || "Could not finalize deposit");
  } finally {
    if (isMountedRef.current) setSubmitting(false);
  }
};


  // Auto-finalize when status flips to 'received'
  useEffect(() => {
    if (status === "received" && session && session.ref && !finalizeCalledRef.current) {
      // small debounce so UI shows 'Received' first
      const t = setTimeout(() => {
        finalize();
      }, 800);
      return () => clearTimeout(t);
    }
  }, [status, session]);

  if (!isOpen) return null;

  const Box = ({ label, value }) => (
    <div style={{
      flex: 1, border: '1px solid #e5e7eb', background: '#f9fafb',
      borderRadius: 12, padding: '8px 10px', textAlign: 'center'
    }}>
      <div style={{ fontSize: 12, color: '#6b7280' }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 600 }}>{value}</div>
    </div>
  );

  const canFinalize = status === "received" && isValidBSC(session?.address) && !finalizeCalledRef.current;

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50
    }}>
      <div style={{ width: 360, background: '#fff', borderRadius: 16, padding: 20, boxShadow: '0 20px 60px rgba(0,0,0,.2)' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom: 12 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, color: '#111827' }}>
            {step === 1 ? "You want to buy the quantity" : "Send countdown"}
          </h2>
          <button
            onClick={onClose}
            style={{ width: 32, height: 32, borderRadius: 16, background:'#f3f4f6', border:'none', color:'#6b7280', cursor:'pointer' }}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {step === 1 && (
          <div>
            <div style={{ border:'1px solid #e5e7eb', padding:12, borderRadius:12, marginBottom:12 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                <div style={{ width:32, height:32, borderRadius:8, background:'#f3f4f6' }} />
                <div style={{ fontSize:14, color:'#374151' }}>Min $0 USDT</div>
              </div>
            </div>

            <div style={{ display:'flex', justifyContent:'space-between', fontSize:14, marginBottom:8 }}>
              <div style={{ color:'#4b5563' }}>Your TP total will be :</div>
              <div style={{ fontWeight:600 }}>${(parseFloat(amount||0)).toFixed(0)} USDT</div>
            </div>

            <input
              type="number"
              min={1}
              value={amount}
              onChange={(e)=>setAmount(e.target.value)}
              placeholder="Enter amount"
              style={{ width:'100%', padding:'8px 10px', borderRadius:8, border:'1px solid #e5e7eb', outline:'none', marginBottom:12 }}
            />

            <div style={{ fontSize:14, color:'#4b5563', marginBottom:6 }}>Estimated return:</div>
            <div style={{ display:'flex', gap:8, marginBottom:16 }}>
              <Box label="Daily" value={calc.dailyTxt} />
              <Box label="20 Days" value={calc.twentyTxt} />
              <Box label="Profit" value={calc.profitTxt} />
            </div>

            <button
              onClick={startPayment}
              disabled={submitting}
              style={{ width:'100%', background:'#84cc16', color:'#fff', border:'none', padding:'12px 0', borderRadius:16, fontWeight:600, cursor:'pointer', opacity: submitting? .6:1 }}
            >
              Continue
            </button>
          </div>
        )}

        {step === 2 && session && (
          <div>
            <div style={{ textAlign:'right', fontSize:14, fontWeight:600, color:'#ea580c', marginBottom:12 }}>
              {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
            </div>

            <div style={{ display:'grid', gridTemplateColumns:'96px 1fr', gap:12, alignItems:'center', marginBottom:12 }}>
              <div
                onClick={()=>copyText(session.address)}
                title="Click to copy address"
                style={{ width:96, height:96, border:'1px solid #e5e7eb', borderRadius:8, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer' }}
              >
                <QRCodeCanvas value={session.address} includeMargin={true} size={92} />
              </div>
              <div>
                <div style={{ fontSize:14, color:'#4b5563' }}>{session.amount} USDT</div>
                <div style={{ fontSize:12, color:'#6b7280' }}>Scan in Trust Wallet / MetaMask (BSC) or use address below.</div>
              </div>
            </div>

            <div style={{ border:'1px solid #e5e7eb', padding:12, borderRadius:12, marginBottom:12 }}>
              <div style={{ fontSize:12, color:'#6b7280', marginBottom:6, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                <span>Address</span>
                <button
                  onClick={()=>setReveal(v=>!v)}
                  style={{ fontSize:12, background:'transparent', border:'none', color:'#2563eb', cursor:'pointer' }}
                >
                  {reveal ? 'Hide' : 'Show full'}
                </button>
              </div>

              <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                <input
                  readOnly
                  value={session.address}
                  title={session.address}
                  onFocus={(e)=>e.target.select()}
                  style={{
                    flex:1,
                    background:'#f9fafb',
                    padding:'8px',
                    borderRadius:6,
                    fontSize:12,
                    border:'1px solid #e5e7eb',
                    whiteSpace: reveal ? 'normal' : 'nowrap',
                    overflow: reveal ? 'visible' : 'hidden',
                    textOverflow: reveal ? 'clip' : 'ellipsis'
                  }}
                />
                <button
                  onClick={()=>copyText(session.address)}
                  style={{ fontSize:12, background:'#f3f4f6', border:'none', padding:'6px 8px', borderRadius:8, cursor:'pointer' }}
                >
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div style={{ marginTop:8, display:'flex', gap:8, alignItems:'center', fontSize:12, color:isValidBSC(session.address)?'#4b5563':'#dc2626' }}>
                <span style={{ background:'#fef3c7', color:'#a16207', fontWeight:700, fontSize:10, padding:'2px 6px', borderRadius:6 }}>BSC/BEP20</span>
                <span>
                  {isValidBSC(session.address)
                    ? "* Don't send non-BEP20 USDT assets"
                    : "Invalid address format (must be 42 chars, 0x + 40 hex)"}
                </span>
              </div>
            </div>

            <div style={{ background:'#f9fafb', padding:12, borderRadius:12, fontSize:14, marginBottom:16 }}>
              Payment Status:{" "}
              <span style={{
                fontWeight:600,
                color: status === "received" ? '#16a34a' : status === "expired" ? '#dc2626' : '#374151'
              }}>
                {status === "pending" && "Not Received"}
                {status === "received" && "Received — finalizing..."}
                {status === "expired" && "Expired"}
              </span>
            </div>

            <div style={{ display:'flex', gap:12 }}>
              <button
                onClick={onClose}
                style={{ flex:1, background:'#e5e7eb', border:'none', borderRadius:12, padding:'10px 0', fontWeight:500, cursor:'pointer' }}
              >
                Cancel
              </button>
              <button
                onClick={()=>finalize()}
                disabled={!canFinalize || submitting}
                style={{ flex:1, background:'#84cc16', color:'#fff', border:'none', borderRadius:12, padding:'10px 0', fontWeight:700, cursor:'pointer', opacity: !canFinalize || submitting ? .6 : 1 }}
              >
                {finalizeCalledRef.current ? "Processing..." : "Continue"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
