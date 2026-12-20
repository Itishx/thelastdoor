import type { Metadata } from "next";
import Duel from "@/components/Duel";

export const metadata: Metadata = { title: "Pass & Play · Sweet Showdown" };

export default function PassAndPlayPage() {
  return <Duel mode="pvp" />;
}
