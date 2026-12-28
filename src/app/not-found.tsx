import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-xl font-semibold">Not found</h1>
      <p className="mt-2 text-sm text-zinc-600">That client or source is not in this workspace.</p>
      <p className="mt-4">
        <Link href="/" className="text-emerald-800 underline">
          Back to clients
        </Link>
      </p>
    </main>
  );
}
