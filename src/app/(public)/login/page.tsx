'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, Mail } from 'lucide-react';
import { supabase } from '@/lib/supabase/browser';
import { TEST_MODE_COOKIE, readCookie } from '@/lib/testMode/shared';

// Komunikaty Supabase Auth po polsku (u522) — sprzedawcy z hoteli dostawali „Invalid login credentials” i nie wiedzieli, co dalej.
const LOGIN_ERRORS: Record<string, string> = {
  invalid_credentials: 'Nieprawidłowy e-mail lub hasło. Pierwsze logowanie? Ustaw hasło linkiem z zaproszenia. Nie pamiętasz hasła? Kliknij „Nie pamiętasz hasła?”.',
  email_not_confirmed: 'Konto nie zostało jeszcze aktywowane. Otwórz link z zaproszenia albo poproś opiekuna w MAVINCI o nowy.',
  user_banned: 'Konto jest zablokowane. Skontaktuj się z MAVINCI.',
  over_request_rate_limit: 'Zbyt wiele prób logowania. Odczekaj kilka minut i spróbuj ponownie.',
};

/** Dziennik dostępu sprzedawców (`/bridge/auth/login-event`) — bez czekania; błąd nie wpływa na logowanie. */
const reportLogin = (body: { outcome: 'ok' | 'failed'; email?: string; code?: string }, accessToken?: string) => {
  void fetch('/bridge/auth/login-event', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: JSON.stringify(body),
  }).catch(() => undefined);
};

