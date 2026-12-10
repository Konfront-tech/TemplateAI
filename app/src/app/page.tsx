import { redirect } from "next/navigation";

// Rama demo: la entrada del dominio es la landing; el panel está en /login.
export default function Home() {
  redirect("/demo");
}
