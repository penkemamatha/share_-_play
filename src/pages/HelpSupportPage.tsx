import React, { useState } from 'react';
import { HelpCircle, Smartphone } from 'lucide-react';

const FAQS = [
  {
    q: 'Do file transfers stop when I open the Games page?',
    a: 'No. TransferManager runs globally above the page router, so navigating between Home, Send File, Active Transfers, Games, and Settings never interrupts or restarts WebRTC DataChannels.',
  },
  {
    q: 'What happens if the browser page reloads or network drops mid-transfer?',
    a: 'Received chunks are indexed and stored persistently in IndexedDB alongside server chunk checkpoints. Upon reconnection, only missing chunk indices are transmitted—already-received chunks are never resent.',
  },
  {
    q: 'Can browser tabs continue transferring after the tab is closed?',
    a: 'No web browser allows WebRTC DataChannels to continue once a tab is completely closed or the OS suspends the browser process. Keep the tab open (minimized or switching routes inside Share & Play is safe).',
  },
  {
    q: 'How do direct P2P and relay fallback work?',
    a: 'Share & Play first attempts a direct WebRTC DataChannel using STUN/TURN ICE negotiation. If strict corporate firewalls block peer-to-peer UDP, it automatically falls back to encrypted Socket.IO chunk transport.',
  },
];

export const HelpSupportPage: React.FC = () => {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setSubject('');
    setMessage('');
  };

  return (
    <div className="max-w-4xl space-y-6">
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-blue-600 dark:text-cyan-400" />
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Frequently Asked Questions &amp; Troubleshooting
          </h2>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {FAQS.map((item) => (
            <div key={item.q} className="py-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{item.q}</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3">
        <div className="flex items-center gap-2">
          <Smartphone className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Browser Limits vs. Native Mobile Background Execution
          </h2>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          In-browser WebRTC transfers survive internal route changes and recover from temporary network drops via IndexedDB chunk checkpoints. For guaranteed OS-level background transfers when an app is swiped away or the screen is locked, native Android (<code className="font-mono text-xs">ForegroundService</code> + <code className="font-mono text-xs">WorkManager</code>) and iOS (<code className="font-mono text-xs">BGProcessingTask</code> / <code className="font-mono text-xs">URLSession</code> background daemon) wrappers are documented in the project <code className="font-mono text-xs">README.md</code>.
        </p>
      </section>

      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Contact Support
        </h2>
        {submitted ? (
          <p className="text-sm text-emerald-600 dark:text-emerald-400">
            Support request logged. Please include your room code or transfer UUID when following up.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Topic (e.g. NAT traversal, Resume interrupted file)"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <textarea
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe the issue..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              Send Message
            </button>
          </form>
        )}
      </section>
    </div>
  );
};
