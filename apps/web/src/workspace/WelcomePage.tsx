import { Link } from 'react-router-dom';
import { Icon } from '../ui/Icon.tsx';

export function WelcomePage() {
  return (
    <section className="ws-welcome">
      <div className="ws-welcome-mark" aria-hidden="true">
        <Icon name="chat" size={36} />
      </div>
      <h1>
        Welcome to <span>Kokom</span>
      </h1>
      <p className="ws-welcome-tagline">Your people. Your conversations. Your space.</p>
      <p>
        Choose a conversation from the list to start messaging, or bring your people together in a
        new group.
      </p>
      <div className="ws-welcome-cards">
        <Link to="/private">
          <Icon name="chat" size={21} />
          <strong>Instant Chats</strong>
          <small>Photos, voice & documents</small>
        </Link>
        <Link to="/settings">
          <Icon name="palette" size={21} />
          <strong>Chat Themes</strong>
          <small>Custom colors & wallpapers</small>
        </Link>
      </div>
      <div className="ws-welcome-actions">
        <Link to="/groups/new" className="kg-btn kg-btn-primary">
          <Icon name="plus" size={18} />
          New group
        </Link>
        <Link to="/invites" className="kg-btn kg-btn-secondary">
          Join a group
          <Icon name="arrow" size={17} />
        </Link>
      </div>
    </section>
  );
}
