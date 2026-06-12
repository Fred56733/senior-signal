import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Signal, CheckCircle2, Bell, Users, HeartPulse, ShieldCheck, ArrowRight, Star } from 'lucide-react'
import { Button } from '../components/ui/Button'

const BENEFITS = [
  { icon: CheckCircle2, title: 'Simple daily check-ins', desc: 'Patients check in with one tap. No complicated forms, no confusion.' },
  { icon: Bell,         title: 'Instant alerts',         desc: 'Missed check-ins and help requests reach caregivers right away.' },
  { icon: Users,        title: 'Family visibility',      desc: 'Keep family members informed with a clean, read-only view.' },
  { icon: HeartPulse,   title: 'Care info in one place', desc: 'Medications, allergies, contacts, and appointments — always accessible.' },
  { icon: ShieldCheck,  title: 'Privacy-focused',        desc: 'Role-based access ensures only the right people see the right information.' },
  { icon: Star,         title: 'Built for real people',  desc: 'Large text, clear buttons, and simple wording for every age and tech level.' },
]

const ROLES = [
  {
    role: 'Caretakers',
    color: 'bg-brand-600',
    lightColor: 'bg-brand-50 border-brand-200',
    textColor: 'text-brand-700',
    description: 'Manage multiple patients from one clean dashboard. Track check-ins, set reminders, coordinate appointments, and stay on top of every alert.',
    points: ['Patient status overview', 'Alerts and missed check-ins', 'Reminders and appointments', 'Family access controls'],
  },
  {
    role: 'Patients',
    color: 'bg-green-600',
    lightColor: 'bg-green-50 border-green-200',
    textColor: 'text-green-700',
    description: 'A calm, simple home screen with large buttons. Check in each day, see your reminders, and contact your caregiver in seconds.',
    points: ['Big one-tap check-in', 'Today\'s reminders', 'Upcoming appointments', 'Quick emergency contacts'],
  },
  {
    role: 'Family Members',
    color: 'bg-purple-600',
    lightColor: 'bg-purple-50 border-purple-200',
    textColor: 'text-purple-700',
    description: 'Stay informed about your loved one\'s well-being without being overwhelmed. See check-in status, caretaker updates, and upcoming appointments.',
    points: ['Daily check-in status', 'Caretaker updates', 'Appointment schedule', 'Emergency contact info'],
  },
]

export default function Landing() {
  const navigate = useNavigate()

  return (
    <div className="min-h-screen bg-white">
      {/* Nav */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-100">
        <div className="max-w-6xl mx-auto px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600">
              <Signal size={16} className="text-white" />
            </div>
            <span className="font-bold text-navy text-base tracking-tight">Senior Signal</span>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate('/login')}>Log in</Button>
            <Button size="sm" onClick={() => navigate('/signup')} rightIcon={<ArrowRight size={14} />}>Get Started</Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-5 pt-20 pb-16 text-center">
        <div className="inline-flex items-center gap-2 bg-brand-50 text-brand-700 text-sm font-medium px-4 py-1.5 rounded-full mb-6">
          <CheckCircle2 size={14} />
          Care coordination, simplified
        </div>
        <h1 className="text-5xl sm:text-6xl font-bold text-navy leading-tight tracking-tight mb-5">
          Senior care,<br />
          <span className="text-brand-600">simplified.</span>
        </h1>
        <p className="text-xl text-slate-500 max-w-2xl mx-auto leading-relaxed mb-10">
          Senior Signal helps caregivers, patients, and families stay connected through daily check-ins,
          reminders, alerts, and shared care updates.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <Button size="lg" onClick={() => navigate('/signup')} rightIcon={<ArrowRight size={18} />}>
            Get Started Free
          </Button>
          <Button size="lg" variant="secondary" onClick={() => navigate('/login')}>
            Log in to your account
          </Button>
        </div>
        <p className="mt-4 text-sm text-slate-400">No credit card required · Free for small teams</p>
      </section>

      {/* Demo logins hint */}
      <section className="max-w-3xl mx-auto px-5 mb-12">
        <div className="bg-brand-50 border border-brand-200 rounded-card p-5">
          <p className="text-sm font-semibold text-brand-700 mb-2">Demo accounts</p>
          <div className="grid sm:grid-cols-4 gap-2 text-sm text-slate-600">
            {[
              { label: 'Admin', email: 'admin@demo.com' },
              { label: 'Caretaker', email: 'caretaker@demo.com' },
              { label: 'Patient', email: 'patient@demo.com' },
              { label: 'Family', email: 'family@demo.com' },
            ].map(d => (
              <div key={d.email} className="bg-white rounded-btn px-3 py-2 border border-brand-100">
                <p className="font-medium text-navy">{d.label}</p>
                <p className="text-xs text-slate-500">{d.email}</p>
                <p className="text-xs text-slate-400">Password: demo1234</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section className="bg-appbg py-16">
        <div className="max-w-6xl mx-auto px-5">
          <h2 className="text-3xl font-bold text-navy text-center mb-3">Everything you need to care well</h2>
          <p className="text-slate-500 text-center max-w-xl mx-auto mb-10">
            Built for real caregiving situations — not overly clinical, not confusingly complex.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {BENEFITS.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="card">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-100 text-brand-600 mb-4">
                  <Icon size={20} />
                </div>
                <h3 className="font-semibold text-navy mb-1">{title}</h3>
                <p className="text-sm text-slate-500">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Role cards */}
      <section className="py-16 max-w-6xl mx-auto px-5">
        <h2 className="text-3xl font-bold text-navy text-center mb-3">Designed for everyone in the care circle</h2>
        <p className="text-slate-500 text-center max-w-xl mx-auto mb-10">
          Each role gets the right level of access — not too much, not too little.
        </p>
        <div className="grid md:grid-cols-3 gap-6">
          {ROLES.map(({ role, color, lightColor, textColor, description, points }) => (
            <div key={role} className={`card border ${lightColor}`}>
              <div className={`inline-flex px-3 py-1 rounded-full text-sm font-semibold text-white mb-4 ${color}`}>
                {role}
              </div>
              <p className="text-sm text-slate-600 mb-4 leading-relaxed">{description}</p>
              <ul className="space-y-2">
                {points.map(p => (
                  <li key={p} className="flex items-center gap-2 text-sm">
                    <CheckCircle2 size={14} className={textColor} />
                    <span className="text-slate-700">{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="bg-brand-600 py-16 text-center text-white">
        <h2 className="text-3xl font-bold mb-4">Ready to simplify care coordination?</h2>
        <p className="text-brand-200 mb-8 max-w-md mx-auto">
          Set up your first patient in minutes. No training required.
        </p>
        <Button
          size="lg"
          variant="secondary"
          onClick={() => navigate('/signup')}
          rightIcon={<ArrowRight size={18} />}
        >
          Create your free account
        </Button>
      </section>

      {/* Footer */}
      <footer className="bg-white border-t border-gray-100 py-8 text-center">
        <div className="flex items-center justify-center gap-2 mb-2">
          <Signal size={14} className="text-brand-600" />
          <span className="font-semibold text-navy text-sm">Senior Signal</span>
        </div>
        <p className="text-xs text-slate-400">
          Built for privacy-focused care coordination. Not a medical device.
        </p>
      </footer>
    </div>
  )
}
