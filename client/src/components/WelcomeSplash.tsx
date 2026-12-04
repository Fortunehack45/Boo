import { BooLogo } from './BooLogo';

export interface WelcomeSplashProps {
  onGetStarted: () => void;
  onSignIn: () => void;
}

export function WelcomeSplash({ onGetStarted, onSignIn }: WelcomeSplashProps) {
  return (
    <div className="welcome-splash">
      {/* Top Wordmark */}
      <header className="welcome-splash-header">
        <div className="welcome-splash-logo-wrap">
          <BooLogo height={56} animated />
        </div>
      </header>

      {/* Center Hero: Playful Boo-style Character Orbs + Tilt-Splash Entrance */}
      <main className="welcome-splash-hero" aria-hidden="true">
        <div className="welcome-hero-stage">
          <svg
            className="welcome-hero-svg"
            viewBox="0 0 390 380"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              {/* Soft 3D-like radial gradients for each character orb */}
              <radialGradient id="boo-orb-emerald" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#6EE7B7" />
                <stop offset="55%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#059669" />
              </radialGradient>

              <radialGradient id="boo-orb-coral" cx="36%" cy="32%" r="70%">
                <stop offset="0%" stopColor="#FCA5A5" />
                <stop offset="55%" stopColor="#FB7185" />
                <stop offset="100%" stopColor="#E11D48" />
              </radialGradient>

              <radialGradient id="boo-orb-amber" cx="38%" cy="30%" r="72%">
                <stop offset="0%" stopColor="#FDE68A" />
                <stop offset="55%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#D97706" />
              </radialGradient>

              <radialGradient id="boo-orb-sky" cx="35%" cy="28%" r="72%">
                <stop offset="0%" stopColor="#BAE6FD" />
                <stop offset="55%" stopColor="#60A5FA" />
                <stop offset="100%" stopColor="#2563EB" />
              </radialGradient>

              <radialGradient id="boo-orb-pink" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#FBCFE8" />
                <stop offset="65%" stopColor="#F472B6" />
                <stop offset="100%" stopColor="#DB2777" />
              </radialGradient>

              <radialGradient id="boo-orb-peach" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#FED7AA" />
                <stop offset="65%" stopColor="#FB923C" />
                <stop offset="100%" stopColor="#EA580C" />
              </radialGradient>
            </defs>

            {/* Floating Doodle Loop connecting top orbs */}
            <g className="welcome-doodle welcome-doodle-1">
              <path
                d="M118 122 C145 86, 178 112, 166 122 C154 132, 146 108, 174 82 C202 56, 250 54, 282 78"
                className="welcome-stroke"
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M10 144 C46 164, 96 154, 114 128"
                className="welcome-stroke"
                strokeWidth="2.2"
                strokeLinecap="round"
                fill="none"
              />
            </g>

            {/* 1. Small Pink Mini Orb (Top Center) */}
            <g className="welcome-orb-wrap welcome-orb-delay-3">
              <g className="welcome-float-slow">
                <circle cx="164" cy="76" r="28" fill="url(#boo-orb-pink)" />
                <rect x="155" y="67" width="5.5" height="12" rx="2.75" fill="#111317" transform="rotate(6 157 73)" />
                <rect x="169" y="69" width="5.5" height="12" rx="2.75" fill="#111317" transform="rotate(6 171 75)" />
              </g>
            </g>

            {/* 2. Emerald Green Orb (Top Left) */}
            <g className="welcome-orb-wrap welcome-orb-delay-1">
              <g className="welcome-float-med">
                <circle cx="52" cy="116" r="56" fill="url(#boo-orb-emerald)" />
                {/* Expressive brow tuft */}
                <path
                  d="M14 96 Q44 74 52 54 Q66 76 92 70"
                  stroke="#111317"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                {/* Happy crescent eye */}
                <path
                  d="M44 106 C44 92, 64 92, 64 106"
                  stroke="#111317"
                  strokeWidth="6"
                  strokeLinecap="round"
                  fill="none"
                />
                {/* Cheerful smile */}
                <path
                  d="M40 128 C46 140, 62 140, 68 128"
                  stroke="#111317"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            </g>

            {/* 3. Warm Coral Orb (Top Right) */}
            <g className="welcome-orb-wrap welcome-orb-delay-2">
              <g className="welcome-float-reverse">
                <circle cx="322" cy="114" r="64" fill="url(#boo-orb-coral)" />
                {/* Curly doodle hair */}
                <path
                  d="M274 62 C294 74, 326 78, 336 62 C342 52, 324 46, 320 58 C316 70, 344 88, 378 82"
                  stroke="#111317"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  fill="none"
                />
                {/* Eyes looking left */}
                <circle cx="282" cy="100" r="11" fill="#FFFFFF" />
                <circle cx="302" cy="104" r="11" fill="#FFFFFF" />
                <circle cx="279" cy="100" r="5.2" fill="#111317" />
                <circle cx="299" cy="104" r="5.2" fill="#111317" />
                {/* Open happy smile */}
                <path
                  d="M276 126 Q292 128 302 126 C302 140, 280 142, 276 126 Z"
                  fill="#111317"
                />
                <path
                  d="M282 135 Q289 131 296 135"
                  stroke="#FDA4AF"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            </g>

            {/* 4. Sky Blue Orb (Bottom Left) */}
            <g className="welcome-orb-wrap welcome-orb-delay-4">
              <g className="welcome-float-med">
                <circle cx="54" cy="276" r="88" fill="url(#boo-orb-sky)" />
                {/* Expressive brow */}
                <path
                  d="M8 228 L88 214"
                  stroke="#111317"
                  strokeWidth="10"
                  strokeLinecap="round"
                />
                {/* Eyes looking right */}
                <circle cx="72" cy="252" r="16" fill="#FFFFFF" />
                <circle cx="102" cy="246" r="16" fill="#FFFFFF" />
                <circle cx="77" cy="252" r="7.5" fill="#111317" />
                <circle cx="107" cy="246" r="7.5" fill="#111317" />
                {/* Confident grin */}
                <path
                  d="M58 292 C70 306, 94 304, 102 288"
                  stroke="#111317"
                  strokeWidth="10"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            </g>

            {/* 5. Golden Amber Orb (Bottom Right) */}
            <g className="welcome-orb-wrap welcome-orb-delay-5">
              <g className="welcome-float-slow">
                <circle cx="316" cy="276" r="84" fill="url(#boo-orb-amber)" />
                {/* Swooping hair */}
                <path
                  d="M286 196 C298 222, 338 238, 386 244"
                  stroke="#111317"
                  strokeWidth="9"
                  strokeLinecap="round"
                  fill="none"
                />
                {/* One open eye + one winking eye */}
                <circle cx="268" cy="248" r="15" fill="#FFFFFF" />
                <circle cx="265" cy="248" r="7" fill="#111317" />
                <circle cx="298" cy="248" r="15" fill="#FFFFFF" />
                <path
                  d="M303 241 L292 248 L303 255"
                  stroke="#111317"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                {/* Big cheerful smile */}
                <path
                  d="M268 292 C280 310, 304 310, 314 294"
                  stroke="#111317"
                  strokeWidth="9.5"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            </g>

            {/* 6. Tiny Peach Curious Orb (Bottom Center) */}
            <g className="welcome-orb-wrap welcome-orb-delay-6">
              <g className="welcome-float-reverse">
                <circle cx="176" cy="316" r="24" fill="url(#boo-orb-peach)" />
                {/* Little brow & round glasses-eyes */}
                <path
                  d="M150 306 Q160 306 164 298"
                  stroke="#111317"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  fill="none"
                />
                <circle cx="177" cy="306" r="7.5" fill="#FFFFFF" stroke="#111317" strokeWidth="2.4" />
                <circle cx="189" cy="304" r="7.5" fill="#FFFFFF" stroke="#111317" strokeWidth="2.4" />
                <circle cx="178" cy="306" r="2.6" fill="#111317" />
                <circle cx="190" cy="304" r="2.6" fill="#111317" />
                <circle cx="184" cy="322" r="2.8" fill="#111317" />
                {/* Motion lines */}
                <path d="M154 344 Q166 341 170 347" className="welcome-stroke" strokeWidth="2.4" strokeLinecap="round" fill="none" />
                <path d="M196 340 Q204 338 206 345" className="welcome-stroke" strokeWidth="2.4" strokeLinecap="round" fill="none" />
              </g>
            </g>

            {/* Spark / Exclamation Doodle Lines above Speech Bubble */}
            <g className="welcome-doodle welcome-doodle-2">
              <path d="M154 166 L168 182" className="welcome-stroke" strokeWidth="4" strokeLinecap="round" />
              <path d="M180 156 L184 170" className="welcome-stroke" strokeWidth="4" strokeLinecap="round" />
            </g>
          </svg>

          {/* Dark Pill Speech Bubble ("Hello~") */}
          <div className="welcome-speech-bubble">
            <span>Hello~</span>
            <svg
              className="welcome-speech-tail"
              width="16"
              height="12"
              viewBox="0 0 16 12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path d="M2 0 L15 11 L10 0 Z" fill="currentColor" />
            </svg>
          </div>
        </div>
      </main>

      {/* Bottom Card: Subtitle + Primary Pill CTA + Secondary Sign In */}
      <footer className="welcome-splash-footer">
        <p className="welcome-splash-subtitle">
          Verified 18+ community &amp; personal safety
        </p>

        <div className="welcome-splash-actions">
          <button
            type="button"
            className="welcome-cta-primary"
            onClick={onGetStarted}
          >
            Get Started
          </button>

          <button
            type="button"
            className="welcome-cta-secondary"
            onClick={onSignIn}
          >
            Already have an account? <span>Sign in</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
