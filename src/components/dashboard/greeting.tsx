"use client";
import * as React from "react";

export function Greeting({ name }: { name: string }) {
  const [hello, setHello] = React.useState("Welcome back");
  const [today, setToday] = React.useState("");
  React.useEffect(() => {
    const now = new Date();
    const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(now));
    setHello(h < 5 ? "Late-night session" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
    setToday(
      new Intl.DateTimeFormat("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "Asia/Kolkata",
      }).format(now),
    );
  }, []);
  return (
    <div>
      {today ? <p className="mb-1.5 text-xs font-medium text-ink-3">{today}</p> : null}
      <h1 className="text-[2rem] font-semibold leading-[1.04] sm:text-4xl md:text-[2.75rem]">
        {hello}, {name}
      </h1>
    </div>
  );
}
