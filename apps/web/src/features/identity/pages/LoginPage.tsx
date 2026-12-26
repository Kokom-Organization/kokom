import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { IdentityErrorBanner } from '../components/IdentityErrorBanner.tsx';
import { useIdentityApi } from '../context.tsx';
import { DEFAULT_DEMO_PASSWORD } from '../dummy-data.ts';
import { Icon } from '../../../ui/Icon.tsx';

export function LoginPage() {
  const api = useIdentityApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const demo = import.meta.env.VITE_API_MODE === 'fake';
  const [email, setEmail] = useState(demo ? 'alice@kokom.local' : '');
  const [password, setPassword] = useState(demo ? DEFAULT_DEMO_PASSWORD : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.login({ email, password });
      await queryClient.invalidateQueries();
      const from = location.state?.from;
      navigate(
        typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')
          ? from
          : '/groups',
        { replace: true },
      );
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="ko-auth-layout">
      <aside className="ko-auth-story">
        <span className="ko-eyebrow">A SPACE FOR YOUR PEOPLE</span>
        <h2>
          Good times.
          <br />
          Great company.
          <br />
          <span>All together.</span>
        </h2>
        <p>From the everyday catch-ups to the trips you’ll talk about for years.</p>
        <div className="ko-auth-tiles">
          <span>
            <Icon name="call" size={25} />
            Catch up
          </span>
          <span>
            <Icon name="wallet" size={25} />
            Split the little things
          </span>
          <span>
            <Icon name="map" size={25} />
            Go places
          </span>
        </div>
        <div className="ko-auth-note">
          <Icon name="spark" size={20} />
          Life’s better with your circle.
        </div>
      </aside>
      <section className="ki-page ki-page-narrow ko-login-panel">
        <div>
          <span className="ko-auth-flower" aria-hidden="true">
            ✳
          </span>
          <p className="ko-eyebrow">WELCOME BACK</p>
          <h1>Log In</h1>
          <p className="ko-subtitle">Your people are just a little closer.</p>
          {demo && (
            <p className="ki-muted">
              Dummy password for all seeded accounts: <code>{DEFAULT_DEMO_PASSWORD}</code>.
            </p>
          )}
        </div>

        <IdentityErrorBanner error={error} />

        <form className="ki-card ki-form" onSubmit={handleSubmit}>
          <div className="ki-field">
            <label htmlFor="ki-login-email">Email</label>
            <input
              id="ki-login-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="ki-field">
            <label htmlFor="ki-login-password">Password</label>
            <input
              id="ki-login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="ki-actions">
            <button type="submit" className="ki-btn" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Log in'}
            </button>
            {demo && (
              <>
                <button
                  type="button"
                  className="ki-btn ki-btn-secondary"
                  onClick={() => {
                    setEmail('admin@kokom.local');
                    setPassword(DEFAULT_DEMO_PASSWORD);
                  }}
                >
                  Fill Admin
                </button>
                <button
                  type="button"
                  className="ki-btn ki-btn-secondary"
                  onClick={() => {
                    setEmail('alice@kokom.local');
                    setPassword(DEFAULT_DEMO_PASSWORD);
                  }}
                >
                  Fill Alice
                </button>
              </>
            )}
          </div>
          <p className="ki-muted">
            New here? <Link to="/signup">Create an account</Link>.
          </p>
        </form>
      </section>
    </div>
  );
}
