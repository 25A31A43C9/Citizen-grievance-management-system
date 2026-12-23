import { ShieldCheck, ArrowRight, GitBranch, Mic, CopyCheck, Globe } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

export function LoginPage() {
  const { signIn, loading, authError } = useAuth();

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="flex items-center justify-between gap-8 px-6 lg:px-12 h-16 border-b border-slate-200">
        <span className="font-display text-lg font-bold tracking-tight text-navy-900 whitespace-nowrap shrink-0">
          CivicResolve
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a href="#capabilities" className="hover:text-navy-900 transition-colors whitespace-nowrap shrink-0">
            Capabilities
          </a>
          <a href="#self-correction" className="hover:text-navy-900 transition-colors whitespace-nowrap shrink-0">
            Self-Correcting Routing
          </a>
        </nav>
        <button
          type="button"
          onClick={signIn}
          disabled={loading}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 transition-colors whitespace-nowrap shrink-0"
        >
          Sign In
        </button>
      </header>

      {/* Split Hero */}
      <main className="flex-1 max-w-[1320px] w-full mx-auto px-6 lg:px-12 py-12 lg:py-16 space-y-16">
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-xs font-medium text-teal-700 tracking-wide">
              PS-INFRA-06 · Citizen Grievance Intelligence Platform
            </p>
            <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-navy-900 leading-[1.12]">
              Multilingual grievance routing that learns from officer feedback
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              Submit civic complaints by text, voice, photo upload, or live camera in Telugu, Hindi, English, and more. Every submission is classified, checked for duplicates, and routed to the right department with a transparent feedback loop.
            </p>

            {authError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                {authError}
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={signIn}
                disabled={loading}
                className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 transition-colors disabled:opacity-60"
              >
                <span>Continue with Google</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <span className="text-xs text-slate-500">
                Role-based access for citizens, officers, and administrators
              </span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[320px] lg:min-h-[420px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src="/src/assets/images/civic_hero_campus_1797935754617.jpg"
                alt="Modern municipal civic center architecture"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </section>

        {/* Capabilities Row */}
        <section id="capabilities" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 pt-10 border-t border-slate-200">
          <div className="space-y-2">
            <Globe className="h-5 w-5 text-teal-700" />
            <h2 className="text-sm font-semibold text-navy-900">Multilingual intake</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Automatically detects Telugu, Hindi, English, and regional scripts while preserving the original citizen wording.
            </p>
          </div>
          <div className="space-y-2">
            <Mic className="h-5 w-5 text-teal-700" />
            <h2 className="text-sm font-semibold text-navy-900">Voice, image & camera</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Record voice complaints, capture live site photographs, and run evidence-based visual inspection before routing.
            </p>
          </div>
          <div className="space-y-2">
            <CopyCheck className="h-5 w-5 text-teal-700" />
            <h2 className="text-sm font-semibold text-navy-900">Duplicate clustering</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Matches semantically similar reports across languages and nearby coordinates without deleting citizen records.
            </p>
          </div>
          <div className="space-y-2">
            <GitBranch className="h-5 w-5 text-teal-700" />
            <h2 className="text-sm font-semibold text-navy-900">Verified SLA & closure</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Tracks deadlines with escalation alerts and requires citizen confirmation before closing resolved grievances.
            </p>
          </div>
        </section>

        {/* Self-Correction Highlight */}
        <section
          id="self-correction"
          className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch pt-10 border-t border-slate-200"
        >
          <div className="lg:col-span-5 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 min-h-[260px]">
            <img
              src="/src/assets/images/civic_routing_aerial_1797935754470.jpg"
              alt="Aerial view of coordinated civic road and drainage corridors"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="lg:col-span-7 flex flex-col justify-center space-y-5">
            <p className="text-xs font-medium text-teal-700">Core Innovation</p>
            <h2 className="font-display text-2xl lg:text-3xl font-bold text-navy-900">
              AI self-correcting complaint routing
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
              When a village road complaint is initially assigned to Roads and Buildings instead of Panchayat Raj, authorized officers submit a reasoned correction. Once an administrator approves that feedback, the system stores its semantic embedding and applies the verified jurisdiction rule automatically to future similar submissions while preserving the full routing history.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-2 text-xs">
              <div className="space-y-1">
                <p className="font-mono font-semibold text-navy-900">01. Capture correction</p>
                <p className="text-slate-600">Officer selects target department with mandatory jurisdiction reason.</p>
              </div>
              <div className="space-y-1">
                <p className="font-mono font-semibold text-navy-900">02. Admin verification</p>
                <p className="text-slate-600">System never auto-trains on unverified or rejected officer edits.</p>
              </div>
              <div className="space-y-1">
                <p className="font-mono font-semibold text-navy-900">03. Adaptive routing</p>
                <p className="text-slate-600">Approved embeddings guide future classification and routing accuracy.</p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 px-6 lg:px-12 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
          CivicResolve Grievance Platform
        </span>
        <span>Persistent PostgreSQL records · Multilingual AI triage</span>
      </footer>
    </div>
  );
}
