import type { Metadata } from "next";
import Duel from "@/components/Duel";

export const metadata: Metadata = { title: "Duel vs AI · Sweet Showdown" };

export default function DuelPage() {
  return <Duel mode="ai" />;
}
