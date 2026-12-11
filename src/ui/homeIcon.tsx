const artwork = {
  energy: <>
    <path fill="#FFC21A" d="M13 56V12a5 5 0 0 1 5-5h23a5 5 0 0 1 5 5v44Z" />
    <rect fill="#FFF9E6" x="19" y="13" width="21" height="17" rx="3" />
    <path fill="#3FD8F2" d="m31 33-8 11h7l-2 8 10-13h-8z" />
    <path fill="none" d="M46 31h4a4 4 0 0 1 4 4v11a3 3 0 0 0 6 0V26l-7-8M9 56h40" />
  </>,
  charge: <>
    <rect x="10" y="8" width="34" height="48" rx="8" fill="#FFF9E6" />
    <path fill="#3FD8F2" d="m29 15-10 16h8l-3 16 13-21H28z" />
    <path fill="none" d="M44 44h6a7 7 0 0 0 7-7v-9m-5-7v7h9v-7m-7 0v-5m5 5v-5" />
  </>,
  maintenance: <>
    <path fill="#FFF9E6" d="m41 29 12-12-3-4 5-6 6 6-6 5-3-3M41 29 19 51l-6-6 20-20" />
    <path fill="#3FD8F2" d="M23 11a12 12 0 0 0-12-2l9 9-3 6-6 2-8-8a12 12 0 0 0 16 15l24 24a6 6 0 0 0 8-8L28 25a12 12 0 0 0-5-14Z" />
  </>,
  dues: <>
    <path fill="#FFF9E6" d="M10 7h25l11 11v35H10zM35 7v12h11M17 25h12m-12 9h10m-10 9h8" />
    <path fill="#FFC21A" d="M44 25a27 27 0 0 0 15 5v9c0 8-5 15-15 19-10-4-15-11-15-19v-9a27 27 0 0 0 15-5Z" />
    <path fill="none" d="m38 41 4 4 8-8" />
  </>,
  cost: <>
    <path fill="#FFC21A" d="M6 35h27v15c0 4-6 7-13.5 7S6 54 6 50zm0 7c0 4 6 7 13.5 7S33 46 33 42" />
    <ellipse fill="#FFF9E6" cx="19.5" cy="35" rx="13.5" ry="6" />
    <path fill="#3FD8F2" d="M37 43h8v14h-8zm13-12h8v26h-8z" />
    <path fill="none" d="M29 23c9-2 16-6 23-14m-9 1 10-2-1 10" />
  </>,
  calendar: <>
    <rect fill="#FFF9E6" x="8" y="13" width="48" height="43" rx="7" />
    <path fill="#FFC21A" d="M8 27v-7a7 7 0 0 1 7-7h34a7 7 0 0 1 7 7v7z" />
    <path fill="none" d="M20 8v11m24-11v11m-25 16h3m8 0h3m-14 10h3" />
    <path fill="#3FD8F2" d="M35 34h13v13H35z" />
    <path fill="none" d="m38 40 2 2 5-5" />
  </>,
  reminder: <>
    <path fill="#FFC21A" d="M25 50h14v2a7 7 0 0 1-14 0z" />
    <path fill="#FF806D" d="M12 47c7-6 6-11 6-18a14 14 0 0 1 28 0c0 7-1 12 6 18z" />
    <path fill="none" d="M32 10V7M10 19l-4-5m48 5 4-5" />
  </>,
} as const;

export function HomeIcon({ name }: { name: keyof typeof artwork }) {
  return <svg className="home-icon" viewBox="0 0 64 64" aria-hidden="true"
    fill="none" stroke="#031641" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    {artwork[name]}
  </svg>;
}
