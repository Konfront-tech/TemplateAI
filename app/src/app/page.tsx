import { redirect } from "next/navigation";

// Rama demo: la entrada del dominio es la landing (src/proxy.ts manda todo ahí).
export default function Home() {
  redirect("/demo");
}
