import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Syntra",
    short_name: "Syntra",
    description: "Follow the updates that matter in your industry and turn them into posts and infographics.",
    id: "/updates",
    start_url: "/updates?source=homescreen",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f4f7fc",
    theme_color: "#ffffff",
    categories: ["news", "productivity", "business"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Today", url: "/updates", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "New infographic", url: "/infographic?new=1", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Library", url: "/library", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
