import Link from "next/link";
import { Mark } from "@/components/mark";
import site from "@/lib/site.json";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-page px-4 py-16 sm:px-8 sm:py-24">
      <p className="flex items-center gap-2 text-small text-text-muted"><Mark className="h-5" />{site.name}</p>
      <h1 className="mt-2 text-h1 font-semibold">There&rsquo;s nothing at this address.</h1>
      <Link href="/" className="mt-6 inline-flex min-h-11 items-center text-accent underline underline-offset-4">
        Back to {site.name}
      </Link>
    </main>
  );
}
