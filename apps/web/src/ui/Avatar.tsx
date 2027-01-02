import { useEffect, useState, type ReactNode } from 'react';
import './avatar.css';

export function Avatar({
  image,
  name,
  className = '',
  children,
  decorative = false,
}: {
  image?: string | null;
  name: string;
  className?: string;
  children?: ReactNode;
  decorative?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [image]);
  return (
    <span className={`app-avatar ${className}`} aria-hidden={decorative || undefined}>
      {image && !failed ? (
        <img
          src={image}
          alt={decorative ? '' : `${name}'s profile picture`}
          onError={() => setFailed(true)}
        />
      ) : (
        (children ??
        name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0])
          .join('')
          .toUpperCase())
      )}
    </span>
  );
}
