import React from "react";
import BottomNav from "../components/BottomNav";

export default function Introduction() {
  return (
    <div className="min-h-screen pb-28 bg-gradient-to-b from-purple-600 to-purple-400 text-white">
      <div className="max-w-xl mx-auto px-4 py-6 space-y-8">

        {/* TITLE */}
        <h1 className="text-2xl font-bold text-center">AiEarn: Redefining Crypto Trading with AI</h1>
        <p className="text-sm opacity-90 leading-relaxed">
          —A Compliance-Driven, Transparent, and Intelligent Crypto Platform
        </p>

        {/* COMPANY INFO */}
        <div className="bg-white/10 p-4 rounded-xl space-y-3">
          <p className="leading-relaxed text-sm">
            AiEarn LLC is a legally incorporated entity in Colorado, USA<br />
            (<span className="font-semibold">Registration ID: 17078227</span>), operating under Colorado's commercial laws and financial regulatory frameworks.
          </p>

          <div>
            <h2 className="font-semibold mb-1">Certificate Verification:</h2>
            <p className="text-sm opacity-90">
              Validate our credentials via the Colorado Secretary of State’s Portal:<br />
              <a
                href="https://www.coloradosos.gov/biz/CertificateSearchCriteria.do"
                className="underline text-yellow-300"
                target="_blank"
                rel="noreferrer"
              >
                https://www.coloradosos.gov/biz/CertificateSearchCriteria.do
              </a>
            </p>
          </div>

          <div>
            <h2 className="font-semibold mb-1">User Protection:</h2>
            <p className="text-sm opacity-90">
              All transactions are safeguarded by Colorado’s Uniform Commercial Code (UCC) and Digital Asset Regulatory Act, ensuring enforceable rights and dispute resolution mechanisms.
            </p>
          </div>
        </div>

        {/* CERTIFICATES */}
        <div className="grid grid-cols-2 gap-3 text-center text-xs">
          <div>
            <img src="/certificate1.png" alt="Document Filed" className="rounded-lg shadow" />
            CERTIFICATE OF DOCUMENT FILED
          </div>
          <div>
            <img src="/certificate2.png" alt="Good Standing" className="rounded-lg shadow" />
            CERTIFICATE OF FACT OF GOOD STANDING
          </div>
        </div>

        {/* WHY CHOOSE? */}
        <h2 className="text-xl font-bold">Why Choose AiEarn?</h2>

        {/* ELITE TEAM SECTION */}
        <div className="bg-white/10 p-4 rounded-xl space-y-3">
          <h3 className="text-lg font-semibold">🚀 Elite Team & Cutting-Edge Technology</h3>
          <p className="text-sm opacity-90">
            Industry Veterans: Founded by alumni of Binance (world’s largest crypto exchange) and OpenAI (AI pioneers), blending deep financial expertise with advanced AI research.
          </p>
        </div>

        {/* AI MODEL SECTION */}
        <div className="bg-white/10 p-4 rounded-xl space-y-3">
          <h3 className="text-lg font-semibold">🧠 Proprietary AI Model</h3>
          <p className="text-sm opacity-90">
            Our AI-HedgeTrade™ Engine, enhanced on ChatGPT-4 architecture, analyzes real-time on-chain data, sentiment, and macroeconomic indicators—achieving an 82% annualized strategy success rate (2023 Backtesting Report).
          </p>
        </div>

        {/* MINI APP SECTION */}
        <div className="bg-white/10 p-4 rounded-xl space-y-3">
          <h3 className="text-lg font-semibold">💡 AiEarn Mini App: Effortless Crypto Earnings</h3>
          <p className="text-sm opacity-90">
            Purchase TP to leverage AI-powered decision-making for automated arbitrage, trend-following, and volatility strategies — no manual trading required.
          </p>

          <ul className="text-sm opacity-90 space-y-1 ml-3">
            <li>✅ Daily profits settled directly to your blockchain wallet.</li>
            <li>✅ Fully transparent with public transaction history.</li>
            <li>✅ Third-party audit-ready interfaces (e.g., CertiK).</li>
            <li>🤝 Shared Growth Ecosystem</li>
          </ul>
        </div>

        {/* REFERRAL SECTION */}
        <div className="bg-white/10 p-4 rounded-xl space-y-3">
          <h3 className="text-lg font-semibold">🔸 Referral Rewards</h3>

          <div>
            <p className="font-semibold">• Direct Rewards:</p>
            <p className="text-sm opacity-90">
              Earn $0.2 USDT for every friend who activates TP; they receive 0.5 TP.
            </p>
          </div>

          <div>
            <p className="font-semibold">• Multi-Tier Commissions:</p>
            <p className="text-sm opacity-90">
              Gain 10% of TP purchase amounts from 10 tiers of referrals (compliant with global affiliate marketing laws).
            </p>
          </div>

          <p className="text-sm opacity-90">
            Community-Driven: Join our official Telegram channel  
            <span className="underline text-yellow-300">@News_AiEarn</span>  
            for exclusive updates.
          </p>
        </div>

        {/* SECURITY SECTION */}
        <h2 className="text-xl font-bold">Security & Trust</h2>

        <div className="bg-white/10 p-4 rounded-xl space-y-3">
          <p className="text-sm"><b>🔒 Asset Custody:</b><br /> PrimeTrust FDIC-insured custodian + HSM cold storage.</p>
          <p className="text-sm"><b>🛡 Military-Grade Encryption:</b><br /> End-to-end TLS 1.3 + AES-256 + SOC-2 Type II compliance.</p>
          <p className="text-sm"><b>🌐 Accountability:</b><br /> Quarterly audits + community oversight.</p>
        </div>
      </div>

      {/* Bottom Navigation */}
      <BottomNav active="introduction" />
    </div>
  );
}
