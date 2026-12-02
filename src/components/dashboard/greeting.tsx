"use client";
import * as React from "react";

const LINES = [
  "Ready to make some noise?",
  "The room is waiting for your riff.",
  "Every legend started with a practice session.",
  "Tune up. Show up. Level up.",
  "Where words leave off, music begins.",
];

export function Greeting({ name }: { name: string }) {
  const [hello, setHello] = React.useState("Hello");
  const [line, setLine] = React.useState(LINES[0]!);
  React.useEffect(() => {
    const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
    setHello(h < 5 ? "Late-night session" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
    setLine(LINES[Math.floor(Math.random() * LINES.length)]!);
  }, []);
  return (
    <div className="animate-rise">
      <p className="label-mono mb-2">// {hello.toLowerCase()}</p>
      <h1 className="text-[2.1rem] font-semibold leading-[1.02] sm:text-5xl">
        {hello}, <span className="text-lime-text">{name}</span>
      </h1>
      <p className="mt-2 text-ink-2">{line}</p>
    </div>
  );
}
