import { notFound } from "next/navigation";
import { BookingConfirmation } from "@/components/BookingConfirmation";
export const metadata = {
  title: "Conferma prenotazione",
  robots: { index: false, follow: false },
};
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pnr: string }>;
  searchParams: Promise<{ proof?: string | string[] }>;
}) {
  if ((await params).pnr !== "confermata") notFound();
  const query = await searchParams;
  const proof = typeof query.proof === "string" ? query.proof : "";
  return <BookingConfirmation initialProof={proof} />;
}