export default function CRMLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSuccess, setResetSuccess] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  // Tryb testowy zakończony gdzie indziej (nowe wejście na Macu albo w telefonie, 8 godzin) zostawia w przeglądarce ciasteczka
  // trybu — logowanie szłoby wtedy przez serwer trybu testowego i kończyło się błędem „Sesja testowa nie istnieje…”.
  const [testModeEnding, setTestModeEnding] = useState(false);
  const [notice, setNotice] = useState('');

  // Najpierw wyjście z trybu testowego (`/bridge/test-mode/exit`, tylko gdy ciasteczka trybu są): wraca sesja administratora,
  // jeśli była zapisana przy wejściu, a jeśli nie — czysta strona logowania. Klient Supabase na tej stronie powstał jeszcze
  // w trybie testowym, więc po wyjściu strona przeładowuje się w całości.
  useEffect(() => {
    let cancelled = false;
    const ended = new URLSearchParams(window.location.search).get('test') === 'ended';
    if (ended) setNotice('Tryb testowy został zakończony. Zaloguj się ponownie.');
    if (readCookie(document.cookie, TEST_MODE_COOKIE)) setTestModeEnding(true);
    void fetch('/bridge/test-mode/exit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ifActive: true }),
    })
      .then((response) => response.json().catch(() => null))
      .then((body: { active?: boolean; landing?: string } | null) => {
        if (cancelled) return;
        // Tylko potwierdzone wyjście z trybu przeładowuje stronę, i to raz (błąd albo brak trybu — zwykłe logowanie, bez pętli).
        if (!body || body.active !== true || ended) {
          setTestModeEnding(false);
          return;
        }
        window.location.replace(body.landing === '/crm/settings?tab=test' ? body.landing : '/login?test=ended');
      })
      .catch(() => {
        if (!cancelled) setTestModeEnding(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (testModeEnding) return;
    setError('');
    setLoading(true);

    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError) {
        const code = (signInError as { code?: string }).code || '';
        setError(LOGIN_ERRORS[code] || signInError.message);
        reportLogin({ outcome: 'failed', email, code: code || 'unknown' });
        setLoading(false);
        return;
      }

      if (data.session) {
        const { data: sellerContext } = await supabase.rpc('get_seller_portal_context');
        const isSellerAccount = data.user?.user_metadata?.portal === 'seller';
        if (sellerContext || isSellerAccount) reportLogin({ outcome: 'ok' }, data.session.access_token);
        router.push(sellerContext || isSellerAccount ? '/seller' : '/crm');
      }
    } catch (err: any) {
      setError(err.message || 'Wystąpił błąd podczas logowania');
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResetLoading(true);

    try {
      const response = await fetch('/bridge/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      });
      const result = await response.json();

      if (!response.ok) {
        setError(result?.error || 'Nie udało się wysłać linku do zmiany hasła.');
        setResetLoading(false);
        return;
      }

      setResetSuccess(true);
      setResetLoading(false);
    } catch (err: any) {
      setError(err.message || 'Wystąpił błąd podczas resetowania hasła');
      setResetLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0f1119] px-4">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-[#d3bb73]/20 bg-[#1c1f33] p-8 shadow-2xl">
          <div className="mb-8 text-center">
            <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#d3bb73]/10">
              <Lock className="h-8 w-8 text-[#d3bb73]" />
            </div>
            <h2 className="mb-2 text-3xl font-light text-[#e5e4e2]">
              {showResetPassword ? 'Resetuj hasło' : 'Mavinci · logowanie'}
            </h2>
            <p className="font-light text-[#e5e4e2]/60">
              {showResetPassword
                ? 'Podaj adres email aby otrzymać link do zmiany hasła'
                : 'Zaloguj się do CRM lub portalu sprzedawcy'}
            </p>
          </div>

          {!showResetPassword ? (
            <form onSubmit={handleLogin} className="space-y-6">
              <div>
                <label htmlFor="email" className="mb-2 block text-sm font-light text-[#e5e4e2]">
                  Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#d3bb73]/60" />
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="twoj@email.pl"
                    required
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] py-3 pl-10 pr-4 text-[#e5e4e2] placeholder-[#e5e4e2]/40 transition-colors focus:border-[#d3bb73] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-light text-[#e5e4e2]">
                  Hasło
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#d3bb73]/60" />
                  <input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] py-3 pl-10 pr-4 text-[#e5e4e2] placeholder-[#e5e4e2]/40 transition-colors focus:border-[#d3bb73] focus:outline-none"
                  />
                </div>
              </div>

              {notice && !error && (
                <div className="rounded-lg border border-[#d3bb73]/20 bg-[#d3bb73]/10 p-3">
                  <p className="text-center text-sm text-[#d3bb73]">{notice}</p>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3">
                  <p className="text-center text-sm text-red-400">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || testModeEnding}
                className="w-full rounded-lg bg-[#d3bb73] py-3 font-medium text-[#1c1f33] transition-all duration-300 hover:bg-[#d3bb73]/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {testModeEnding ? 'Kończenie trybu testowego…' : loading ? 'Logowanie...' : 'Zaloguj się'}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    setShowResetPassword(true);
                    setResetEmail(email);
                    setError('');
                  }}
                  className="text-sm text-[#d3bb73] transition-colors hover:text-[#d3bb73]/80"
                >
                  Nie pamiętasz hasła?
                </button>
              </div>
            </form>
          ) : resetSuccess ? (
            <div className="space-y-6">
              <div className="rounded-lg border border-green-500/20 bg-green-500/10 p-4">
                <p className="text-center text-sm text-green-400">
                  Link do resetowania hasła został wysłany na adres <strong>{resetEmail}</strong>
                </p>
                <p className="mt-2 text-center text-xs text-green-400/80">
                  Sprawdź swoją skrzynkę odbiorczą (w tym folder spam)
                </p>
              </div>

              <button
                onClick={() => {
                  setShowResetPassword(false);
                  setResetSuccess(false);
                  setResetEmail('');
                }}
                className="w-full rounded-lg bg-[#d3bb73] py-3 font-medium text-[#1c1f33] transition-all duration-300 hover:bg-[#d3bb73]/90"
              >
                Powrót do logowania
              </button>
            </div>
          ) : (
            <form onSubmit={handleResetPassword} className="space-y-6">
              <div>
                <label
                  htmlFor="resetEmail"
                  className="mb-2 block text-sm font-light text-[#e5e4e2]"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#d3bb73]/60" />
                  <input
                    id="resetEmail"
                    type="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="twoj@email.pl"
                    required
                    className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] py-3 pl-10 pr-4 text-[#e5e4e2] placeholder-[#e5e4e2]/40 transition-colors focus:border-[#d3bb73] focus:outline-none"
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3">
                  <p className="text-center text-sm text-red-400">{error}</p>
                </div>
              )}

              <div className="space-y-3">
                <button
                  type="submit"
                  disabled={resetLoading}
                  className="w-full rounded-lg bg-[#d3bb73] py-3 font-medium text-[#1c1f33] transition-all duration-300 hover:bg-[#d3bb73]/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {resetLoading ? 'Wysyłanie...' : 'Wyślij link resetujący'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowResetPassword(false);
                    setResetEmail('');
                    setError('');
                  }}
                  className="w-full rounded-lg border border-[#d3bb73]/20 bg-[#0f1119] py-3 font-medium text-[#e5e4e2] transition-all duration-300 hover:bg-[#1c1f33]"
                >
                  Powrót do logowania
                </button>
              </div>
            </form>
          )}

          {!showResetPassword && (
            <div className="mt-6 text-center text-sm text-[#e5e4e2]/60">
              <p>Skontaktuj się z administratorem aby uzyskać dostęp</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
