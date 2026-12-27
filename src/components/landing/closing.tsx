"use client";

import Link from "next/link";
import { useRef } from "react";
import base from "@/components/counter/counter.module.css";
import { Studs } from "@/components/studs/studs";
import css from "./landing.module.css";
import { useReady } from "./ready";

export function Closing() {
  const at = useRef<HTMLElement>(null), ready = useReady(at, 1800);
  return (
    <section ref={at} aria-label="Open your shop" className={`${base.shell} ${css.surface} ${css.closing}`} data-ground="listening" data-state="start" data-stage="object">
      {ready && <Studs scene="closing" ground="listening" mood="still" figure={null} sign="stall" part={0} landing={null} />}
      <div className={base.screen}>
        <div className={base.region} data-stud="region" aria-hidden="true" />
        <div className={base.stage} data-stud="hub" />
        <div className={base.words} data-stud="clear">
          <h2 className={`${base.headline} ${css.claim}`}>Hear when your USDT has really landed.</h2>
          <p className={base.message}>Open a shop on your own phone, then give any spare phone its code. No account, and no app to install.</p>
        </div>
        <div className={`${base.buttons} ${css.buttons}`} data-stud="clear"><Link className={base.other} href="/try">Try a sale</Link><Link className={base.main} href="/owner">Open your shop</Link></div>
      </div>
    </section>
  );
}
