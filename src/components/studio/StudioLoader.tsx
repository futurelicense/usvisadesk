"use client";

import dynamic from "next/dynamic";

// The studio reads saved brand and designs from browser storage, so it renders on the client only.
const Studio = dynamic(() => import("./Studio"), {
  ssr: false,
  loading: () => <p className="studio-loading">Loading the studio…</p>,
});

export default Studio;
