"use client";

import Image from "next/image";

export default function OyiOrb({ label, onOpen, controlsId }: { label: string; onOpen: () => void; controlsId: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="oyi-shell-orb"
      aria-label={label}
      aria-expanded="false"
      aria-controls={controlsId}
      aria-haspopup="dialog"
    >
      <Image src="/oyi-orb.png" width={48} height={48} alt="" aria-hidden="true" />
    </button>
  );
}
