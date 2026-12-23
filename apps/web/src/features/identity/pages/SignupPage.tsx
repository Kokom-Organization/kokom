import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { IdentityErrorBanner } from '../components/IdentityErrorBanner.tsx';
import { useIdentityApi } from '../context.tsx';
import type { IdentityUser } from '../types.ts';

export function SignupPage() {
  const api = useIdentityApi();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('2000-01-15');
  const [region, setRegion] = useState('IN');
  const [organization, setOrganization] = useState('kokom');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<IdentityUser | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setCreated(null);
    try {
      const user = await api.signup({
        name,
        email,
        password,
        dateOfBirth,
        region: region || null,
        organization: organization || null,
      });
      setCreated(user);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="ki-page ki-page-narrow">
      <div>
        <h1>Create Account</h1>
        <p className="ki-muted">
          Signup validates age against <code>registration.minAge</code> and{' '}
          <code>registration.maxAge</code> (try a date after 2014 to see{' '}
          <code>422 RULE_VIOLATION</code>).
        </p>
      </div>

      <IdentityErrorBanner error={error} />
      {created && (
        <div className="ki-success">
          Account created for <strong>{created.name}</strong> ({created.email}).{' '}
          <Link to="/login">Sign in now</Link>.
        </div>
      )}

      <form className="ki-card ki-form" onSubmit={handleSubmit}>
        <div className="ki-field">
          <label htmlFor="ki-signup-name">Full name</label>
          <input
            id="ki-signup-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Priya Nair"
          />
        </div>
        <div className="ki-field">
          <label htmlFor="ki-signup-email">Email</label>
          <input
            id="ki-signup-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="priya@kokom.local"
          />
        </div>
        <div className="ki-field">
          <label htmlFor="ki-signup-password">Password (min 8 chars)</label>
          <input
            id="ki-signup-password"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="ki-field">
          <label htmlFor="ki-signup-dob">Date of birth</label>
          <input
            id="ki-signup-dob"
            type="date"
            required
            value={dateOfBirth}
            onChange={(e) => setDateOfBirth(e.target.value)}
          />
        </div>
        <div className="ki-grid-2">
          <div className="ki-field">
            <label htmlFor="ki-signup-region">Region (optional)</label>
            <input
              id="ki-signup-region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="IN"
            />
          </div>
          <div className="ki-field">
            <label htmlFor="ki-signup-org">Organization (optional)</label>
            <input
              id="ki-signup-org"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder="kokom"
            />
          </div>
        </div>
        <div className="ki-actions">
          <button type="submit" className="ki-btn" disabled={submitting}>
            {submitting ? 'Creating…' : 'Sign up'}
          </button>
          <Link to="/login" className="ki-muted">
            Already have an account? Log in
          </Link>
        </div>
      </form>
    </section>
  );
}
