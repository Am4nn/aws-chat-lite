import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { serverApi } from "@/lib/server/api";
import type { Me } from "@/lib/types";
import { LibraryAdmin } from "@/components/skills/admin/LibraryAdmin";

/** For the app's `admins` group only; the API refuses everyone else too, so this only spares them an empty page. */
export default async function LibraryAdminPage() {
  const me = await serverApi<Me>("/me");
  if (!me.isAdmin) notFound();
  return (
    <main className="min-h-dvh bg-ink">
      <div className="mx-auto w-full max-w-[720px] px-4 pb-10 pt-8 sm:px-7">
        <div className="mb-6 flex items-center gap-2">
          <a href="/" aria-label="Back to rooms" title="Back to rooms" className="-ml-1.5 grid size-8 place-items-center rounded-md text-text-3 transition-colors hover:bg-surface-3 hover:text-text">
            <ArrowLeft aria-hidden="true" size={16} />
          </a>
          <h1 className="font-display text-xl font-bold">Library admin</h1>
        </div>
        <LibraryAdmin />
      </div>
    </main>
  );
}
