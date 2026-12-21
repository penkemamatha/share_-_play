import React from 'react';

interface BrandLogoProps {
  size?: number;
  showText?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 34, showText = true }) => {
  return (
    <div className="flex items-center gap-2.5 select-none shrink-0">
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="sp-logo-grad" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563EB" />
            <stop offset="55%" stopColor="#6366F1" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="36" height="36" rx="10" fill="url(#sp-logo-grad)" />
        {/* Document corner & transfer arrow */}
        <path
          d="M12 10.5H20.5L24.5 14.5V19"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M20.5 10.5V14.5H24.5"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Gaming controller silhouette */}
        <path
          d="M11.5 23.5C11.5 21.8431 12.8431 20.5 14.5 20.5H25.5C27.1569 20.5 28.5 21.8431 28.5 23.5L29.2 27.6C29.45 29.05 28.15 30.25 26.75 29.8L24 28.8H16L13.25 29.8C11.85 30.25 10.55 29.05 10.8 27.6L11.5 23.5Z"
          fill="white"
          fillOpacity="0.95"
        />
        {/* D-pad */}
        <path d="M15.5 23.5V26.5M14 25H17" stroke="#2563EB" strokeWidth="1.6" strokeLinecap="round" />
        {/* Action buttons */}
        <circle cx="24.5" cy="24" r="1" fill="#6366F1" />
        <circle cx="26.3" cy="25.8" r="1" fill="#06B6D4" />
      </svg>
      {showText && (
        <span className="font-display font-bold tracking-tight text-slate-900 dark:text-white text-base whitespace-nowrap">
          SHARE &amp; PLAY
        </span>
      )}
    </div>
  );
};
