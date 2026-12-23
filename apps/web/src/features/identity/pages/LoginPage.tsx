import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IdentityErrorBanner } from '../components/IdentityErrorBanner.tsx';
import { useIdentityApi } from '../context.tsx';
import { DEFAULT_DEMO_PASSWORD } from '../dummy-data.ts';

export function LoginPage() {
  const api = useIdentityApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [email, setEmail] = useState('alice@kokom.local');
  const [password, setPassword] = useState(DEFAULT_DEMO_PASSWORD);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.login({ email, password });
      await queryClient.invalidateQueries();
      navigate('/profile');
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="ki-page ki-page-narrow">
      <div>
        <h1>Log In</h1>
        <p className="ki-muted">
          Dummy password for all seeded accounts: <code>{DEFAULT_DEMO_PASSWORD}</code>.
        </p>
      </div>

      <IdentityErrorBanner error={error} />

      <form className="ki-card ki-form" onSubmit={handleSubmit}>
        <div className="ki-field">
          <label htmlFor="ki-login-email">Email</label>
          <input
            id="ki-login-email"
            type="email"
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
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="ki-actions">
          <button type="submit" className="ki-btn" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Log in'}
          </button>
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
        </div>
        <p className="ki-muted">
          New here? <Link to="/signup">Create an account</Link>.
        </p>
      </form>
    </section>
  );
}
