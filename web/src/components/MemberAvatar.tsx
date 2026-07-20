interface Props { name: string; avatarUrl?: string; size?: 'sm' | 'md' | 'lg'; }

export function MemberAvatar({ name, avatarUrl, size = 'md' }: Props) {
  const sizeClasses = { sm: 'w-6 h-6 text-xs', md: 'w-8 h-8 text-sm', lg: 'w-10 h-10 text-base' };
  const initials = name?.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`${sizeClasses[size]} rounded-full object-cover`}
      />
    );
  }

  return (
    <div
      className={`${sizeClasses[size]} rounded-full bg-blue-600 flex items-center justify-center flex-shrink-0`}
      title={name}
    >
      <span className="text-white font-semibold">{initials}</span>
    </div>
  );
}