"use client";

import { OyiOrb } from "oyi-interaction";

/** Same pinned idle identity renderer and paint as Consumer's desktop rail. */
export default function ConsumerIdentityOrb() {
  return <span className="inline-flex shrink-0" aria-hidden="true">
    <OyiOrb size="identity" state="idle" className="oyi-facility-brand-orb" />
  </span>;
}
