import { useId, type ReactNode } from 'react';

export function AgentMark(): ReactNode {
  const id = useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="agent-mark"
      width="100"
      height="88"
      viewBox="0 0 100 88"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={id + 'firstFold'}
          x1="7"
          y1="70"
          x2="41"
          y2="25"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#55a8ff" />
          <stop offset=".56" stopColor="#296ed1" />
          <stop offset="1" stopColor="#12347c" />
        </linearGradient>
        <linearGradient
          id={id + 'midFold'}
          x1="55"
          y1="67"
          x2="37"
          y2="21"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#061d50" />
          <stop offset=".5" stopColor="#103e93" />
          <stop offset="1" stopColor="#75b7ff" />
        </linearGradient>
        <linearGradient
          id={id + 'lastFold'}
          x1="50"
          y1="56"
          x2="87"
          y2="9"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#092d70" />
          <stop offset=".55" stopColor="#135ac4" />
          <stop offset="1" stopColor="#55a8ff" />
        </linearGradient>
      </defs>
      <path
        d="M5 65 33 26Q36 22 41 22H56L25 65Q22 69 17 69H7Q2 69 5 65Z"
        fill={'url(#' + id + 'firstFold)'}
      />
      <path
        d="M40 22H56L70 61Q72 66 66 66H51L37 27Q36 24 40 22Z"
        fill={'url(#' + id + 'midFold)'}
      />
      <path
        d="M50 64Q52 66 56 61L80 16Q82 12 86 12H97L71 62Q68 68 63 68H55Q52 68 50 64Z"
        fill={'url(#' + id + 'lastFold)'}
      />
      <path
        d="M50 64Q52 66 56 61L80 16Q82 12 86 12L89 12Q85 13 82 18L58 62Q52 69 50 64Z"
        fill="#c3e4ff"
        opacity=".57"
      />
      <path d="m60 6 2.3 6.6L69 15l-6.7 2.4L60 24l-2.3-6.6L51 15l6.7-2.4L60 6Z" fill="#2471cb" />
    </svg>
  );
}
