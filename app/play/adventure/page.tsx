import type { Metadata } from "next";
import SweetShowdown from "@/components/SweetShowdown";

export const metadata: Metadata = { title: "Adventure · Sweet Showdown" };

export default function AdventurePage() {
  return <SweetShowdown />;
}
