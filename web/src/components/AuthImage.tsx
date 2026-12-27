import { useEffect, useState } from 'react';
import { api } from '../api/client';

/** Images live behind auth, so fetch as a blob instead of using a bare <img src>. */
export function AuthImage({ src, alt, className = 'w-full h-28 object-cover' }: { src: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let revoked = false;
    let objectUrl: string | null = null;
    api
      .get(src, { responseType: 'blob' })
      .then(r => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(r.data);
        setUrl(objectUrl);
      })
      .catch(() => !revoked && setFailed(true));
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed) return <div className="w-full h-28 rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-xs text-gray-400">Preview unavailable</div>;
  if (!url) return <div className="w-full h-28 rounded-lg bg-gray-100 dark:bg-gray-700 animate-pulse" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" title={`Open ${alt}`}>
      <img src={url} alt={alt} className={`${className} rounded-lg border border-gray-200 dark:border-gray-600`} />
    </a>
  );
}
